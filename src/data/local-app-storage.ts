// TODO: Validate
import type { AutoplayCheck } from "../playback/autoplay-check";
import type { ActivePlayback, PendingPlaybackOutcome } from "../playback/playback-monitor";
import { DEFAULT_STREAMING_SITE_SETTINGS, type StreamingSiteSettings } from "../streamingsites/streaming-site-settings";
import { listenForGmValueChange, readGmValue, writeGmValue } from "../userscript/gm-values";
import { isJsonObject, type JsonObject, optionalString } from "./json-fields";
import {
  type AccountRefreshSettings,
  type AfterVideoEnds,
  ALL_EPISODE_TITLE_CHOICES,
  ALL_GUIDE_SCOPES,
  accountRefreshSettingsFromJson,
  type ChannelRefreshSettings,
  channelRefreshSettingsJson,
  type EpisodeTitleChoice,
  followsAccountDefaults,
  type GuideScope,
  type OrderSeeds,
  type SignedInUser,
  type SourcePreference,
  type SubDubChoice,
  showsPotentialDuplicateEpisodesFromJson,
  subDubChoiceFromJson,
} from "./models";
import {
  bytesFromBase64,
  type CustomMediaSignIn,
  decryptedSecrets,
  type Secrets,
  type SecretVault,
  type StoredPluginProfile,
  type StoredSecretsKey,
} from "./secret-vault";

export const DEFAULT_MINIMUM_VIDEO_MINUTES = 0;
export const DEFAULT_GUIDE_DETAILS_HEIGHT_PERCENT = 15;
export const DEFAULT_ZOOM_PERCENT = 100;

interface DeviceStreamingProfile {
  profileName: string;
  profilePin: string;
}

interface StoredValues {
  accessToken: string | null;
  signedInDisplayName: string | null;
  hasChosenAnonymous: boolean;
  afterVideoEnds: AfterVideoEnds;
  showsPlayerPageOverlay: boolean;
  alwaysShowsPlayerPageOverlay: boolean;
  unmonitoredOverlayFillsWindow: boolean;
  unmonitoredOverlayAlertsOnEnd: boolean;
  nextEpisodeCountdownSeconds: number;
  showsUpNextInformation: boolean;
  showsCondensedGuide: boolean;
  showsGuideSourceLogos: boolean;
  sizesGuideVideosByText: boolean;
  episodeTitleChoice: EpisodeTitleChoice;
  minimumVideoMinutes: number;
  guideDetailsHeightPercent: number;
  zoomPercent: number;
  guideScope: GuideScope;
  marksStartedVideosWatched: boolean;
  marksFinishedVideosCompleted: boolean;
  activePlayback: ActivePlayback | null;
  pendingPlaybackOutcome: PendingPlaybackOutcome | null;
  accountUserJson: JsonObject | null;
  storedSecretsKey: StoredSecretsKey | null;
  secretVault: SecretVault | null;
  localMinimumEpisodeOrderSeed: number;
  localChannelOrderSeed: number;
  localChannelIdToEpisodeSeed: Record<string, number>;
  watchedEpisodeIdToWatchedAt: Record<string, number>;
  settingsKeyToDeviceStreamingProfile: Record<string, DeviceStreamingProfile>;
  pluginKeyToStreamingSiteSettings: Record<string, Partial<StreamingSiteSettings>>;
  pluginKeyToAutoplayCheck: Record<string, AutoplayCheck>;
  localSourcePreferences: SourcePreference[] | null;
}

export type StoredValueKey = keyof StoredValues;

