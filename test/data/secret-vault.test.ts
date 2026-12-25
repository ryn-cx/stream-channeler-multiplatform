// TODO: Validate
import { describe, expect, it } from "vitest";
import {
  base64FromBytes,
  bytesFromBase64,
  decryptedSecrets,
  deviceSecurityCode,
  encryptedSecrets,
  newSecretVault,
  type SecretVault,
  secretsKeyFromDeviceTransfer,
  secretsKeyFromPassword,
  secretsWithStreamingProfileChanges,
} from "../../src/data/secret-vault";
import secretVaultVectors from "./secret-vault-vectors.json";

// The vectors were made by the website's code and checked with Python's cryptography package.
const VECTOR_SECRET_VAULT: SecretVault = {
  key_derivation_iterations: secretVaultVectors.key_derivation_iterations,
  key_derivation_salt: secretVaultVectors.key_derivation_salt,
  password_wrapped_secrets_key: secretVaultVectors.password_wrapped_secrets_key,
  encrypted_secrets: secretVaultVectors.encrypted_secrets,
  revision: 1,
};

describe("secret vault", () => {
  it("opens the secrets key with the password key", async () => {
    const secretsKeyBytes = await secretsKeyFromPassword(
      VECTOR_SECRET_VAULT,
      secretVaultVectors.password,
      secretVaultVectors.user_id,
    );
    expect(base64FromBytes(secretsKeyBytes)).toBe(secretVaultVectors.secrets_key);
  });

  it("refuses a wrong password", async () => {
    await expect(
      secretsKeyFromPassword(VECTOR_SECRET_VAULT, "not the password", secretVaultVectors.user_id),
    ).rejects.toThrow();
  });

  it("opens the encrypted secrets and keeps the keys it does not know", async () => {
    const secrets = await decryptedSecrets(
      VECTOR_SECRET_VAULT,
      bytesFromBase64(secretVaultVectors.secrets_key),
      secretVaultVectors.user_id,
    );
    expect(secrets).toEqual(JSON.parse(secretVaultVectors.secrets_json));
  });

  it("opens the secrets key that the approving browser encrypted to the device", async () => {
    const devicePrivateKey = await crypto.subtle.importKey(
      "pkcs8",
      bytesFromBase64(secretVaultVectors.device_private_key_pkcs8),
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"],
    );
    const secretsKeyBytes = await secretsKeyFromDeviceTransfer(
      devicePrivateKey,
      secretVaultVectors.approver_public_key,
      secretVaultVectors.transfer_wrapped_secrets_key,
    );
    expect(base64FromBytes(secretsKeyBytes)).toBe(secretVaultVectors.secrets_key);
  });

  it("makes the security code from the device's public key", async () => {
    expect(await deviceSecurityCode(secretVaultVectors.device_public_key)).toBe(
      secretVaultVectors.device_security_code,
    );
  });

  it("decrypts the secrets it encrypted", async () => {
    const secretsKeyBytes = bytesFromBase64(secretVaultVectors.secrets_key);
    const vectorSecrets = JSON.parse(secretVaultVectors.secrets_json);
    const reencryptedSecretVault = {
      ...VECTOR_SECRET_VAULT,
      encrypted_secrets: await encryptedSecrets(vectorSecrets, secretsKeyBytes, secretVaultVectors.user_id),
    };
    expect(await decryptedSecrets(reencryptedSecretVault, secretsKeyBytes, secretVaultVectors.user_id)).toEqual(
      vectorSecrets,
    );
    await expect(decryptedSecrets(reencryptedSecretVault, secretsKeyBytes, "another-user-id")).rejects.toThrow();
  });

  it("creates empty secrets that the password opens", async () => {
    const { secretsKeyBytes, secretVaultCreate } = await newSecretVault(
      secretVaultVectors.password,
      secretVaultVectors.user_id,
    );
    const createdSecretVault = { ...secretVaultCreate, revision: 1 };
    expect(
      await secretsKeyFromPassword(createdSecretVault, secretVaultVectors.password, secretVaultVectors.user_id),
    ).toEqual(secretsKeyBytes);
    expect(await decryptedSecrets(createdSecretVault, secretsKeyBytes, secretVaultVectors.user_id)).toEqual({
      version: 1,
      plugin_key_to_profile: {},
      custom_media_sign_ins: [],
    });
  });

  it("changes profile names and PINs, keeps the profile number and unknown keys, and drops empty profiles", () => {
    const changedSecrets = secretsWithStreamingProfileChanges(
      {
        version: 1,
        plugin_key_to_profile: {
          Netflix: { profile_name: "Kids", pin: "1234", future_field: true },
          Hulu: { profile_name: "Me", profile_number: 2 },
          Max: { profile_name: "Old" },
        },
        custom_media_sign_ins: [],
        future_key: { kept: true },
      },
      [
        { pluginKey: "Netflix", profileName: "Adults", profilePin: "" },
        { pluginKey: "Hulu", profileName: "", profilePin: "" },
        { pluginKey: "Max", profileName: "", profilePin: "" },
        { pluginKey: "Peacock", profileName: "New", profilePin: "42" },
      ],
    );
    expect(changedSecrets).toEqual({
      version: 1,
      plugin_key_to_profile: {
        Netflix: { profile_name: "Adults", future_field: true },
        Hulu: { profile_number: 2 },
        Peacock: { profile_name: "New", pin: "42" },
      },
      custom_media_sign_ins: [],
      future_key: { kept: true },
    });
  });
});
