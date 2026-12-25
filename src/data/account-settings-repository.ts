// TODO: Validate
import { requiredString } from "./json-fields";
import { errorMessage } from "./load-errors";
import type { LocalAppStorage } from "./local-app-storage";
import type {
  ChannelRefreshSettings,
  PotentialDuplicateEpisodeSettingChanges,
  SourcePreference,
  SourcePreferenceWithEpisodeAvailability,
} from "./models";
import {
  base64FromBytes,
  bytesFromBase64,
  type CustomMediaSignIn,
  decryptedSecrets,
  encryptedSecrets,
  newSecretVault,
  type Secrets,
  type StreamingProfileChange,
  secretsKeyFromDeviceTransfer,
  secretsKeyFromPassword,
  secretsWithStreamingProfileChanges,
} from "./secret-vault";
import { ApiException, type StreamChannelerApi } from "./stream-channeler-api";
import { SerialTaskQueue } from "./task-queues";

// The server answers 409 when another device saved the encrypted secrets first.
const SECRET_VAULT_REVISION_CONFLICT_STATUS = 409;
const SECRET_VAULT_SAVE_ATTEMPT_LIMIT = 3;

// TODO: Validate
export class AccountSettingsRepository {
  private readonly api: StreamChannelerApi;
  private readonly preferences: LocalAppStorage;
  private readonly accountSettingsQueue = new SerialTaskQueue();

  // TODO: Validate
  constructor(api: StreamChannelerApi, preferences: LocalAppStorage) {
    this.api = api;
    this.preferences = preferences;
  }

  // TODO: Validate
  async loadSignedInUserIfReachable(): Promise<void> {
    try {
      this.preferences.saveSignedInUser(await this.api.fetchSignedInUser());
    } catch (signedInUserError) {
      console.warn("Couldn't load the account's refresh settings", signedInUserError);
    }
    await this.refreshSecretVault();
  }

  // TODO: Validate
  /** Saves the server's current encrypted secrets on this device, so a change from another device is shown. */
  async refreshSecretVault(): Promise<void> {
    try {
      this.preferences.saveSecretVault(await this.api.fetchSecretVault());
    } catch (secretVaultError) {
      console.warn("Couldn't load the encrypted secrets", secretVaultError);
    }
  }

  // TODO: Validate
  /**
   * Opens the user's encrypted secrets with the account password and stores the secrets key on this device, creating
   * empty encrypted secrets when the user has none yet. Throws when the password is wrong.
   */
  async unlockSecretsWithPassword(password: string): Promise<void> {
    const userId = await this.signedInUserId();
    const secretVault = await this.api.fetchSecretVault();
    if (secretVault !== null) {
      const secretsKeyBytes = await secretsKeyFromPassword(secretVault, password, userId);
      this.preferences.saveSecretsKey(userId, base64FromBytes(secretsKeyBytes), secretVault);
      return;
    }
    const { secretsKeyBytes, secretVaultCreate } = await newSecretVault(password, userId);
    const createdSecretVault = await this.api.createSecretVault(secretVaultCreate);
    this.preferences.saveSecretsKey(userId, base64FromBytes(secretsKeyBytes), createdSecretVault);
  }

  // TODO: Validate
  /**
   * Unlocks the encrypted secrets right after a password sign-in, which is the only moment the userscript has the
   * password without asking for it again. A failure only leaves the secrets locked, so it does not stop the sign-in.
   */
  async unlockSecretsAfterPasswordSignIn(password: string): Promise<void> {
    try {
      await this.unlockSecretsWithPassword(password);
    } catch (unlockError) {
      console.warn("Couldn't unlock the encrypted secrets", unlockError);
    }
  }

  // TODO: Validate
  /**
   * Decrypts the secrets key that the approving browser encrypted to this device and stores it. A failure only leaves
   * the secrets locked, so it does not stop the sign-in.
   */
  async storeSecretsKeyFromDeviceTransfer(
    devicePrivateKey: CryptoKey,
    approverPublicKeyBase64: string,
    transferWrappedSecretsKeyBase64: string,
  ): Promise<void> {
    try {
      const secretsKeyBytes = await secretsKeyFromDeviceTransfer(
        devicePrivateKey,
        approverPublicKeyBase64,
        transferWrappedSecretsKeyBase64,
      );
      const userId = await this.signedInUserId();
      const secretVault = await this.api.fetchSecretVault();
      if (secretVault === null) return;
      this.preferences.saveSecretsKey(userId, base64FromBytes(secretsKeyBytes), secretVault);
    } catch (transferError) {
      console.warn("Couldn't open the secrets key that the website sent", transferError);
    }
  }

  // TODO: Validate
  private async signedInUserId(): Promise<string> {
    const savedSignedInUserId = this.preferences.signedInUserId;
    if (savedSignedInUserId !== null) return savedSignedInUserId;
    const signedInUser = await this.api.fetchSignedInUser();
    this.preferences.saveSignedInUser(signedInUser);
    return requiredString(signedInUser.userJson, "id");
  }