const DEFAULT_STORED_VALUES: StoredValues = {
  accessToken: null,
  signedInDisplayName: null,
  hasChosenAnonymous: false,
  afterVideoEnds: "PLAY_NEXT_VIDEO",
  showsPlayerPageOverlay: true,
  alwaysShowsPlayerPageOverlay: false,
  unmonitoredOverlayFillsWindow: false,
  unmonitoredOverlayAlertsOnEnd: true,
  nextEpisodeCountdownSeconds: 0,
  showsUpNextInformation: false,
  showsCondensedGuide: false,
  showsGuideSourceLogos: true,
  sizesGuideVideosByText: false,
  episodeTitleChoice: "TMDB_WITH_SOURCE_DIFFERENCES",
  minimumVideoMinutes: DEFAULT_MINIMUM_VIDEO_MINUTES,
  guideDetailsHeightPercent: DEFAULT_GUIDE_DETAILS_HEIGHT_PERCENT,
  zoomPercent: DEFAULT_ZOOM_PERCENT,
  guideScope: "PUBLIC",
  marksStartedVideosWatched: true,
  marksFinishedVideosCompleted: true,
  activePlayback: null,
  pendingPlaybackOutcome: null,
  accountUserJson: null,
  storedSecretsKey: null,
  secretVault: null,
  localMinimumEpisodeOrderSeed: 0,
  localChannelOrderSeed: 0,
  localChannelIdToEpisodeSeed: {},
  watchedEpisodeIdToWatchedAt: {},
  settingsKeyToDeviceStreamingProfile: {},
  pluginKeyToStreamingSiteSettings: {},
  pluginKeyToAutoplayCheck: {},
  localSourcePreferences: null,
};

const STORED_VALUE_KEYS = Object.keys(DEFAULT_STORED_VALUES) as StoredValueKey[];
const SECRETS_STORED_VALUE_KEYS: StoredValueKey[] = ["storedSecretsKey", "secretVault"];

/** Whether the signed-in user's encrypted secrets are open on this device. */
export type SecretsLockState = "UNLOCKED" | "LOCKED" | "NOT_SET_UP";

// Stored values that must be one of a fixed set of names. A saved name that is no longer in the set falls back to the
// default, like the Android app's enumPreference.
const STORED_VALUE_KEY_TO_ALLOWED_NAMES: Partial<Record<StoredValueKey, readonly string[]>> = {
  afterVideoEnds: ["PLAY_NEXT_VIDEO", "RETURN_TO_GUIDE"],
  guideScope: ALL_GUIDE_SCOPES,
  episodeTitleChoice: ALL_EPISODE_TITLE_CHOICES,
};

// TODO: Validate
function storedValueOrDefault(storedValueKey: StoredValueKey, savedValue: unknown): unknown {
  if (savedValue === undefined || savedValue === null) return DEFAULT_STORED_VALUES[storedValueKey];
  const allowedNames = STORED_VALUE_KEY_TO_ALLOWED_NAMES[storedValueKey];
  if (allowedNames !== undefined && (typeof savedValue !== "string" || !allowedNames.includes(savedValue))) {
    return DEFAULT_STORED_VALUES[storedValueKey];
  }
  return savedValue;
}

// TODO: Validate
export class LocalAppStorage {
  private readonly storedValues: StoredValues;
  private readonly changeListeners = new Set<(changedKeys: StoredValueKey[]) => void>();
  private readonly pendingWrites = new Set<Promise<void>>();
  // The decrypted secrets are kept only in memory. The storage keeps the encrypted secrets and the key that opens them.
  private openedSecrets: Secrets | null = null;
  private latestSecretsDecryptionNumber = 0;

  // TODO: Validate
  private constructor(storedValues: StoredValues) {
    this.storedValues = storedValues;
    for (const storedValueKey of STORED_VALUE_KEYS) {
      listenForGmValueChange(storedValueKey, (changedValue) => {
        Object.assign(this.storedValues, {
          [storedValueKey]: storedValueOrDefault(storedValueKey, changedValue),
        });
        for (const changeListener of [...this.changeListeners]) changeListener([storedValueKey]);
        // Another tab writes the secrets key and the encrypted secrets as two changes, so a key that does not open
        // the older encrypted secrets between them is not forgotten here.
        if (SECRETS_STORED_VALUE_KEYS.includes(storedValueKey)) void this.decryptSecrets(false);
      });
    }
  }

  // TODO: Validate
  static async load(): Promise<LocalAppStorage> {
    const savedValueEntries = await Promise.all(
      STORED_VALUE_KEYS.map(async (storedValueKey) => [storedValueKey, await readGmValue(storedValueKey)] as const),
    );
    const savedValues = Object.fromEntries(
      savedValueEntries.map(([storedValueKey, savedValue]) => [
        storedValueKey,
        storedValueOrDefault(storedValueKey, savedValue),
      ]),
    );
    const localAppStorage = new LocalAppStorage({ ...DEFAULT_STORED_VALUES, ...savedValues } as StoredValues);
    await localAppStorage.decryptSecrets(true);
    return localAppStorage;
  }

