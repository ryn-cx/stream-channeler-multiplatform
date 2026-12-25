// TODO: Validate
import { beforeEach, describe, expect, it, vi } from "vitest";
import secretVaultVectors from "./secret-vault-vectors.json";

const gmValueKeyToStoredValue = new Map<string, unknown>();

vi.mock("../../src/userscript/gm-values", () => ({
  readGmValue: async (valueKey: string) => gmValueKeyToStoredValue.get(valueKey),
  writeGmValue: async (valueKey: string, storedValue: unknown) => {
    if (storedValue === null || storedValue === undefined) {
      gmValueKeyToStoredValue.delete(valueKey);
    } else {
      gmValueKeyToStoredValue.set(valueKey, storedValue);
    }
  },
  listenForGmValueChange: () => () => undefined,
}));

const { LocalAppStorage } = await import("../../src/data/local-app-storage");

const VECTOR_SECRET_VAULT = {
  key_derivation_iterations: secretVaultVectors.key_derivation_iterations,
  key_derivation_salt: secretVaultVectors.key_derivation_salt,
  password_wrapped_secrets_key: secretVaultVectors.password_wrapped_secrets_key,
  encrypted_secrets: secretVaultVectors.encrypted_secrets,
  revision: 1,
};

describe("LocalAppStorage", () => {
  beforeEach(() => gmValueKeyToStoredValue.clear());

  it("uses the Android app's defaults", async () => {
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.showsUpNextInformation).toBe(false);
    expect(localAppStorage.streamingSiteSettings("Crunchyroll").checkedPlayNextEpisodeMoments).toEqual([]);
    expect(localAppStorage.afterVideoEnds).toBe("PLAY_NEXT_VIDEO");
    expect(localAppStorage.guideScope).toBe("PUBLIC");
  });

  it("falls back to the default when a saved choice is no longer one of the choices", async () => {
    gmValueKeyToStoredValue.set("guideScope", "REMOVED_SCOPE");
    gmValueKeyToStoredValue.set("afterVideoEnds", "RETURN_TO_GUIDE");
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.guideScope).toBe("PUBLIC");
    expect(localAppStorage.afterVideoEnds).toBe("RETURN_TO_GUIDE");
  });

  it("reads the account's profiles from the encrypted secrets and the device profile of a site they do not have", async () => {
    gmValueKeyToStoredValue.set("accessToken", "token");
    gmValueKeyToStoredValue.set("settingsKeyToDeviceStreamingProfile", {
      Netflix: { profileName: "Device", profilePin: "5678" },
      Hulu: { profileName: "Device Hulu", profilePin: "" },
      Crunchyroll: { profileName: "Device Crunchyroll", profilePin: "4321" },
    });
    gmValueKeyToStoredValue.set("storedSecretsKey", {
      userId: secretVaultVectors.user_id,
      secretsKeyBase64: secretVaultVectors.secrets_key,
    });
    gmValueKeyToStoredValue.set("secretVault", VECTOR_SECRET_VAULT);
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.secretsLockState).toBe("UNLOCKED");
    expect(localAppStorage.streamingProfileName("Netflix")).toBe("Kids");
    expect(localAppStorage.streamingProfilePin("Netflix")).toBe("1234");
    // Hulu's encrypted profile has only the number that Android uses, so its empty name is used over the device's.
    expect(localAppStorage.streamingProfileName("Hulu")).toBe("");
    expect(localAppStorage.streamingProfileName("Crunchyroll")).toBe("Device Crunchyroll");
    expect(localAppStorage.streamingProfilePin("Crunchyroll")).toBe("4321");
    expect(localAppStorage.customMediaSignIns()).toEqual([
      { web_address_prefix: "https://files.example.com/", username: "someone", password: "p@ss:w/rd ü" },
    ]);
  });

  it("forgets a stored secrets key that does not open the encrypted secrets and uses the device profile", async () => {
    gmValueKeyToStoredValue.set("accessToken", "token");
    gmValueKeyToStoredValue.set("storedSecretsKey", {
      userId: secretVaultVectors.user_id,
      secretsKeyBase64: btoa("x".repeat(32)),
    });
    gmValueKeyToStoredValue.set("secretVault", VECTOR_SECRET_VAULT);
    gmValueKeyToStoredValue.set("settingsKeyToDeviceStreamingProfile", {
      Netflix: { profileName: "Device", profilePin: "" },
    });
    const localAppStorage = await LocalAppStorage.load();
    await localAppStorage.finishPendingWrites();
    expect(localAppStorage.secretsLockState).toBe("LOCKED");
    expect(localAppStorage.streamingProfileName("Netflix")).toBe("Device");
    expect(gmValueKeyToStoredValue.has("storedSecretsKey")).toBe(false);
  });

  it("reads the profile saved on this device when signed out", async () => {
    gmValueKeyToStoredValue.set("settingsKeyToDeviceStreamingProfile", {
      Netflix: { profileName: "Device", profilePin: "5678" },
    });
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.streamingProfileName("Netflix")).toBe("Device");
    expect(localAppStorage.streamingProfilePin("Netflix")).toBe("5678");
  });

  it("reads the duplicate episode settings from the account and maps the API's sub or dub value", async () => {
    gmValueKeyToStoredValue.set("accessToken", "token");
    gmValueKeyToStoredValue.set("accountUserJson", {
      shows_potential_duplicate_episodes: true,
      sub_dub_choice: "dub",
    });
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.showsPotentialDuplicateEpisodes).toBe(true);
    expect(localAppStorage.subDubChoice).toBe("DUB");
  });

  it("hides duplicates and allows both versions when the account has no duplicate episode settings", async () => {
    const localAppStorage = await LocalAppStorage.load();
    expect(localAppStorage.showsPotentialDuplicateEpisodes).toBe(false);
    expect(localAppStorage.subDubChoice).toBe("BOTH");
  });

  it("raises the minimum episode seed above every channel's seed and forgets the channel seeds", async () => {
    const localAppStorage = await LocalAppStorage.load();
    localAppStorage.saveLocalChannelEpisodeSeed("channel-1", 4);
    localAppStorage.advanceLocalMinimumEpisodeSeed();
    expect(localAppStorage.loadLocalSeeds()).toEqual({
      minimumEpisodeOrderSeed: 5,
      channelOrderSeed: 0,
      channelIdToEpisodeOrderSeed: {},
    });
  });
});