  // TODO: Validate
  refreshUserSettings(onSuccess: () => void, onFailure: (failureMessage: string) => void): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        this.preferences.saveSignedInUser(await this.api.fetchSignedInUser());
        // A server without the encrypted secrets endpoint answers 404, which refreshSecretVault only logs.
        await this.refreshSecretVault();
        onSuccess();
      } catch (userSettingsError) {
        console.warn("Couldn't refresh the user settings", userSettingsError);
        onFailure(`Couldn't refresh the user settings: ${errorMessage(userSettingsError)}`);
      }
    });
  }

  // TODO: Validate
  /**
   * Saves the streaming profile changes in the encrypted secrets. When another device saved first, the changes are
   * made again to the newer secrets.
   */
  updateAccountStreamingProfiles(
    streamingProfileChanges: StreamingProfileChange[],
    onSaved: () => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        await this.saveChangedSecrets((currentSecrets) =>
          secretsWithStreamingProfileChanges(currentSecrets, streamingProfileChanges),
        );
        onSaved();
      } catch (profileError) {
        console.warn("Couldn't save the streaming profiles", profileError);
        onFailure(`Couldn't save the streaming profiles: ${errorMessage(profileError)}`);
      }
    });
  }

  // TODO: Validate
  /** Replaces the custom media sign-ins in the encrypted secrets. The other secrets are kept. */
  replaceCustomMediaSignIns(
    customMediaSignIns: CustomMediaSignIn[],
    onSaved: () => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        await this.saveChangedSecrets((currentSecrets) => ({
          ...currentSecrets,
          custom_media_sign_ins: customMediaSignIns,
        }));
        onSaved();
      } catch (signInError) {
        console.warn("Couldn't save the custom media sign-ins", signInError);
        onFailure(`Couldn't save the custom media sign-ins: ${errorMessage(signInError)}`);
      }
    });
  }

  // TODO: Validate
  /**
   * Changes the decrypted secrets with changeSecrets and saves them. When another device saved first, the server
   * refuses with 409, and the change is made again to the newer secrets.
   */
  private async saveChangedSecrets(changeSecrets: (currentSecrets: Secrets) => Secrets): Promise<void> {
    const storedSecretsKey = this.preferences.storedSecretsKey;
    if (storedSecretsKey === null) throw new Error("Unlock your encrypted profiles first");
    const secretsKeyBytes = bytesFromBase64(storedSecretsKey.secretsKeyBase64);
    let currentSecretVault = await this.api.fetchSecretVault();
    for (let saveAttemptNumber = 1; ; saveAttemptNumber++) {
      if (currentSecretVault === null) throw new Error("Your encrypted profiles were deleted");
      const changedSecrets = changeSecrets(
        await decryptedSecrets(currentSecretVault, secretsKeyBytes, storedSecretsKey.userId),
      );
      try {
        this.preferences.saveSecretVault(
          await this.api.updateSecretVault(
            await encryptedSecrets(changedSecrets, secretsKeyBytes, storedSecretsKey.userId),
            currentSecretVault.revision,
          ),
        );
        return;
      } catch (saveError) {
        const isRevisionConflict =
          saveError instanceof ApiException && saveError.statusCode === SECRET_VAULT_REVISION_CONFLICT_STATUS;
        if (!isRevisionConflict || saveAttemptNumber >= SECRET_VAULT_SAVE_ATTEMPT_LIMIT) throw saveError;
        currentSecretVault = await this.api.fetchSecretVault();
      }
    }
  }

  // TODO: Validate
  updateChannelRefreshSettings(
    channelId: string,
    channelRefreshSettings: ChannelRefreshSettings,
    onSaved: () => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        await this.api.updateChannelRefreshSettings(channelId, channelRefreshSettings);
        this.preferences.replaceAccountChannelRefreshSettings(channelId, channelRefreshSettings);
        onSaved();
      } catch (settingError) {
        console.warn(`Couldn't save ${channelId}'s refresh settings`, settingError);
        onFailure(`Couldn't save the channel's settings: ${errorMessage(settingError)}`);
      }
    });
  }

  // TODO: Validate
  /** Saves the account's duplicate episode settings and keeps the updated user on this device. */
  updatePotentialDuplicateEpisodeSettings(
    potentialDuplicateEpisodeSettingChanges: PotentialDuplicateEpisodeSettingChanges,
    onSaved: () => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        this.preferences.saveSignedInUser(
          await this.api.updatePotentialDuplicateEpisodeSettings(potentialDuplicateEpisodeSettingChanges),
        );
        onSaved();
      } catch (settingError) {
        console.warn("Couldn't save the duplicate episode settings", settingError);
        onFailure(`Couldn't save the duplicate episode settings: ${errorMessage(settingError)}`);
      }
    });
  }

  // TODO: Validate
  loadSourcePreferences(
    readsSavedDefault: boolean,
    onLoaded: (loadedSourcePreferences: SourcePreferenceWithEpisodeAvailability[]) => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        onLoaded(await this.api.fetchSourcePreferences(readsSavedDefault));
      } catch (sourcePreferencesError) {
        console.warn("Couldn't load the source priority", sourcePreferencesError);
        onFailure(`Couldn't load the source priority: ${errorMessage(sourcePreferencesError)}`);
      }
    });
  }

  // TODO: Validate
  /** Saves sourcePreferences as the account's default and as this client's source priority. */
  saveDefaultSourcePreferences(
    sourcePreferences: SourcePreference[],
    onSaved: () => void,
    onFailure: (failureMessage: string) => void,
  ): void {
    void this.accountSettingsQueue.run(async () => {
      try {
        await this.api.updateDefaultSourcePreferences(sourcePreferences);
        this.preferences.localSourcePreferences = sourcePreferences;
        onSaved();
      } catch (sourcePreferencesError) {
        console.warn("Couldn't save the default source priority", sourcePreferencesError);
        onFailure(`Couldn't save the default source priority: ${errorMessage(sourcePreferencesError)}`);
      }
    });
  }
}