  // TODO: Validate
  addChangeListener(changeListener: (changedKeys: StoredValueKey[]) => void): void {
    this.changeListeners.add(changeListener);
  }

  // TODO: Validate
  removeChangeListener(changeListener: (changedKeys: StoredValueKey[]) => void): void {
    this.changeListeners.delete(changeListener);
  }

  // TODO: Validate
  private write(changedValues: Partial<StoredValues>): Promise<void> {
    Object.assign(this.storedValues, changedValues);
    const pendingWrite = Promise.all(
      Object.entries(changedValues).map(([changedKey, changedValue]) =>
        writeGmValue(changedKey, changedValue as Tampermonkey.StorageValue),
      ),
    ).then(() => undefined);
    this.pendingWrites.add(pendingWrite);
    void pendingWrite.finally(() => this.pendingWrites.delete(pendingWrite)).catch(() => undefined);
    if (SECRETS_STORED_VALUE_KEYS.some((secretsStoredValueKey) => secretsStoredValueKey in changedValues)) {
      void this.decryptSecrets(true);
    }
    return pendingWrite;
  }

  // TODO: Validate
  /**
   * Decrypts the stored encrypted secrets with the stored secrets key into memory, and tells the change listeners.
   * With forgetsKeyThatDoesNotOpenSecrets, a key that no longer opens the secrets is forgotten, for example after the
   * secrets were deleted and made again from another device.
   */
  private async decryptSecrets(forgetsKeyThatDoesNotOpenSecrets: boolean): Promise<void> {
    const secretsDecryptionNumber = ++this.latestSecretsDecryptionNumber;
    const { storedSecretsKey, secretVault } = this.storedValues;
    let openedSecrets: Secrets | null = null;
    let doesKeyOpenSecrets = true;
    if (storedSecretsKey !== null && secretVault !== null) {
      try {
        openedSecrets = await decryptedSecrets(
          secretVault,
          bytesFromBase64(storedSecretsKey.secretsKeyBase64),
          storedSecretsKey.userId,
        );
      } catch (secretsDecryptionError) {
        console.warn("The stored secrets key does not open the encrypted secrets", secretsDecryptionError);
        doesKeyOpenSecrets = false;
      }
    }
    // The values are compared by content because a change listener replaces them with equal copies.
    const areStoredSecretsUnchanged =
      this.storedValues.storedSecretsKey?.secretsKeyBase64 === storedSecretsKey?.secretsKeyBase64 &&
      this.storedValues.secretVault?.encrypted_secrets === secretVault?.encrypted_secrets;
    // A later decryption of the same values can be the one that tells the listeners, so the key is forgotten here.
    if (!doesKeyOpenSecrets && forgetsKeyThatDoesNotOpenSecrets && areStoredSecretsUnchanged) {
      void this.write({ storedSecretsKey: null });
    }
    if (secretsDecryptionNumber !== this.latestSecretsDecryptionNumber) return;
    this.openedSecrets = openedSecrets;
    for (const changeListener of [...this.changeListeners]) changeListener(["secretVault"]);
  }

  // TODO: Validate
  async finishPendingWrites(): Promise<void> {
    await Promise.allSettled([...this.pendingWrites]);
  }

  // TODO: Validate
  get accessToken(): string | null {
    return this.storedValues.accessToken;
  }

  // TODO: Validate
  set accessToken(accessToken: string | null) {
    void this.write({ accessToken });
  }

  // TODO: Validate
  get signedInDisplayName(): string | null {
    return this.storedValues.signedInDisplayName;
  }

  // TODO: Validate
  set signedInDisplayName(signedInDisplayName: string | null) {
    void this.write({ signedInDisplayName });
  }

  // TODO: Validate
  get hasChosenAnonymous(): boolean {
    return this.storedValues.hasChosenAnonymous;
  }

  // TODO: Validate
  set hasChosenAnonymous(hasChosenAnonymous: boolean) {
    void this.write({ hasChosenAnonymous });
  }

