// TODO: Validate
// The format is described in the website's documentation/encrypted-secrets.md. The website and the Android app use the
// same format, so any change must be made in all three.

// OWASP's recommended iteration count for PBKDF2-HMAC-SHA256.
const KEY_DERIVATION_ITERATIONS = 600_000;
const AES_GCM_NONCE_BYTE_COUNT = 12;
const SECRETS_KEY_BYTE_COUNT = 32;
const KEY_DERIVATION_SALT_BYTE_COUNT = 16;
const DEVICE_TRANSFER_CONTEXT = "stream-channeler device transfer v1";
// Crockford's base32 alphabet, which leaves out letters that look like digits.
const SECURITY_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** The user's encrypted secrets as the server returns them. */
export interface SecretVault {
  key_derivation_iterations: number;
  key_derivation_salt: string;
  password_wrapped_secrets_key: string;
  encrypted_secrets: string;
  revision: number;
}

/** The request body that creates the user's encrypted secrets. */
export interface SecretVaultCreate {
  key_derivation_iterations: number;
  key_derivation_salt: string;
  password_wrapped_secrets_key: string;
  encrypted_secrets: string;
  current_password: string;
}

/** The secrets key that this userscript stored, with the id of the user whose secrets it opens. */
export interface StoredSecretsKey {
  userId: string;
  secretsKeyBase64: string;
}

/** A streaming site's profile in the secrets. Keys that this userscript does not know are kept when it saves. */
export interface StoredPluginProfile {
  profile_name?: string;
  profile_number?: number;
  pin?: string;
  [unknownKey: string]: unknown;
}

export interface CustomMediaSignIn {
  web_address_prefix: string;
  username: string;
  password: string;
}

/**
 * The decrypted secrets. Keys that this version of the userscript does not know are kept when the secrets are saved
 * again, so a newer app's secrets are not lost.
 */
export interface Secrets {
  version: 1;
  plugin_key_to_profile: Record<string, StoredPluginProfile>;
  custom_media_sign_ins: CustomMediaSignIn[];
  [unknownKey: string]: unknown;
}

/** A streaming profile change that the settings save. An empty name or PIN removes it. */
export interface StreamingProfileChange {
  pluginKey: string;
  profileName: string;
  profilePin: string;
}

/** The key pair that a device sign-in code is requested with. */
export interface DeviceSignInKeyPair {
  devicePrivateKey: CryptoKey;
  devicePublicKeyBase64: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// TODO: Validate
export function emptySecrets(): Secrets {
  return { version: 1, plugin_key_to_profile: {}, custom_media_sign_ins: [] };
}

// TODO: Validate
export function base64FromBytes(bytes: Uint8Array): string {
  let binaryText = "";
  for (const byte of bytes) binaryText += String.fromCharCode(byte);
  return btoa(binaryText);
}

// TODO: Validate
export function bytesFromBase64(base64Text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64Text), (character) => character.charCodeAt(0));
}

// TODO: Validate
function passwordWrapContext(userId: string): string {
  return `stream-channeler secrets key v1 ${userId}`;
}

// TODO: Validate
function secretsContext(userId: string): string {
  return `stream-channeler secrets v1 ${userId}`;
}

// TODO: Validate
function aesGcmKeyFromBytes(keyBytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// TODO: Validate
/**
 * Encrypts bytes with AES-256-GCM and a random nonce, and returns the base64 of the nonce followed by the ciphertext
 * and tag. The context is authenticated, so a value encrypted for one purpose or one user cannot be opened as another.
 */
async function sealedBase64(
  aesGcmKey: CryptoKey,
  plainBytes: Uint8Array<ArrayBuffer>,
  context: string,
): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(AES_GCM_NONCE_BYTE_COUNT));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: textEncoder.encode(context) },
      aesGcmKey,
      plainBytes,
    ),
  );
  const nonceAndCiphertext = new Uint8Array(nonce.length + ciphertext.length);
  nonceAndCiphertext.set(nonce);
  nonceAndCiphertext.set(ciphertext, nonce.length);
  return base64FromBytes(nonceAndCiphertext);
}

// TODO: Validate
/** Decrypts a value from sealedBase64, and throws when the key or context is wrong. */
async function openedBytes(
  aesGcmKey: CryptoKey,
  sealedValueBase64: string,
  context: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const nonceAndCiphertext = bytesFromBase64(sealedValueBase64);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: nonceAndCiphertext.slice(0, AES_GCM_NONCE_BYTE_COUNT),
        additionalData: textEncoder.encode(context),
      },
      aesGcmKey,
      nonceAndCiphertext.slice(AES_GCM_NONCE_BYTE_COUNT),
    ),
  );
}

// TODO: Validate
/** Derives the AES-256-GCM key that the secrets key is encrypted with from the account password. */
async function passwordKey(
  password: string,
  keyDerivationSaltBase64: string,
  keyDerivationIterations: number,
): Promise<CryptoKey> {
  const passwordKeyMaterial = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: bytesFromBase64(keyDerivationSaltBase64),
      iterations: keyDerivationIterations,
    },
    passwordKeyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// TODO: Validate
/** Returns the encrypted secrets that the server stores. */
export async function encryptedSecrets(
  secrets: Secrets,
  secretsKeyBytes: Uint8Array<ArrayBuffer>,
  userId: string,
): Promise<string> {
  return sealedBase64(
    await aesGcmKeyFromBytes(secretsKeyBytes),
    textEncoder.encode(JSON.stringify(secrets)),
    secretsContext(userId),
  );
}