  // TODO: Validate
  get isSignedIn(): boolean {
    return (this.storedValues.accessToken ?? "").length > 0;
  }

  // TODO: Validate
  get hasFinishedLogin(): boolean {
    return this.isSignedIn || this.hasChosenAnonymous;
  }

  // TODO: Validate
  get afterVideoEnds(): AfterVideoEnds {
    return this.storedValues.afterVideoEnds;
  }

  // TODO: Validate
  set afterVideoEnds(afterVideoEnds: AfterVideoEnds) {
    void this.write({ afterVideoEnds });
  }

  // TODO: Validate
  get showsPlayerPageOverlay(): boolean {
    return this.storedValues.showsPlayerPageOverlay;
  }

  // TODO: Validate
  set showsPlayerPageOverlay(showsPlayerPageOverlay: boolean) {
    void this.write({ showsPlayerPageOverlay });
  }

  // TODO: Validate
  /** Whether the player page's debug overlay stays on screen. It is switched from the userscript manager's menu. */
  get alwaysShowsPlayerPageOverlay(): boolean {
    return this.storedValues.alwaysShowsPlayerPageOverlay;
  }

  // TODO: Validate
  /** Whether the debug overlay on a page that is not watching a video fills the window with the player. */
  get unmonitoredOverlayFillsWindow(): boolean {
    return this.storedValues.unmonitoredOverlayFillsWindow;
  }

  // TODO: Validate
  set unmonitoredOverlayFillsWindow(unmonitoredOverlayFillsWindow: boolean) {
    void this.write({ unmonitoredOverlayFillsWindow });
  }

  // TODO: Validate
  /** Whether the debug overlay on a page that is not watching a video shows an alert when it detects the end. */
  get unmonitoredOverlayAlertsOnEnd(): boolean {
    return this.storedValues.unmonitoredOverlayAlertsOnEnd;
  }

  // TODO: Validate
  set unmonitoredOverlayAlertsOnEnd(unmonitoredOverlayAlertsOnEnd: boolean) {
    void this.write({ unmonitoredOverlayAlertsOnEnd });
  }

  // TODO: Validate
  get nextEpisodeCountdownSeconds(): number {
    return this.storedValues.nextEpisodeCountdownSeconds;
  }

  // TODO: Validate
  set nextEpisodeCountdownSeconds(nextEpisodeCountdownSeconds: number) {
    void this.write({ nextEpisodeCountdownSeconds });
  }

  // TODO: Validate
  get showsUpNextInformation(): boolean {
    return this.storedValues.showsUpNextInformation;
  }

  // TODO: Validate
  set showsUpNextInformation(showsUpNextInformation: boolean) {
    void this.write({ showsUpNextInformation });
  }

  // TODO: Validate
  get showsCondensedGuide(): boolean {
    return this.storedValues.showsCondensedGuide;
  }

  // TODO: Validate
  set showsCondensedGuide(showsCondensedGuide: boolean) {
    void this.write({ showsCondensedGuide });
  }

  // TODO: Validate
  get showsGuideSourceLogos(): boolean {
    return this.storedValues.showsGuideSourceLogos;
  }

  // TODO: Validate
  set showsGuideSourceLogos(showsGuideSourceLogos: boolean) {
    void this.write({ showsGuideSourceLogos });
  }

  // TODO: Validate
  get sizesGuideVideosByText(): boolean {
    return this.storedValues.sizesGuideVideosByText;
  }

  // TODO: Validate
  set sizesGuideVideosByText(sizesGuideVideosByText: boolean) {
    void this.write({ sizesGuideVideosByText });
  }

  // TODO: Validate
  /** Which titles the guide and Up next show. It is saved on this device only, like the website's browser setting. */
  get episodeTitleChoice(): EpisodeTitleChoice {
    return this.storedValues.episodeTitleChoice;
  }

  // TODO: Validate
  set episodeTitleChoice(episodeTitleChoice: EpisodeTitleChoice) {
    void this.write({ episodeTitleChoice });
  }

  // TODO: Validate
  get showsPotentialDuplicateEpisodes(): boolean {
    const accountUserJson = this.storedValues.accountUserJson;
    return accountUserJson === null ? false : showsPotentialDuplicateEpisodesFromJson(accountUserJson);
  }

  // TODO: Validate
  get subDubChoice(): SubDubChoice {
    const accountUserJson = this.storedValues.accountUserJson;
    return accountUserJson === null ? "BOTH" : subDubChoiceFromJson(accountUserJson);
  }

  // TODO: Validate
  get minimumVideoMinutes(): number {
    return this.storedValues.minimumVideoMinutes;
  }

  // TODO: Validate
  set minimumVideoMinutes(minimumVideoMinutes: number) {
    void this.write({ minimumVideoMinutes });
  }

  // TODO: Validate
  get guideDetailsHeightPercent(): number {
    return this.storedValues.guideDetailsHeightPercent;
  }

  // TODO: Validate
  set guideDetailsHeightPercent(guideDetailsHeightPercent: number) {
    void this.write({ guideDetailsHeightPercent });
  }

  // TODO: Validate
  get zoomPercent(): number {
    return this.storedValues.zoomPercent;
  }

  // TODO: Validate
  set zoomPercent(zoomPercent: number) {
    void this.write({ zoomPercent });
  }

  // TODO: Validate
  get guideScope(): GuideScope {
    return this.storedValues.guideScope;
  }

  // TODO: Validate
  set guideScope(guideScope: GuideScope) {
    void this.write({ guideScope });
  }

  // TODO: Validate
  get marksStartedVideosWatched(): boolean {
    return this.storedValues.marksStartedVideosWatched;
  }

  // TODO: Validate
  set marksStartedVideosWatched(marksStartedVideosWatched: boolean) {
    void this.write({ marksStartedVideosWatched });
  }

  // TODO: Validate
  get marksFinishedVideosCompleted(): boolean {
    return this.storedValues.marksFinishedVideosCompleted;
  }

  // TODO: Validate
  set marksFinishedVideosCompleted(marksFinishedVideosCompleted: boolean) {
    void this.write({ marksFinishedVideosCompleted });
  }

  // TODO: Validate
  /** Returns the source priority saved on this client, or null when the account's saved default applies. */
  get localSourcePreferences(): SourcePreference[] | null {
    return this.storedValues.localSourcePreferences;
  }

  // TODO: Validate
  set localSourcePreferences(localSourcePreferences: SourcePreference[] | null) {
    void this.write({ localSourcePreferences });
  }

  // TODO: Validate
  get activePlayback(): ActivePlayback | null {
    return this.storedValues.activePlayback;
  }

  // TODO: Validate
  saveActivePlayback(activePlayback: ActivePlayback | null): Promise<void> {
    return this.write({ activePlayback });
  }

  // TODO: Validate
  get pendingPlaybackOutcome(): PendingPlaybackOutcome | null {
    return this.storedValues.pendingPlaybackOutcome;
  }

  // TODO: Validate
  savePendingPlaybackOutcome(pendingPlaybackOutcome: PendingPlaybackOutcome | null): Promise<void> {
    return this.write({ pendingPlaybackOutcome });
  }

  // TODO: Validate
  get accountRefreshSettings(): AccountRefreshSettings | null {
    const accountUserJson = this.storedValues.accountUserJson;
    return accountUserJson === null ? null : accountRefreshSettingsFromJson(accountUserJson);
  }

  // TODO: Validate
  signOut(): void {
    void this.write({
      accessToken: null,
      signedInDisplayName: null,
      accountUserJson: null,
      storedSecretsKey: null,
      secretVault: null,
      hasChosenAnonymous: false,
      guideScope: "PUBLIC",
    });
  }

  // TODO: Validate
  loadLocalSeeds(): OrderSeeds {
    return {
      minimumEpisodeOrderSeed: this.storedValues.localMinimumEpisodeOrderSeed,
      channelOrderSeed: this.storedValues.localChannelOrderSeed,
      channelIdToEpisodeOrderSeed: { ...this.storedValues.localChannelIdToEpisodeSeed },
    };
  }

  // TODO: Validate
  saveLocalChannelEpisodeSeed(channelId: string, episodeSeed: number): void {
    void this.write({
      localChannelIdToEpisodeSeed: { ...this.storedValues.localChannelIdToEpisodeSeed, [channelId]: episodeSeed },
    });
  }