// TODO: Validate
/** Decrypts the secrets that the server stores, and throws when the key does not open them. */
export async function decryptedSecrets(
  secretVault: SecretVault,
  secretsKeyBytes: Uint8Array<ArrayBuffer>,
  userId: string,
): Promise<Secrets> {
  const secretsJson = JSON.parse(
    textDecoder.decode(
      await openedBytes(
        await aesGcmKeyFromBytes(secretsKeyBytes),
        secretVault.encrypted_secrets,
        secretsContext(userId),
      ),
    ),
  ) as Partial<Secrets>;
  return {
    ...secretsJson,
    version: 1,
    plugin_key_to_profile: secretsJson.plugin_key_to_profile ?? {},
    custom_media_sign_ins: secretsJson.custom_media_sign_ins ?? [],
  };
}

// TODO: Validate
/** Returns a new random secrets key and the request that stores empty secrets with it. */
export async function newSecretVault(
  password: string,
  userId: string,
): Promise<{ secretsKeyBytes: Uint8Array<ArrayBuffer>; secretVaultCreate: SecretVaultCreate }> {
  const secretsKeyBytes = crypto.getRandomValues(new Uint8Array(SECRETS_KEY_BYTE_COUNT));
  const keyDerivationSaltBase64 = base64FromBytes(
    crypto.getRandomValues(new Uint8Array(KEY_DERIVATION_SALT_BYTE_COUNT)),
  );
  return {
    secretsKeyBytes,
    secretVaultCreate: {
      key_derivation_iterations: KEY_DERIVATION_ITERATIONS,
      key_derivation_salt: keyDerivationSaltBase64,
      password_wrapped_secrets_key: await sealedBase64(
        await passwordKey(password, keyDerivationSaltBase64, KEY_DERIVATION_ITERATIONS),
        secretsKeyBytes,
        passwordWrapContext(userId),
      ),
      encrypted_secrets: await encryptedSecrets(emptySecrets(), secretsKeyBytes, userId),
      current_password: password,
    },
  };
}

// TODO: Validate
/** Decrypts the secrets key with the account password, and throws when the password is wrong. */
export async function secretsKeyFromPassword(
  secretVault: SecretVault,
  password: string,
  userId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return openedBytes(
    await passwordKey(password, secretVault.key_derivation_salt, secretVault.key_derivation_iterations),
    secretVault.password_wrapped_secrets_key,
    passwordWrapContext(userId),
  );
}

// TODO: Validate
/** Makes the P-256 key pair that one device sign-in code is requested with. */
export async function newDeviceSignInKeyPair(): Promise<DeviceSignInKeyPair> {
  const deviceKeyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  return {
    devicePrivateKey: deviceKeyPair.privateKey,
    devicePublicKeyBase64: base64FromBytes(
      new Uint8Array(await crypto.subtle.exportKey("raw", deviceKeyPair.publicKey)),
    ),
  };
}

// TODO: Validate
/**
 * Decrypts the secrets key that the approving browser encrypted to this device's public key, with ECDH against the
 * browser's public key and HKDF-SHA256. Throws when the value was not encrypted to this device.
 */
export async function secretsKeyFromDeviceTransfer(
  devicePrivateKey: CryptoKey,
  approverPublicKeyBase64: string,
  transferWrappedSecretsKeyBase64: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const approverPublicKey = await crypto.subtle.importKey(
    "raw",
    bytesFromBase64(approverPublicKeyBase64),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: "ECDH", public: approverPublicKey },
    devicePrivateKey,
    256,
  );
  const hkdfKeyMaterial = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, ["deriveKey"]);
  const transferKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: textEncoder.encode(DEVICE_TRANSFER_CONTEXT),
    },
    hkdfKeyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  return openedBytes(transferKey, transferWrappedSecretsKeyBase64, DEVICE_TRANSFER_CONTEXT);
}

// TODO: Validate
/**
 * Returns the security code that this device shows for its public key, as XXXX-XXXX-XXXX. The code is the first 60
 * bits of the key's SHA-256 hash, so a server that swapped in its own key would make the website show another code.
 */
export async function deviceSecurityCode(devicePublicKeyBase64: string): Promise<string> {
  const publicKeyHash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytesFromBase64(devicePublicKeyBase64)));
  let first64Bits = 0n;
  for (const hashByte of publicKeyHash.slice(0, 8)) first64Bits = (first64Bits << 8n) | BigInt(hashByte);
  const first60Bits = first64Bits >> 4n;
  let securityCode = "";
  for (let characterIndex = 11; characterIndex >= 0; characterIndex--) {
    securityCode += SECURITY_CODE_ALPHABET[Number((first60Bits >> BigInt(characterIndex * 5)) & 31n)];
  }
  return `${securityCode.slice(0, 4)}-${securityCode.slice(4, 8)}-${securityCode.slice(8)}`;
}

// TODO: Validate
/**
 * Returns the secrets with each changed streaming profile's name and PIN set. An empty name or PIN is removed, and a
 * site whose profile is left empty is removed. The profile number and unknown keys are kept.
 */
export function secretsWithStreamingProfileChanges(
  currentSecrets: Secrets,
  streamingProfileChanges: StreamingProfileChange[],
): Secrets {
  const pluginKeyToProfile = { ...currentSecrets.plugin_key_to_profile };
  for (const { pluginKey, profileName, profilePin } of streamingProfileChanges) {
    const changedProfile: StoredPluginProfile = { ...pluginKeyToProfile[pluginKey] };
    if (profileName.length === 0) delete changedProfile.profile_name;
    else changedProfile.profile_name = profileName;
    if (profilePin.length === 0) delete changedProfile.pin;
    else changedProfile.pin = profilePin;
    if (Object.keys(changedProfile).length === 0) delete pluginKeyToProfile[pluginKey];
    else pluginKeyToProfile[pluginKey] = changedProfile;
  }
  return { ...currentSecrets, plugin_key_to_profile: pluginKeyToProfile };
}