  // TODO: Validate
  advanceLocalChannelOrderSeed(): void {
    void this.write({ localChannelOrderSeed: this.storedValues.localChannelOrderSeed + 1 });
  }

  // TODO: Validate
  advanceLocalMinimumEpisodeSeed(): void {
    const orderSeeds = this.loadLocalSeeds();
    const highestEpisodeSeed = Math.max(
      ...Object.values(orderSeeds.channelIdToEpisodeOrderSeed),
      orderSeeds.minimumEpisodeOrderSeed,
    );
    void this.write({ localMinimumEpisodeOrderSeed: highestEpisodeSeed + 1, localChannelIdToEpisodeSeed: {} });
  }

  // TODO: Validate
  readWatchedEpisodeIds(): Set<string> {
    return new Set(Object.keys(this.storedValues.watchedEpisodeIdToWatchedAt));
  }

  // TODO: Validate
  rememberWatchedEpisode(episodeId: string): void {
    const newestWatchedEntries = Object.entries({
      ...this.storedValues.watchedEpisodeIdToWatchedAt,
      [episodeId]: Date.now(),
    })
      .sort(([, firstWatchedAt], [, secondWatchedAt]) => secondWatchedAt - firstWatchedAt)
      .slice(0, 2000);
    void this.write({ watchedEpisodeIdToWatchedAt: Object.fromEntries(newestWatchedEntries) });
  }

  // TODO: Validate
  forgetWatchedEpisode(episodeId: string): void {
    const remainingWatchedEpisodes = { ...this.storedValues.watchedEpisodeIdToWatchedAt };
    delete remainingWatchedEpisodes[episodeId];
    void this.write({ watchedEpisodeIdToWatchedAt: remainingWatchedEpisodes });
  }

  // TODO: Validate
  /** Returns the id of the signed-in user, or null when the account was not loaded. */
  get signedInUserId(): string | null {
    const accountUserJson = this.storedValues.accountUserJson;
    return accountUserJson === null ? null : optionalString(accountUserJson, "id");
  }

  // TODO: Validate
  get storedSecretsKey(): StoredSecretsKey | null {
    return this.storedValues.storedSecretsKey;
  }

  // TODO: Validate
  get secretsLockState(): SecretsLockState {
    if (this.openedSecrets !== null) return "UNLOCKED";
    return this.storedValues.secretVault === null ? "NOT_SET_UP" : "LOCKED";
  }

  // TODO: Validate
  /** Saves the encrypted secrets that the server returned, so every tab of the userscript can decrypt them. */
  saveSecretVault(secretVault: SecretVault | null): void {
    void this.write({ secretVault });
  }

  // TODO: Validate
  /** Saves the key that opens the user's encrypted secrets, together with the encrypted secrets it opens. */
  saveSecretsKey(userId: string, secretsKeyBase64: string, secretVault: SecretVault): void {
    void this.write({ storedSecretsKey: { userId, secretsKeyBase64 }, secretVault });
  }

  // TODO: Validate
  /** Returns the custom media sign-ins of the signed-in user, or none while the secrets are locked. */
  customMediaSignIns(): CustomMediaSignIn[] {
    if (!this.isSignedIn) return [];
    return this.openedSecrets?.custom_media_sign_ins ?? [];
  }

  // TODO: Validate
  /**
   * Returns the signed-in user's encrypted profile of the streaming site, or null when signed out, while the secrets
   * are locked, or when the secrets have no profile for the site. The device profile is used when this is null.
   */
  private accountStreamingProfile(streamingServiceKey: string): StoredPluginProfile | null {
    if (!this.isSignedIn) return null;
    return this.openedSecrets?.plugin_key_to_profile[streamingServiceKey] ?? null;
  }

  // TODO: Validate
  saveSignedInUser(signedInUser: SignedInUser): void {
    void this.write({ accountUserJson: signedInUser.userJson, signedInDisplayName: signedInUser.username });
  }

  // TODO: Validate
  replaceAccountChannelRefreshSettings(channelId: string, channelRefreshSettings: ChannelRefreshSettings): void {
    this.updateAccountUserJson((accountUserJson) => {
      const savedChannelIdToRefreshSettings = accountUserJson.channel_id_to_refresh_settings;
      const channelIdToRefreshSettingsJson: JsonObject = isJsonObject(savedChannelIdToRefreshSettings)
        ? { ...savedChannelIdToRefreshSettings }
        : {};
      if (followsAccountDefaults(channelRefreshSettings)) {
        delete channelIdToRefreshSettingsJson[channelId];
      } else {
        channelIdToRefreshSettingsJson[channelId] = channelRefreshSettingsJson(channelRefreshSettings);
      }
      accountUserJson.channel_id_to_refresh_settings = channelIdToRefreshSettingsJson;
    });
  }

  // TODO: Validate
  private updateAccountUserJson(updateSavedAccountUserJson: (accountUserJson: JsonObject) => void): void {
    const savedAccountUserJson: JsonObject = structuredClone(this.storedValues.accountUserJson ?? {});
    updateSavedAccountUserJson(savedAccountUserJson);
    void this.write({ accountUserJson: savedAccountUserJson });
  }

  // TODO: Validate
  /** Returns the last autoplay check of the streaming site named pluginKey, or null when it was never checked. */
  autoplayCheck(pluginKey: string): AutoplayCheck | null {
    return this.storedValues.pluginKeyToAutoplayCheck[pluginKey] ?? null;
  }

  // TODO: Validate
  writeAutoplayCheck(pluginKey: string, autoplayCheck: AutoplayCheck): void {
    void this.write({
      pluginKeyToAutoplayCheck: { ...this.storedValues.pluginKeyToAutoplayCheck, [pluginKey]: autoplayCheck },
    });
  }

  // TODO: Validate
  /** Returns the settings of the streaming site named pluginKey, with defaults for the settings it has not saved. */
  streamingSiteSettings(pluginKey: string): StreamingSiteSettings {
    return { ...DEFAULT_STREAMING_SITE_SETTINGS, ...this.storedValues.pluginKeyToStreamingSiteSettings[pluginKey] };
  }

  // TODO: Validate
  /** Saves changedSiteSettings for every streaming site in pluginKeys at once. */
  writeStreamingSiteSettings(pluginKeys: string[], changedSiteSettings: Partial<StreamingSiteSettings>): void {
    const pluginKeyToStreamingSiteSettings = { ...this.storedValues.pluginKeyToStreamingSiteSettings };
    for (const pluginKey of pluginKeys) {
      pluginKeyToStreamingSiteSettings[pluginKey] = {
        ...pluginKeyToStreamingSiteSettings[pluginKey],
        ...changedSiteSettings,
      };
    }
    void this.write({ pluginKeyToStreamingSiteSettings });
  }

  // TODO: Validate
  streamingProfileName(streamingServiceKey: string): string {
    const accountStreamingProfile = this.accountStreamingProfile(streamingServiceKey);
    if (accountStreamingProfile !== null) return accountStreamingProfile.profile_name ?? "";
    return this.storedValues.settingsKeyToDeviceStreamingProfile[streamingServiceKey]?.profileName ?? "";
  }

  // TODO: Validate
  streamingProfilePin(streamingServiceKey: string): string {
    const accountStreamingProfile = this.accountStreamingProfile(streamingServiceKey);
    if (accountStreamingProfile !== null) return accountStreamingProfile.pin ?? "";
    return this.storedValues.settingsKeyToDeviceStreamingProfile[streamingServiceKey]?.profilePin ?? "";
  }

  // TODO: Validate
  writeStreamingProfile(streamingServiceKey: string, profileName: string, profilePin: string): void {
    this.writeDeviceStreamingProfile(streamingServiceKey, { profileName, profilePin });
  }

  // TODO: Validate
  private writeDeviceStreamingProfile(
    streamingServiceKey: string,
    changedProfileFields: Partial<DeviceStreamingProfile>,
  ): void {
    const savedDeviceStreamingProfile = this.storedValues.settingsKeyToDeviceStreamingProfile[streamingServiceKey] ?? {
      profileName: "",
      profilePin: "",
    };
    void this.write({
      settingsKeyToDeviceStreamingProfile: {
        ...this.storedValues.settingsKeyToDeviceStreamingProfile,
        [streamingServiceKey]: { ...savedDeviceStreamingProfile, ...changedProfileFields },
      },
    });
  }
}
