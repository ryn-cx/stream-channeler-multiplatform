// TODO: Validate

import { errorMessage } from "../../data/load-errors";
import {
  DEFAULT_GUIDE_DETAILS_HEIGHT_PERCENT,
  DEFAULT_MINIMUM_VIDEO_MINUTES,
  DEFAULT_ZOOM_PERCENT,
} from "../../data/local-app-storage";
import {
  ALL_EPISODE_TITLE_CHOICES,
  ALL_SUB_DUB_CHOICES,
  type EpisodeTitleChoice,
  type PotentialDuplicateEpisodeSettingChanges,
  type SourcePreferenceWithEpisodeAvailability,
  type SubDubChoice,
} from "../../data/models";
import type { CustomMediaSignIn, StreamingProfileChange } from "../../data/secret-vault";
import type { AutoplayCheck } from "../../playback/autoplay-check";
import { stopAnnouncement } from "../../playback/up-next-announcer";
import type { StreamChannelerApp } from "../../stream-channeler-app";
import { ALL_STREAMING_SITES, hasProfileScreen, type StreamingSite } from "../../streamingsites/streaming-site";
import {
  ALWAYS_ON_PLAY_NEXT_EPISODE_MOMENT,
  PLAY_NEXT_EPISODE_MOMENTS_IN_ORDER,
  type PlayNextEpisodeWhen,
  playNextEpisodeWhenChoices,
  playNextEpisodeWhenLabel,
  STREAMING_SITE_TOGGLE_SETTINGS,
  type StreamingSiteToggleSetting,
} from "../../streamingsites/streaming-site-settings";
import type { AppView } from "../common/app-view";
import { showDialog } from "../common/dialogs";
import { clickFocusedElement, moveFocusAmong, type RemoteAction, type RemoteInput } from "../common/remote-input";
import { actionButton, applyZoom, textInput, textLabel } from "../common/ui";

// The first two sentences are shown in red, so they are kept apart from the rest of the warning.
const STREAMING_PROFILE_ENCRYPTION_NOTE =
  "When you are signed in, profile names and PINs are encrypted on your device with a key made from your account " +
  "password. Read how they are protected and decide what you are willing to save here.";
const STREAMING_PROFILE_ENCRYPTION_EXPLANATION_TITLE = "How these are protected";
// This says the same as the website's "How these are protected" box, except for where the userscript stores the
// key. The website's text is in frontend/src/components/Common/SecretsEncryptionExplanation.tsx.
const STREAMING_PROFILE_ENCRYPTION_EXPLANATION =
  "• The userscript encrypts them with AES-256-GCM before it sends them. The Stream Channeler server only stores " +
  "the encrypted text.\n" +
  "• The encryption key is a random 256-bit key that is made on your device. The server stores that key only " +
  "after your device encrypts it with a second key, which your device makes from your account password with " +
  "PBKDF2-HMAC-SHA256 and 600,000 rounds.\n" +
  "• The server stores your account password only as a hash. Someone who gets a copy of the database, or an " +
  "admin who reads it, has to guess your password to read them. A long password that you use nowhere else is " +
  "what protects them. A short or reused password can be guessed.\n" +
  "• Your account password is sent to the server when you sign in with it, so that the server can check it. A " +
  "server that was broken into or changed could keep the password at that moment and use it to read them.\n" +
  "• The userscript stores the key in its own storage until you sign out. Websites cannot read that storage, but " +
  "anything that can read this browser profile or change the userscript can read them.\n" +
  "• Every device that is signed in to your account can download the encrypted copy. A device can only read it " +
  "after you enter your account password on it, or enter it when you approve the device's sign-in.\n" +
  "• Changing your password on the website keeps them. Resetting a forgotten password deletes them, because " +
  "nothing can open them without the old password, and you enter them again.";
// The server cannot check encrypted PINs, so the settings refuse a PIN that is not up to 16 digits, as the server did.
const PROFILE_PIN_PATTERN = /^\d{0,16}$/;
const LOCKED_STREAMING_PROFILE_LABEL = "Locked, select to unlock";
// The website checks a sign-in the same way in frontend/src/components/CustomMedia/CustomMediaSignIns.tsx. Only https
// web addresses are allowed, so the password is never sent unencrypted.
const HTTPS_WEB_ADDRESS_PREFIX_PATTERN = /^https:\/\/[^/@\s]+/i;
const CUSTOM_MEDIA_SIGN_INS_NOTE =
  "The apps sign in with these when they play a custom media file whose web address starts with the web address of " +
  "a sign-in. When more than one matches, the longest web address is used. They are saved in your account's " +
  "encrypted secrets, together with your streaming profiles.";
// The Android app's Permissions section has no browser equivalent. The closest browser setup is letting the
// streaming websites autoplay with sound and keeping the browser full screen, so this note explains those instead.
const BROWSER_AUTOPLAY_NOTE =
  "For the next video to start with sound, the browser has to let each streaming website autoplay. Allowing " +
  "Sound for the website in the browser's site settings usually covers this. A dedicated TV browser can also be " +
  "started with --autoplay-policy=no-user-gesture-required. Use the browser's full screen mode (F11) or --kiosk " +
  "to stay full screen.";

const EPISODE_TITLE_CHOICE_LABELS: Record<EpisodeTitleChoice, string> = {
  TMDB_WITH_SOURCE_DIFFERENCES: "TMDB + Source Differences",
  SOURCE_WITH_TMDB_DIFFERENCES: "Source + TMDB Differences",
  TMDB: "TMDB",
  SOURCE: "Source",
};
const EPISODE_TITLES_NOTE =
  "Choose which titles episodes show. TMDB + Source Differences also shows the streaming site's version of a line " +
  "when it is different, and Source + TMDB Differences does the reverse. Saved on this device only.";

const SUB_DUB_CHOICE_LABELS: Record<SubDubChoice, string> = {
  BOTH: "Allow Dub/Sub: Both",
  SUB: "Allow Dub/Sub: Sub",
  DUB: "Allow Dub/Sub: Dub",
};
const DUPLICATE_EPISODES_NOTE =
  "When Show Potentially Duplicate Episodes is off, an episode is hidden when the episode just before it is on the " +
  "same site, is linked to the same TMDB episode, and has the same name on that site. Subtitled and dubbed versions " +
  "are not counted as duplicates. Allow Dub/Sub picks which version to show when a site lists an episode both " +
  "subtitled and dubbed, and an episode with no other version is always shown. Saved to your account.";

/** A switch's position. MIXED is for a switch covering several websites whose settings differ. */
type SwitchState = boolean | "MIXED";

type SourcePriorityMove = "TO_TOP" | "UP" | "DOWN" | "TO_BOTTOM";

// TODO: Validate
export class SettingsView implements AppView {
  readonly rootElement: HTMLElement;
  private readonly app: StreamChannelerApp;
  private readonly afterVideoEndsButton: HTMLButtonElement;
  private readonly upNextInformationButton: HTMLButtonElement;
  private readonly nextEpisodeCountdownInput: HTMLInputElement;
  private readonly markStartedVideosWatchedButton: HTMLButtonElement;
  private readonly markFinishedVideosCompletedButton: HTMLButtonElement;
  private readonly condensedGuideButton: HTMLButtonElement;
  private readonly minimumVideoMinutesInput: HTMLInputElement;
  private readonly guideSourceLogosButton: HTMLButtonElement;
  private readonly guideVideosSizedByTextButton: HTMLButtonElement;
  private readonly episodeTitleChoiceButtons: [EpisodeTitleChoice, HTMLButtonElement][];
  private readonly potentialDuplicateEpisodesButton: HTMLButtonElement;
  private readonly subDubChoiceButtons: [SubDubChoice, HTMLButtonElement][];
  private readonly guideDetailsHeightInput: HTMLInputElement;
  private readonly zoomInput: HTMLInputElement;
  private readonly accountButton: HTMLButtonElement;
  private readonly unlockSecretsButton: HTMLButtonElement;
  private readonly showDebugInformationButton: HTMLButtonElement;
  private readonly playerPageOverlayButton: HTMLButtonElement;
  private readonly settingsTabButtons: HTMLButtonElement[] = [];
  private readonly settingsTabPanels: HTMLDivElement[] = [];
  private shownSettingsTabIndex = 0;
  // The per-website rows are made in loops, so each row keeps the function that writes its label.
  private readonly websiteSettingRowLabelWriters: (() => void)[] = [];
  // A change on the All websites tab can overwrite many websites at once, so it stays unsaved until its Save
  // button is chosen. These hold the unsaved changes. A null value or a missing key means there is none.
  private readonly allWebsitesUnsavedPlayNextEpisodeMomentChecks = new Map<PlayNextEpisodeWhen, boolean>();
  private readonly allWebsitesUnsavedToggleSettingValues = new Map<StreamingSiteToggleSetting, boolean>();
  private allWebsitesUnsavedStreamingProfileName: string | null = null;
  private allWebsitesUnsavedStreamingProfilePin: string | null = null;
  private readonly sortedStreamingSites = [...ALL_STREAMING_SITES].sort((firstSite, secondSite) =>
    firstSite.pluginKey.localeCompare(secondSite.pluginKey),
  );
  // TODO: Validate
  private readonly renderSettingsOnStoredValuesChange = () => this.renderSettings();
  private readonly streamingSitesWithProfileScreens = ALL_STREAMING_SITES.filter((streamingSite) =>
    hasProfileScreen(streamingSite),
  ).sort((firstSite, secondSite) => firstSite.pluginKey.localeCompare(secondSite.pluginKey));
  private readonly streamingSitesWithProfilePins = this.streamingSitesWithProfileScreens.filter(
    (profileStreamingSite) => profileStreamingSite.pinEntry !== undefined,
  );
  private sourcePriorityTabIndex = -1;
  // TODO: Validate
  /** The settings tabs and rows are built before the favicons are fetched, so each site's images wait here empty. */
  private readonly pluginKeyToSiteFaviconImages = new Map<string, HTMLImageElement[]>();
  // TODO: Validate
  private hasLoadedSiteFavicons = false;
  private readonly sourcePriorityStatusLabel = textLabel("", "settings-note");
  private readonly sourcePriorityEditor = document.createElement("div");
  private readonly duplicateEpisodesSection = document.createElement("div");
  private readonly sourcePriorityRowList = document.createElement("div");
  private readonly saveSourcePriorityButton = actionButton("Save", () => this.saveSourcePriorityOnThisClient());
  private readonly saveSourcePriorityAsDefaultButton = actionButton("Save as default", () =>
    this.saveSourcePriorityAsDefault(),
  );
  private readonly loadSavedDefaultSourcePriorityButton = actionButton("Load saved default", () =>
    this.loadSavedDefaultSourcePriority(),
  );
  // The source priority that this client uses, as last loaded or saved. It is null until it is loaded.
  private appliedSourcePreferences: SourcePreferenceWithEpisodeAvailability[] | null = null;
  // The source priority with the unsaved changes. It is null until it is loaded.
  private editedSourcePreferences: SourcePreferenceWithEpisodeAvailability[] | null = null;
  private isSourcePriorityRequestRunning = false;
  private sourcePriorityFailureMessage: string | null = null;

  // TODO: Validate
  constructor(app: StreamChannelerApp) {
    this.app = app;
    this.afterVideoEndsButton = settingButton(() => this.toggleAfterVideoEnds());
    this.upNextInformationButton = settingButton(() => this.toggleUpNextInformation());
    this.nextEpisodeCountdownInput = numberSettingInput(0, 60, 0, (enteredCountdownSeconds) => {
      this.app.preferences.nextEpisodeCountdownSeconds = enteredCountdownSeconds;
      this.renderSettings();
    });
    this.markStartedVideosWatchedButton = settingButton(() => this.toggleMarkStartedVideosWatched());
    this.markFinishedVideosCompletedButton = settingButton(() => this.toggleMarkFinishedVideosCompleted());
    this.condensedGuideButton = settingButton(() => this.toggleCondensedGuide());
    this.minimumVideoMinutesInput = numberSettingInput(
      0,
      120,
      DEFAULT_MINIMUM_VIDEO_MINUTES,
      (enteredMinimumVideoMinutes) => {
        this.app.preferences.minimumVideoMinutes = enteredMinimumVideoMinutes;
        this.renderSettings();
      },
    );
    this.guideSourceLogosButton = settingButton(() => this.toggleGuideSourceLogos());
    this.guideVideosSizedByTextButton = settingButton(() => this.toggleGuideVideosSizedByText());
    this.episodeTitleChoiceButtons = ALL_EPISODE_TITLE_CHOICES.map((episodeTitleChoice) => [
      episodeTitleChoice,
      settingButton(() => this.chooseEpisodeTitleChoice(episodeTitleChoice)),
    ]);
    this.potentialDuplicateEpisodesButton = settingButton(() => this.togglePotentialDuplicateEpisodes());
    this.subDubChoiceButtons = ALL_SUB_DUB_CHOICES.map((subDubChoice) => [
      subDubChoice,
      settingButton(() => this.chooseSubDubChoice(subDubChoice)),
    ]);
    this.guideDetailsHeightInput = numberSettingInput(
      5,
      60,
      DEFAULT_GUIDE_DETAILS_HEIGHT_PERCENT,
      (enteredGuideDetailsHeightPercent) => {
        this.app.preferences.guideDetailsHeightPercent = enteredGuideDetailsHeightPercent;
        this.renderSettings();
      },
    );
    // The same range as the browser's own zoom.
    this.zoomInput = numberSettingInput(25, 500, DEFAULT_ZOOM_PERCENT, (enteredZoomPercent) => {
      this.app.preferences.zoomPercent = enteredZoomPercent;
      applyZoom(enteredZoomPercent);
      this.renderSettings();
    });
    this.accountButton = settingButton(() => this.app.signOutAndShowLogin());
    this.unlockSecretsButton = settingButton(() => this.showUnlockSecretsDialog());
    this.showDebugInformationButton = settingButton(() => this.showDebugInformation());
    this.showDebugInformationButton.textContent = "Show debug information";
    this.playerPageOverlayButton = settingButton(() => this.togglePlayerPageOverlay());

    this.rootElement = document.createElement("div");
    this.rootElement.className = "settings-screen";
    const settingsColumn = document.createElement("div");
    settingsColumn.className = "settings-column";
    // Keyboards, remotes and gamepads close settings with Back. The Close button is for a mouse or a touch screen.
    const settingsHeader = document.createElement("div");
    settingsHeader.className = "settings-header";
    settingsHeader.append(
      textLabel("Settings", "settings-title"),
      actionButton("Close", () => this.app.closeTopView()),
    );
    this.duplicateEpisodesSection.className = "duplicate-episodes-section";
    this.duplicateEpisodesSection.append(
      sectionHeading("Duplicate Episodes"),
      this.potentialDuplicateEpisodesButton,
      ...this.subDubChoiceButtons.map(([, subDubChoiceButton]) => subDubChoiceButton),
      textLabel(DUPLICATE_EPISODES_NOTE, "settings-note"),
    );
    const generalSettingsPanel = settingsTabPanel();
    generalSettingsPanel.append(
      sectionHeading("Playback"),
      this.afterVideoEndsButton,
      this.upNextInformationButton,
      numberSettingRow(
        "Countdown before the next episode, in seconds (0 turns it off, and Back cancels it)",
        this.nextEpisodeCountdownInput,
      ),
      this.markStartedVideosWatchedButton,
      this.markFinishedVideosCompletedButton,
      sectionHeading("Guide"),
      this.condensedGuideButton,
      this.guideSourceLogosButton,
      this.guideVideosSizedByTextButton,
      numberSettingRow(
        `Stretch videos shorter than this many minutes so their titles fit in the guide (0 turns it off, default ${DEFAULT_MINIMUM_VIDEO_MINUTES})`,
        this.minimumVideoMinutesInput,
      ),
      numberSettingRow(
        `Height of the details above the guide, in percent of the window (default ${DEFAULT_GUIDE_DETAILS_HEIGHT_PERCENT})`,
        this.guideDetailsHeightInput,
      ),
      numberSettingRow(`Zoom, in percent (default ${DEFAULT_ZOOM_PERCENT})`, this.zoomInput),
      sectionHeading("Episode Titles"),
      ...this.episodeTitleChoiceButtons.map(([, episodeTitleChoiceButton]) => episodeTitleChoiceButton),
      textLabel(EPISODE_TITLES_NOTE, "settings-note"),
      this.duplicateEpisodesSection,
      sectionHeading("Browser"),
      textLabel(BROWSER_AUTOPLAY_NOTE, "settings-note"),
      textLabel(upNextSpeechNote(), "settings-note"),
      sectionHeading("Account"),
      this.accountButton,
      this.unlockSecretsButton,
      sectionHeading("Debugging"),
      this.showDebugInformationButton,
      this.playerPageOverlayButton,
      textLabel(`Version ${GM_info.script.version}`, "settings-version"),
    );
    this.addSettingsTab("General", null, generalSettingsPanel);
    this.addSettingsTab("All websites", null, this.allWebsitesSettingsPanel());
    this.addSettingsTab("Autoplay", null, this.autoplaySettingsPanel());
    this.sourcePriorityTabIndex = this.settingsTabButtons.length;
    this.addSettingsTab("Source priority", null, this.sourcePrioritySettingsPanel());
    this.addSettingsTab("Custom media", null, this.customMediaSettingsPanel());
    for (const streamingSite of this.sortedStreamingSites) {
      this.addSettingsTab(
        streamingSite.pluginKey,
        this.siteFaviconImage(streamingSite, "settings-tab-favicon"),
        this.websiteSettingsPanel(streamingSite),
      );
    }
    const settingsTabList = document.createElement("div");
    settingsTabList.className = "settings-tab-list";
    settingsTabList.append(...this.settingsTabButtons);
    const settingsTabsAndPanels = document.createElement("div");
    settingsTabsAndPanels.className = "settings-tabs-and-panels";
    settingsTabsAndPanels.append(settingsTabList, ...this.settingsTabPanels);
    settingsColumn.append(settingsHeader, settingsTabsAndPanels);
    this.rootElement.append(settingsColumn);
    this.showSettingsTab(0);
  }

  // TODO: Validate
  private addSettingsTab(tabName: string, tabFaviconImage: HTMLImageElement | null, tabPanel: HTMLDivElement): void {
    const settingsTabIndex = this.settingsTabButtons.length;
    const settingsTabButton = actionButton(tabName, () => this.showSettingsTab(settingsTabIndex), "settings-tab");
    if (tabFaviconImage !== null) settingsTabButton.prepend(tabFaviconImage);
    this.settingsTabButtons.push(settingsTabButton);
    this.settingsTabPanels.push(tabPanel);
  }

  // TODO: Validate
  private showSettingsTab(settingsTabIndex: number): void {
    this.shownSettingsTabIndex = settingsTabIndex;
    for (const [tabIndex, settingsTabButton] of this.settingsTabButtons.entries()) {
      settingsTabButton.classList.toggle("is-activated", tabIndex === settingsTabIndex);
    }
    for (const [tabIndex, settingsTabPanel] of this.settingsTabPanels.entries()) {
      settingsTabPanel.hidden = tabIndex !== settingsTabIndex;
    }
    if (settingsTabIndex === this.sourcePriorityTabIndex && this.editedSourcePreferences === null) {
      this.loadSourcePriority();
    }
  }

  // TODO: Validate
  /** Shows the tab moveDirection steps away, and focuses its first setting so a remote can keep going. */
  private moveSettingsTab(moveDirection: -1 | 1): void {
    const tabCount = this.settingsTabButtons.length;
    this.showSettingsTab((this.shownSettingsTabIndex + moveDirection + tabCount) % tabCount);
    this.settingsTabPanels[this.shownSettingsTabIndex]?.querySelector<HTMLButtonElement>("button")?.focus();
  }

  // TODO: Validate
  /**
   * Lists whether each streaming site may start with sound on its own. The browser does not let a page change that,
   * so each row opens its site, where the viewer can allow sound in the browser's site settings.
   */
  private autoplaySettingsPanel(): HTMLDivElement {
    const autoplayPanel = settingsTabPanel();
    autoplayPanel.append(
      textLabel(
        "Each website is checked whenever it opens. To let a blocked website start with sound, select it to open it, " +
          "then allow Sound in the browser's site settings for it, usually from the icon next to its address.",
        "settings-note",
      ),
    );
    for (const streamingSite of this.sortedStreamingSites) {
      this.addWebsiteSettingRow(
        autoplayPanel,
        () => window.open(`https://${streamingSite.domains[0]}/`, "_blank", "noopener"),
        (autoplaySettingButton) =>
          writeValueSettingRow(
            autoplaySettingButton,
            streamingSite.pluginKey,
            autoplayCheckLabel(this.app.preferences.autoplayCheck(streamingSite.pluginKey)),
          ),
      );
    }
    return autoplayPanel;
  }

  // TODO: Validate
  private allWebsitesSettingsPanel(): HTMLDivElement {
    const allWebsitesPanel = settingsTabPanel();
    allWebsitesPanel.append(
      textLabel(
        "A change here is not saved until you choose the Save button next to it. Saving applies it to every " +
          "website that has the feature. Each website's own tab can change it again.",
        "settings-note",
      ),
    );
    allWebsitesPanel.append(sectionHeading("Play the next episode when"));
    for (const playNextEpisodeMoment of PLAY_NEXT_EPISODE_MOMENTS_IN_ORDER) {
      // A moment that is a site's always-on moment cannot be unchecked there, so those sites are left out.
      const checkableStreamingSites = this.sortedStreamingSites.filter(
        (streamingSite) =>
          playNextEpisodeWhenChoices(streamingSite).includes(playNextEpisodeMoment) &&
          playNextEpisodeMoment !== ALWAYS_ON_PLAY_NEXT_EPISODE_MOMENT,
      );
      if (checkableStreamingSites.length === 0) continue;
      // TODO: Validate
      const isMomentCheckedForEverySite = () =>
        checkableStreamingSites.every((streamingSite) =>
          this.isPlayNextEpisodeMomentChecked(streamingSite, playNextEpisodeMoment),
        );
      this.addAllWebsitesSettingRow(allWebsitesPanel, {
        streamingSites: checkableStreamingSites,
        onChosen: () => {
          const unsavedMomentCheck = this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.get(playNextEpisodeMoment);
          this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.set(
            playNextEpisodeMoment,
            unsavedMomentCheck === undefined ? !isMomentCheckedForEverySite() : !unsavedMomentCheck,
          );
        },
        hasUnsavedChange: () => {
          const unsavedMomentCheck = this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.get(playNextEpisodeMoment);
          return (
            unsavedMomentCheck !== undefined &&
            this.momentSwitchState(checkableStreamingSites, playNextEpisodeMoment) !== unsavedMomentCheck
          );
        },
        onSaved: () => {
          const unsavedMomentCheck = this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.get(playNextEpisodeMoment);
          if (unsavedMomentCheck === undefined) return;
          this.setPlayNextEpisodeMomentChecked(checkableStreamingSites, playNextEpisodeMoment, unsavedMomentCheck);
          this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.delete(playNextEpisodeMoment);
        },
        writeSettingRow: (allWebsitesSettingButton) => {
          const unsavedMomentCheck = this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.get(playNextEpisodeMoment);
          return writeSwitchSettingRow(
            allWebsitesSettingButton,
            playNextEpisodeWhenLabel(playNextEpisodeMoment),
            unsavedMomentCheck ?? this.momentSwitchState(checkableStreamingSites, playNextEpisodeMoment),
          );
        },
      });
    }
    allWebsitesPanel.append(
      textLabel(
        "Each website's last moment, usually the episode ending, is always on, so every video ends.",
        "settings-note",
      ),
    );
    for (const toggleSetting of STREAMING_SITE_TOGGLE_SETTINGS) {
      const toggleStreamingSites = this.sortedStreamingSites.filter((streamingSite) =>
        toggleSetting.isSupportedBy(streamingSite),
      );
      if (toggleStreamingSites.length === 0) continue;
      // TODO: Validate
      const isToggleSettingOnForEverySite = () =>
        toggleStreamingSites.every((streamingSite) =>
          toggleSetting.isOnIn(this.app.preferences.streamingSiteSettings(streamingSite.pluginKey)),
        );
      this.addAllWebsitesSettingRow(allWebsitesPanel, {
        streamingSites: toggleStreamingSites,
        // The first choice matches the website tabs. It turns the setting off when every site has it on, and on otherwise.
        onChosen: () => {
          const unsavedToggleSettingValue = this.allWebsitesUnsavedToggleSettingValues.get(toggleSetting);
          this.allWebsitesUnsavedToggleSettingValues.set(
            toggleSetting,
            unsavedToggleSettingValue === undefined ? !isToggleSettingOnForEverySite() : !unsavedToggleSettingValue,
          );
        },
        hasUnsavedChange: () => {
          const unsavedToggleSettingValue = this.allWebsitesUnsavedToggleSettingValues.get(toggleSetting);
          return (
            unsavedToggleSettingValue !== undefined &&
            this.toggleSettingSwitchState(toggleStreamingSites, toggleSetting) !== unsavedToggleSettingValue
          );
        },
        onSaved: () => {
          const unsavedToggleSettingValue = this.allWebsitesUnsavedToggleSettingValues.get(toggleSetting);
          if (unsavedToggleSettingValue === undefined) return;
          this.setToggleSetting(toggleStreamingSites, toggleSetting, unsavedToggleSettingValue);
          this.allWebsitesUnsavedToggleSettingValues.delete(toggleSetting);
        },
        writeSettingRow: (allWebsitesSettingButton) =>
          writeSwitchSettingRow(
            allWebsitesSettingButton,
            toggleSetting.label,
            this.allWebsitesUnsavedToggleSettingValues.get(toggleSetting) ??
              this.toggleSettingSwitchState(toggleStreamingSites, toggleSetting),
          ),
      });
    }
    if (this.streamingSitesWithProfileScreens.length > 0) {
      allWebsitesPanel.append(
        sectionHeading("Streaming profile"),
        streamingProfileWarning(),
        streamingProfileEncryptionExplanationButton(this.app.remoteInput),
      );
      this.addAllWebsitesSettingRow(allWebsitesPanel, {
        onChosen: () =>
          this.areStreamingProfilesLocked()
            ? this.showUnlockSecretsDialog()
            : this.editAllWebsitesStreamingProfileName(),
        hasUnsavedChange: () => this.allWebsitesUnsavedStreamingProfileName !== null,
        onSaved: () => {
          const unsavedProfileName = this.allWebsitesUnsavedStreamingProfileName;
          if (unsavedProfileName === null) return;
          this.saveStreamingProfiles(
            this.streamingSitesWithProfileScreens.map((profileStreamingSite) => ({
              profileStreamingSite,
              profileName: unsavedProfileName,
              profilePin: this.app.preferences.streamingProfilePin(profileStreamingSite.pluginKey),
            })),
          );
          this.allWebsitesUnsavedStreamingProfileName = null;
        },
        writeSettingRow: (allWebsitesSettingButton) =>
          writeValueSettingRow(
            allWebsitesSettingButton,
            "Profile name on every website",
            this.areStreamingProfilesLocked()
              ? LOCKED_STREAMING_PROFILE_LABEL
              : this.allWebsitesStreamingProfileNameLabel(),
          ),
      });
    }
    if (this.streamingSitesWithProfilePins.length > 0) {
      this.addAllWebsitesSettingRow(allWebsitesPanel, {
        streamingSites: this.streamingSitesWithProfilePins,
        onChosen: () =>
          this.areStreamingProfilesLocked()
            ? this.showUnlockSecretsDialog()
            : this.editAllWebsitesStreamingProfilePin(),
        hasUnsavedChange: () => this.allWebsitesUnsavedStreamingProfilePin !== null,
        onSaved: () => {
          const unsavedProfilePin = this.allWebsitesUnsavedStreamingProfilePin;
          if (unsavedProfilePin === null) return;
          this.saveStreamingProfiles(
            this.streamingSitesWithProfilePins.map((pinStreamingSite) => ({
              profileStreamingSite: pinStreamingSite,
              profileName: this.app.preferences.streamingProfileName(pinStreamingSite.pluginKey),
              profilePin: unsavedProfilePin,
            })),
          );
          this.allWebsitesUnsavedStreamingProfilePin = null;
        },
        writeSettingRow: (allWebsitesSettingButton) =>
          writeValueSettingRow(
            allWebsitesSettingButton,
            "Profile PIN on every website",
            this.areStreamingProfilesLocked()
              ? LOCKED_STREAMING_PROFILE_LABEL
              : this.allWebsitesStreamingProfilePinLabel(),
          ),
      });
    }
    return allWebsitesPanel;
  }

  // TODO: Validate
  /** Returns the panel where the user adds, changes, and deletes the custom media sign-ins. */
  private customMediaSettingsPanel(): HTMLDivElement {
    const customMediaPanel = settingsTabPanel();
    customMediaPanel.append(
      sectionHeading("Sign-ins"),
      textLabel(CUSTOM_MEDIA_SIGN_INS_NOTE, "settings-note"),
      streamingProfileEncryptionExplanationButton(this.app.remoteInput),
    );
    this.addWebsiteSettingRow(
      customMediaPanel,
      () => {
        if (!this.app.preferences.isSignedIn) return;
        if (this.areStreamingProfilesLocked()) this.showUnlockSecretsDialog();
        else this.showCustomMediaSignIns();
      },
      (customMediaSignInsButton) =>
        writeValueSettingRow(customMediaSignInsButton, "Custom media sign-ins", this.customMediaSignInsLabel()),
    );
    return customMediaPanel;
  }

  // TODO: Validate
  private customMediaSignInsLabel(): string {
    if (!this.app.preferences.isSignedIn) return "Sign in to save them";
    if (this.areStreamingProfilesLocked()) return LOCKED_STREAMING_PROFILE_LABEL;
    const savedSignInCount = this.app.preferences.customMediaSignIns().length;
    return `${savedSignInCount} saved`;
  }

  // TODO: Validate
  /** Shows the saved custom media sign-ins, with a choice to add one. */
  private showCustomMediaSignIns(): void {
    const savedCustomMediaSignIns = this.app.preferences.customMediaSignIns();
    showDialog(this.app.remoteInput, {
      title: "Custom media sign-ins",
      menuItems: [
        { label: "Add a sign-in", onChosen: () => this.showCustomMediaSignInEditor(null) },
        ...savedCustomMediaSignIns.map((savedSignIn) => ({
          label: `${savedSignIn.web_address_prefix}  (${savedSignIn.username})`,
          onChosen: () => this.showCustomMediaSignInEditor(savedSignIn),
        })),
      ],
      buttons: [{ label: "Close" }],
    });
  }

  // TODO: Validate
  /** Shows the fields of one custom media sign-in. savedSignInToEdit is null when the user is adding a sign-in. */
  private showCustomMediaSignInEditor(savedSignInToEdit: CustomMediaSignIn | null): void {
    const webAddressPrefixInput = textInput("Web address, such as https://files.example.com/", "url");
    webAddressPrefixInput.value = savedSignInToEdit?.web_address_prefix ?? "";
    const usernameInput = textInput("User name");
    usernameInput.value = savedSignInToEdit?.username ?? "";
    const passwordInput = textInput("Password", "password");
    passwordInput.value = savedSignInToEdit?.password ?? "";
    const otherSavedSignIns = this.app.preferences
      .customMediaSignIns()
      .filter((savedSignIn) => savedSignIn !== savedSignInToEdit);
    showDialog(this.app.remoteInput, {
      title: savedSignInToEdit === null ? "Add a custom media sign-in" : "Custom media sign-in",
      message: CUSTOM_MEDIA_SIGN_INS_NOTE,
      contentElements: [webAddressPrefixInput, usernameInput, passwordInput],
      buttons: [
        {
          label: "Save",
          onChosen: () => {
            const enteredSignIn: CustomMediaSignIn = {
              web_address_prefix: webAddressPrefixInput.value.trim(),
              username: usernameInput.value,
              password: passwordInput.value,
            };
            const enteredSignInProblem = customMediaSignInProblem(enteredSignIn, otherSavedSignIns);
            if (enteredSignInProblem !== null) {
              showDialog(this.app.remoteInput, {
                title: "This sign-in can't be saved",
                message: enteredSignInProblem,
                buttons: [{ label: "OK" }],
              });
              return;
            }
            this.saveCustomMediaSignIns([...otherSavedSignIns, enteredSignIn]);
          },
        },
        ...(savedSignInToEdit === null
          ? []
          : [{ label: "Delete", onChosen: () => this.saveCustomMediaSignIns(otherSavedSignIns) }]),
        { label: "Cancel" },
      ],
    });
    webAddressPrefixInput.focus();
  }

  // TODO: Validate
  private saveCustomMediaSignIns(customMediaSignInsToSave: CustomMediaSignIn[]): void {
    this.app.accountSettings.replaceCustomMediaSignIns(
      customMediaSignInsToSave,
      () => {
        if (this.rootElement.isConnected) this.renderSettings();
      },
      (failureMessage) => {
        if (!this.rootElement.isConnected) return;
        this.renderSettings();
        showDialog(this.app.remoteInput, {
          title: "Couldn't save the sign-ins",
          message: failureMessage,
          buttons: [{ label: "OK" }],
        });
      },
    );
  }

  // TODO: Validate
  private websiteSettingsPanel(streamingSite: StreamingSite): HTMLDivElement {
    const websitePanel = settingsTabPanel();
    websitePanel.append(sectionHeading(streamingSite.pluginKey));
    websitePanel.append(sectionHeading("Play the next episode when"));
    for (const playNextEpisodeMoment of playNextEpisodeWhenChoices(streamingSite)) {
      if (playNextEpisodeMoment === ALWAYS_ON_PLAY_NEXT_EPISODE_MOMENT) {
        // The always-on moment cannot be unchecked, so that every video ends.
        const alwaysOnMomentButton = settingButton(() => undefined);
        writeSwitchSettingRow(
          alwaysOnMomentButton,
          `${playNextEpisodeWhenLabel(playNextEpisodeMoment)} (always on)`,
          true,
        );
        alwaysOnMomentButton.disabled = true;
        websitePanel.append(alwaysOnMomentButton);
        continue;
      }
      this.addWebsiteSettingRow(
        websitePanel,
        () =>
          this.setPlayNextEpisodeMomentChecked(
            [streamingSite],
            playNextEpisodeMoment,
            !this.isPlayNextEpisodeMomentChecked(streamingSite, playNextEpisodeMoment),
          ),
        (momentSettingButton) =>
          writeSwitchSettingRow(
            momentSettingButton,
            playNextEpisodeWhenLabel(playNextEpisodeMoment),
            this.momentSwitchState([streamingSite], playNextEpisodeMoment),
          ),
      );
    }
    if (streamingSiteSupportsAnyToggle(streamingSite)) websitePanel.append(sectionHeading("While watching"));
    for (const toggleSetting of STREAMING_SITE_TOGGLE_SETTINGS) {
      if (!toggleSetting.isSupportedBy(streamingSite)) continue;
      this.addWebsiteSettingRow(
        websitePanel,
        () => this.toggleWebsiteSetting([streamingSite], toggleSetting),
        (toggleSettingButton) =>
          writeSwitchSettingRow(
            toggleSettingButton,
            toggleSetting.label,
            this.toggleSettingSwitchState([streamingSite], toggleSetting),
          ),
      );
    }
    if (hasProfileScreen(streamingSite)) {
      websitePanel.append(
        sectionHeading("Streaming profile"),
        streamingProfileWarning(),
        streamingProfileEncryptionExplanationButton(this.app.remoteInput),
      );
      this.addWebsiteSettingRow(
        websitePanel,
        () =>
          this.areStreamingProfilesLocked()
            ? this.showUnlockSecretsDialog()
            : this.editStreamingProfileName(streamingSite),
        (profileNameButton) =>
          writeValueSettingRow(
            profileNameButton,
            `${streamingSite.pluginKey} profile name`,
            this.areStreamingProfilesLocked()
              ? LOCKED_STREAMING_PROFILE_LABEL
              : this.app.preferences.streamingProfileName(streamingSite.pluginKey) || "None, you pick it",
          ),
      );
      if (streamingSite.pinEntry !== undefined) {
        this.addWebsiteSettingRow(
          websitePanel,
          () =>
            this.areStreamingProfilesLocked()
              ? this.showUnlockSecretsDialog()
              : this.editStreamingProfilePin(streamingSite),
          (profilePinButton) =>
            writeValueSettingRow(
              profilePinButton,
              `${streamingSite.pluginKey} profile PIN`,
              this.areStreamingProfilesLocked()
                ? LOCKED_STREAMING_PROFILE_LABEL
                : hiddenProfilePinLabel(this.app.preferences.streamingProfilePin(streamingSite.pluginKey)),
            ),
        );
      }
    }
    return websitePanel;
  }

  // TODO: Validate
  /**
   * Lists every source with an enable switch and buttons that move it in the priority order. Changes stay unsaved
   * until Save or Save as default is chosen.
   */
  private sourcePrioritySettingsPanel(): HTMLDivElement {
    const sourcePriorityPanel = settingsTabPanel();
    const sourcePriorityButtonRow = document.createElement("div");
    sourcePriorityButtonRow.className = "source-priority-button-row";
    sourcePriorityButtonRow.append(
      this.saveSourcePriorityButton,
      this.saveSourcePriorityAsDefaultButton,
      this.loadSavedDefaultSourcePriorityButton,
    );
    this.sourcePriorityEditor.className = "source-priority-editor";
    this.sourcePriorityRowList.className = "source-priority-row-list";
    this.sourcePriorityEditor.append(
      textLabel(
        "When the same episode is available from more than one source, the source highest in this list is shown " +
          "and the duplicates are hidden. A disabled source's episodes are hidden from all of your channels. Only " +
          "sources with at least one episode are listed. This applies on top of each channel's own source filtering.",
        "settings-note",
      ),
      textLabel(
        "Save keeps this order on this browser only, and this browser always uses it. Save as default stores it on " +
          "your account as well, so any device can load it with Load saved default.",
        "settings-note",
      ),
      sourcePriorityButtonRow,
      this.sourcePriorityRowList,
    );
    sourcePriorityPanel.append(this.sourcePriorityStatusLabel, this.sourcePriorityEditor);
    return sourcePriorityPanel;
  }

  // TODO: Validate
  private loadSourcePriority(): void {
    if (!this.app.preferences.isSignedIn || this.isSourcePriorityRequestRunning) return;
    this.isSourcePriorityRequestRunning = true;
    this.sourcePriorityFailureMessage = null;
    this.renderSourcePriority();
    this.app.accountSettings.loadSourcePreferences(
      false,
      (loadedSourcePreferences) => {
        this.appliedSourcePreferences = loadedSourcePreferences;
        this.editedSourcePreferences = loadedSourcePreferences;
        this.finishSourcePriorityRequest(null);
      },
      (failureMessage) => this.finishSourcePriorityRequest(failureMessage),
    );
  }

  // TODO: Validate
  /** Replaces the unsaved source priority with the account's saved default. Nothing is saved. */
  private loadSavedDefaultSourcePriority(): void {
    if (this.isSourcePriorityRequestRunning) return;
    this.isSourcePriorityRequestRunning = true;
    this.sourcePriorityFailureMessage = null;
    this.renderSourcePriority();
    this.app.accountSettings.loadSourcePreferences(
      true,
      (savedDefaultSourcePreferences) => {
        this.editedSourcePreferences = savedDefaultSourcePreferences;
        this.finishSourcePriorityRequest(null);
      },
      (failureMessage) => this.finishSourcePriorityRequest(failureMessage),
    );
  }

  // TODO: Validate
  private saveSourcePriorityOnThisClient(): void {
    const editedSourcePreferences = this.editedSourcePreferences;
    if (editedSourcePreferences === null) return;
    this.app.preferences.localSourcePreferences = editedSourcePreferences.map(({ sourceKey, enabled }) => ({
      sourceKey,
      enabled,
    }));
    this.appliedSourcePreferences = editedSourcePreferences;
    this.app.guideRepository.refresh();
    this.renderSourcePriority();
  }

  // TODO: Validate
  private saveSourcePriorityAsDefault(): void {
    const editedSourcePreferences = this.editedSourcePreferences;
    if (editedSourcePreferences === null || this.isSourcePriorityRequestRunning) return;
    this.isSourcePriorityRequestRunning = true;
    this.sourcePriorityFailureMessage = null;
    this.renderSourcePriority();
    this.app.accountSettings.saveDefaultSourcePreferences(
      editedSourcePreferences.map(({ sourceKey, enabled }) => ({ sourceKey, enabled })),
      () => {
        this.appliedSourcePreferences = editedSourcePreferences;
        this.app.guideRepository.refresh();
        this.finishSourcePriorityRequest(null);
      },
      (failureMessage) => this.finishSourcePriorityRequest(failureMessage),
    );
  }

  // TODO: Validate
  private finishSourcePriorityRequest(failureMessage: string | null): void {
    this.isSourcePriorityRequestRunning = false;
    this.sourcePriorityFailureMessage = failureMessage;
    if (this.rootElement.isConnected) this.renderSourcePriority();
  }

  // TODO: Validate
  /** Returns the sources the list shows: those with episodes, and Custom Media even when it has none. */
  private listedSourcePreferences(): SourcePreferenceWithEpisodeAvailability[] {
    return (this.editedSourcePreferences ?? []).filter(
      (sourcePreference) => sourcePreference.hasEpisodes || sourcePreference.sourceKey === "Custom Media",
    );
  }

  // TODO: Validate
  private toggleSourceEnabled(sourceKey: string): void {
    if (this.editedSourcePreferences === null) return;
    this.editedSourcePreferences = this.editedSourcePreferences.map((sourcePreference) =>
      sourcePreference.sourceKey === sourceKey
        ? { ...sourcePreference, enabled: !sourcePreference.enabled }
        : sourcePreference,
    );
    this.renderSourcePriority();
  }

  // TODO: Validate
  /** Moves the source named sourceKey in the unsaved priority. Up and down swap it with its listed neighbor. */
  private moveSource(sourceKey: string, sourcePriorityMove: SourcePriorityMove): void {
    const editedSourcePreferences = this.editedSourcePreferences;
    if (editedSourcePreferences === null) return;
    const listedSourcePreferences = this.listedSourcePreferences();
    const listedIndex = listedSourcePreferences.findIndex(
      (sourcePreference) => sourcePreference.sourceKey === sourceKey,
    );
    let targetIndex: number;
    if (sourcePriorityMove === "TO_TOP") {
      targetIndex = 0;
    } else if (sourcePriorityMove === "TO_BOTTOM") {
      targetIndex = editedSourcePreferences.length - 1;
    } else {
      const listedNeighbor = listedSourcePreferences[listedIndex + (sourcePriorityMove === "UP" ? -1 : 1)];
      if (listedNeighbor === undefined) return;
      targetIndex = editedSourcePreferences.indexOf(listedNeighbor);
    }
    const reorderedSourcePreferences = [...editedSourcePreferences];
    const [movedSourcePreference] = reorderedSourcePreferences.splice(
      editedSourcePreferences.findIndex((sourcePreference) => sourcePreference.sourceKey === sourceKey),
      1,
    );
    if (movedSourcePreference === undefined) return;
    reorderedSourcePreferences.splice(targetIndex, 0, movedSourcePreference);
    this.editedSourcePreferences = reorderedSourcePreferences;
    this.renderSourcePriority();
  }

  // TODO: Validate
  private renderSourcePriority(): void {
    this.sourcePriorityEditor.hidden = !this.app.preferences.isSignedIn;
    this.sourcePriorityStatusLabel.textContent = this.sourcePriorityStatusText();
    this.sourcePriorityStatusLabel.classList.toggle("settings-red-warning", this.sourcePriorityFailureMessage !== null);
    const hasLoadedSourcePriority = this.editedSourcePreferences !== null;
    this.saveSourcePriorityButton.disabled = !hasLoadedSourcePriority || this.isSourcePriorityRequestRunning;
    this.saveSourcePriorityAsDefaultButton.disabled = !hasLoadedSourcePriority || this.isSourcePriorityRequestRunning;
    this.loadSavedDefaultSourcePriorityButton.disabled = this.isSourcePriorityRequestRunning;
    // The rows are made again on each change, so the focused button's source and column are found again afterwards.
    const focusedElement = document.activeElement;
    const focusedSourcePriorityRow =
      focusedElement instanceof HTMLButtonElement ? focusedElement.closest<HTMLElement>(".source-priority-row") : null;
    const focusedSourceKey = focusedSourcePriorityRow?.dataset.sourceKey ?? null;
    const focusedColumnIndex =
      focusedSourcePriorityRow === null
        ? -1
        : [...focusedSourcePriorityRow.children].indexOf(focusedElement as Element);
    const listedSourcePreferences = this.listedSourcePreferences();
    const sourcePriorityRows = listedSourcePreferences.map((sourcePreference, listedIndex) =>
      this.sourcePriorityRow(sourcePreference, listedIndex, listedSourcePreferences.length),
    );
    this.sourcePriorityRowList.replaceChildren(...sourcePriorityRows);
    if (focusedSourceKey === null) return;
    const refocusedSourcePriorityRow = sourcePriorityRows.find(
      (sourcePriorityRow) => sourcePriorityRow.dataset.sourceKey === focusedSourceKey,
    );
    const refocusedSourcePriorityButton = refocusedSourcePriorityRow?.children[focusedColumnIndex];
    if (refocusedSourcePriorityButton instanceof HTMLButtonElement) refocusedSourcePriorityButton.focus();
  }

  // TODO: Validate
  private sourcePriorityStatusText(): string {
    if (!this.app.preferences.isSignedIn) return "Sign in to choose the source priority.";
    if (this.sourcePriorityFailureMessage !== null) return this.sourcePriorityFailureMessage;
    if (this.isSourcePriorityRequestRunning) return "Loading the source priority...";
    if (this.editedSourcePreferences === null || this.appliedSourcePreferences === null) return "";
    if (
      sourceOrderAndEnabledJson(this.editedSourcePreferences) !==
      sourceOrderAndEnabledJson(this.appliedSourcePreferences)
    ) {
      return "Not saved. Choose Save or Save as default to use this order.";
    }
    return this.app.preferences.localSourcePreferences === null
      ? "This browser uses the source priority saved as your account's default."
      : "This browser uses the source priority saved on it.";
  }

  // TODO: Validate
  /**
   * Returns one source's row: its enable switch, then buttons that move it to the top, up, down and to the bottom.
   * A move button that cannot move the source stays focusable, so a remote does not lose its place.
   */
  private sourcePriorityRow(
    sourcePreference: SourcePreferenceWithEpisodeAvailability,
    listedIndex: number,
    listedSourceCount: number,
  ): HTMLDivElement {
    const sourceKey = sourcePreference.sourceKey;
    const sourceEnabledButton = settingButton(() => this.toggleSourceEnabled(sourceKey));
    const sourceEnabledLabel = writeSwitchSettingRow(
      sourceEnabledButton,
      `${listedIndex + 1}. ${sourcePriorityLabel(sourceKey)}`,
      sourcePreference.enabled,
    );
    if (sourceKey === "TMDB") sourceEnabledLabel.classList.add("settings-red-warning");
    if (sourcePreference.faviconUrl !== null) {
      const sourceFavicon = document.createElement("img");
      sourceFavicon.className = "source-favicon setting-button-favicon";
      sourceFavicon.alt = "";
      this.app.imageLoader.loadInto(sourceFavicon, sourcePreference.faviconUrl);
      sourceEnabledButton.prepend(sourceFavicon);
    }
    const isFirstListedSource = listedIndex === 0;
    const isLastListedSource = listedIndex === listedSourceCount - 1;
    const sourcePriorityRowElement = document.createElement("div");
    sourcePriorityRowElement.className = "source-priority-row";
    sourcePriorityRowElement.dataset.sourceKey = sourceKey;
    sourcePriorityRowElement.append(
      sourceEnabledButton,
      this.sourceMoveButton("To top", sourceKey, "TO_TOP", isFirstListedSource),
      this.sourceMoveButton("Up", sourceKey, "UP", isFirstListedSource),
      this.sourceMoveButton("Down", sourceKey, "DOWN", isLastListedSource),
      this.sourceMoveButton("To bottom", sourceKey, "TO_BOTTOM", isLastListedSource),
    );
    return sourcePriorityRowElement;
  }

  // TODO: Validate
  private sourceMoveButton(
    buttonLabel: string,
    sourceKey: string,
    sourcePriorityMove: SourcePriorityMove,
    isUnavailable: boolean,
  ): HTMLButtonElement {
    const sourceMoveButtonElement = actionButton(
      buttonLabel,
      () => {
        if (!isUnavailable) this.moveSource(sourceKey, sourcePriorityMove);
      },
      "source-priority-move-button",
    );
    sourceMoveButtonElement.setAttribute("aria-label", `${buttonLabel}: ${sourcePriorityLabel(sourceKey)}`);
    if (isUnavailable) sourceMoveButtonElement.setAttribute("aria-disabled", "true");
    return sourceMoveButtonElement;
  }

  // TODO: Validate
  /**
   * Moves the focus from a button in a source row. Left and right move along the row, and up and down move to the
   * same column of the next row. It returns false when left or right would leave the row, so the tab changes instead.
   */
  private moveSourcePriorityFocus(
    focusedSourcePriorityRow: HTMLElement,
    focusedSourcePriorityButton: HTMLButtonElement,
    remoteAction: "left" | "right" | "up" | "down",
    settingControls: HTMLElement[],
  ): boolean {
    const rowButtons = [...focusedSourcePriorityRow.children].filter(
      (rowChild): rowChild is HTMLButtonElement => rowChild instanceof HTMLButtonElement,
    );
    const focusedColumnIndex = rowButtons.indexOf(focusedSourcePriorityButton);
    if (remoteAction === "left" || remoteAction === "right") {
      const sidewaysButton = rowButtons[focusedColumnIndex + (remoteAction === "left" ? -1 : 1)];
      if (sidewaysButton === undefined) return false;
      sidewaysButton.focus();
      return true;
    }
    const nextSourcePriorityRow =
      remoteAction === "up"
        ? focusedSourcePriorityRow.previousElementSibling
        : focusedSourcePriorityRow.nextElementSibling;
    if (nextSourcePriorityRow !== null) {
      const sameColumnButton = nextSourcePriorityRow.children[focusedColumnIndex];
      if (sameColumnButton instanceof HTMLButtonElement) sameColumnButton.focus();
      return true;
    }
    // The rows are last in the tab, so only up leaves them, to the buttons above the first row.
    if (remoteAction === "up") {
      rowButtons[0]?.focus();
      moveFocusAmong(settingControls, -1);
    }
    return true;
  }

  // TODO: Validate
  private addWebsiteSettingRow(
    settingsPanel: HTMLDivElement,
    onChosen: () => void,
    writeSettingRow: (websiteSettingButton: HTMLButtonElement) => void,
  ): void {
    const websiteSettingButton = settingButton(() => {
      onChosen();
      this.renderSettings();
    });
    settingsPanel.append(websiteSettingButton);
    this.websiteSettingRowLabelWriters.push(() => writeSettingRow(websiteSettingButton));
  }

  // TODO: Validate
  /**
   * Adds a row whose value button only changes an unsaved value, and whose Save button writes that value. The
   * Save button is disabled while there is nothing to save.
   */
  private addAllWebsitesSettingRow(
    settingsPanel: HTMLDivElement,
    allWebsitesSettingRow: {
      /** The sites the row applies to. Their favicons follow the row's text in place of their names. */
      streamingSites?: StreamingSite[];
      onChosen: () => void;
      hasUnsavedChange: () => boolean;
      onSaved: () => void;
      /** Fills the row's value button and returns its label, which gets the unsaved note and the favicons. */
      writeSettingRow: (allWebsitesSettingButton: HTMLButtonElement) => HTMLSpanElement;
    },
  ): void {
    const allWebsitesSettingButton = settingButton(() => {
      allWebsitesSettingRow.onChosen();
      this.renderSettings();
    });
    const allWebsitesSaveButton = actionButton("Save", () => {
      allWebsitesSettingRow.onSaved();
      this.renderSettings();
      // The Save button is disabled once its change is saved, so focus goes back to the value for a remote.
      allWebsitesSettingButton.focus();
    });
    const streamingSiteFavicons = this.streamingSiteFavicons(allWebsitesSettingRow.streamingSites ?? []);
    const allWebsitesSettingRowElement = document.createElement("div");
    allWebsitesSettingRowElement.className = "all-websites-setting-row";
    allWebsitesSettingRowElement.append(allWebsitesSettingButton, allWebsitesSaveButton);
    settingsPanel.append(allWebsitesSettingRowElement);
    this.websiteSettingRowLabelWriters.push(() => {
      const hasUnsavedChange = allWebsitesSettingRow.hasUnsavedChange();
      const allWebsitesSettingLabel = allWebsitesSettingRow.writeSettingRow(allWebsitesSettingButton);
      if (hasUnsavedChange) allWebsitesSettingLabel.append(" (not saved)");
      // Writing the row replaces the label, so the favicons are added back to the new label each time.
      if (streamingSiteFavicons !== null) allWebsitesSettingLabel.append(streamingSiteFavicons);
      allWebsitesSaveButton.disabled = !hasUnsavedChange;
    });
  }

  // TODO: Validate
  /** Returns a row of the favicons of streamingSites, each named by its site for screen readers and on hover. */
  private streamingSiteFavicons(streamingSites: StreamingSite[]): HTMLSpanElement | null {
    if (streamingSites.length === 0) return null;
    const streamingSiteFaviconRow = document.createElement("span");
    streamingSiteFaviconRow.className = "setting-button-favicons";
    for (const streamingSite of streamingSites) {
      const streamingSiteFavicon = this.siteFaviconImage(streamingSite, "setting-button-favicon");
      streamingSiteFavicon.alt = streamingSite.pluginKey;
      streamingSiteFavicon.title = streamingSite.pluginKey;
      streamingSiteFaviconRow.append(streamingSiteFavicon);
    }
    return streamingSiteFaviconRow;
  }

  // TODO: Validate
  /** Returns a hidden, empty favicon image for streamingSite. loadSiteFavicons fills it once the server answers. */
  private siteFaviconImage(streamingSite: StreamingSite, faviconClassName: string): HTMLImageElement {
    const siteFaviconImage = document.createElement("img");
    siteFaviconImage.className = `source-favicon ${faviconClassName}`;
    siteFaviconImage.alt = "";
    siteFaviconImage.hidden = true;
    const siteFaviconImages = this.pluginKeyToSiteFaviconImages.get(streamingSite.pluginKey) ?? [];
    siteFaviconImages.push(siteFaviconImage);
    this.pluginKeyToSiteFaviconImages.set(streamingSite.pluginKey, siteFaviconImages);
    return siteFaviconImage;
  }

  // TODO: Validate
  /** Fetches every plugin's favicon from the server and shows it in that site's tab and rows. */
  private loadSiteFavicons(): void {
    if (this.hasLoadedSiteFavicons) return;
    this.hasLoadedSiteFavicons = true;
    this.app.api.fetchPluginKeyToFaviconUrl().then(
      (pluginKeyToFaviconUrl) => {
        for (const [pluginKey, siteFaviconImages] of this.pluginKeyToSiteFaviconImages) {
          const siteFaviconUrl = pluginKeyToFaviconUrl.get(pluginKey) ?? null;
          for (const siteFaviconImage of siteFaviconImages)
            this.app.imageLoader.loadInto(siteFaviconImage, siteFaviconUrl);
        }
      },
      () => {
        // The favicons stay hidden, and the next time settings open they are fetched again.
        this.hasLoadedSiteFavicons = false;
      },
    );
  }

  // TODO: Validate
  private isPlayNextEpisodeMomentChecked(
    streamingSite: StreamingSite,
    playNextEpisodeMoment: PlayNextEpisodeWhen,
  ): boolean {
    return this.app.preferences
      .streamingSiteSettings(streamingSite.pluginKey)
      .checkedPlayNextEpisodeMoments.includes(playNextEpisodeMoment);
  }

  // TODO: Validate
  /** Returns whether playNextEpisodeMoment is checked across streamingSites, or "MIXED" when they differ. */
  private momentSwitchState(streamingSites: StreamingSite[], playNextEpisodeMoment: PlayNextEpisodeWhen): SwitchState {
    const momentCheckValues = new Set(
      streamingSites.map((streamingSite) => this.isPlayNextEpisodeMomentChecked(streamingSite, playNextEpisodeMoment)),
    );
    if (momentCheckValues.size > 1) return "MIXED";
    return momentCheckValues.has(true);
  }

  // TODO: Validate
  private setPlayNextEpisodeMomentChecked(
    streamingSites: StreamingSite[],
    playNextEpisodeMoment: PlayNextEpisodeWhen,
    isMomentChecked: boolean,
  ): void {
    // Each site keeps its own other checked moments, so every site is written on its own.
    for (const streamingSite of streamingSites) {
      const otherCheckedMoments = this.app.preferences
        .streamingSiteSettings(streamingSite.pluginKey)
        .checkedPlayNextEpisodeMoments.filter((checkedMoment) => checkedMoment !== playNextEpisodeMoment);
      this.app.preferences.writeStreamingSiteSettings([streamingSite.pluginKey], {
        checkedPlayNextEpisodeMoments: isMomentChecked
          ? [...otherCheckedMoments, playNextEpisodeMoment]
          : otherCheckedMoments,
      });
    }
  }

  // TODO: Validate
  private toggleSettingSwitchState(
    streamingSites: StreamingSite[],
    toggleSetting: StreamingSiteToggleSetting,
  ): SwitchState {
    const toggleSettingValues = new Set(
      streamingSites.map((streamingSite) =>
        toggleSetting.isOnIn(this.app.preferences.streamingSiteSettings(streamingSite.pluginKey)),
      ),
    );
    if (toggleSettingValues.size > 1) return "MIXED";
    return toggleSettingValues.has(true);
  }

  // TODO: Validate
  /** Turns toggleSetting off for every site in streamingSites when all of them have it on, and on otherwise. */
  private toggleWebsiteSetting(streamingSites: StreamingSite[], toggleSetting: StreamingSiteToggleSetting): void {
    const isOnForEverySite = streamingSites.every((streamingSite) =>
      toggleSetting.isOnIn(this.app.preferences.streamingSiteSettings(streamingSite.pluginKey)),
    );
    this.setToggleSetting(streamingSites, toggleSetting, !isOnForEverySite);
  }

  // TODO: Validate
  private setToggleSetting(
    streamingSites: StreamingSite[],
    toggleSetting: StreamingSiteToggleSetting,
    isTurnedOn: boolean,
  ): void {
    // A toggle can change a list that holds the site's other choices, so every site is written on its own.
    for (const streamingSite of streamingSites) {
      const currentSiteSettings = this.app.preferences.streamingSiteSettings(streamingSite.pluginKey);
      this.app.preferences.writeStreamingSiteSettings(
        [streamingSite.pluginKey],
        toggleSetting.settingsChange(currentSiteSettings, isTurnedOn),
      );
    }
  }

  // TODO: Validate
  onShown(): void {
    // Settings are shared with the streaming websites' tabs and refreshed from the account, so they can change
    // while this screen is open. The Android app re-reads them whenever its settings screen comes back.
    this.app.preferences.addChangeListener(this.renderSettingsOnStoredValuesChange);
    if (this.app.preferences.isSignedIn) void this.app.accountSettings.refreshSecretVault();
    this.loadSiteFavicons();
    this.renderSettings();
    this.afterVideoEndsButton.focus();
  }

  // TODO: Validate
  onHidden(): void {
    this.app.preferences.removeChangeListener(this.renderSettingsOnStoredValuesChange);
    // Unsaved All websites changes are dropped when settings close, so an old unsaved change does not show up later.
    this.allWebsitesUnsavedPlayNextEpisodeMomentChecks.clear();
    this.allWebsitesUnsavedToggleSettingValues.clear();
    this.allWebsitesUnsavedStreamingProfileName = null;
    this.allWebsitesUnsavedStreamingProfilePin = null;
  }

  // TODO: Validate
  handleRemoteAction(remoteAction: RemoteAction): boolean {
    // The tabs are changed with left and right, so up and down only move among the shown tab's settings and Close.
    const settingControls = [
      ...this.rootElement.querySelectorAll<HTMLElement>("button:not(.settings-tab), input"),
    ].filter((settingControl) => settingControl.closest("[hidden]") === null);
    const focusedElement = document.activeElement;
    const focusedSourcePriorityRow =
      focusedElement instanceof HTMLButtonElement ? focusedElement.closest<HTMLElement>(".source-priority-row") : null;
    if (
      focusedElement instanceof HTMLButtonElement &&
      focusedSourcePriorityRow !== null &&
      (remoteAction === "left" || remoteAction === "right" || remoteAction === "up" || remoteAction === "down") &&
      this.moveSourcePriorityFocus(focusedSourcePriorityRow, focusedElement, remoteAction, settingControls)
    ) {
      return true;
    }
    switch (remoteAction) {
      case "left":
        this.moveSettingsTab(-1);
        return true;
      case "right":
        this.moveSettingsTab(1);
        return true;
      case "up":
        moveFocusAmong(settingControls, -1);
        return true;
      case "down":
        moveFocusAmong(settingControls, 1);
        return true;
      case "select":
        return clickFocusedElement();
      case "back":
      case "settings":
        this.app.closeTopView();
        return true;
      default:
        return false;
    }
  }

  // TODO: Validate
  private renderSettings(): void {
    const preferences = this.app.preferences;
    writeSwitchSettingRow(
      this.afterVideoEndsButton,
      "Play the next video automatically (when off, the guide opens when a video ends)",
      preferences.afterVideoEnds === "PLAY_NEXT_VIDEO",
    );
    writeSwitchSettingRow(this.upNextInformationButton, "Up next information", preferences.showsUpNextInformation);
    writeNumberInputValue(this.nextEpisodeCountdownInput, preferences.nextEpisodeCountdownSeconds);
    writeSwitchSettingRow(
      this.playerPageOverlayButton,
      "Debug details and controls over the video when the mouse moves",
      preferences.showsPlayerPageOverlay,
    );
    writeSwitchSettingRow(
      this.markStartedVideosWatchedButton,
      "Mark started videos as watching",
      preferences.marksStartedVideosWatched,
    );
    writeSwitchSettingRow(
      this.markFinishedVideosCompletedButton,
      "Mark finished videos as completed",
      preferences.marksFinishedVideosCompleted,
    );
    writeSwitchSettingRow(this.guideSourceLogosButton, "Website logos on videos", preferences.showsGuideSourceLogos);
    writeSwitchSettingRow(
      this.guideVideosSizedByTextButton,
      "Size videos in the guide to fit their text instead of their length",
      preferences.sizesGuideVideosByText,
    );
    for (const [episodeTitleChoice, episodeTitleChoiceButton] of this.episodeTitleChoiceButtons) {
      writeChoiceSettingRow(
        episodeTitleChoiceButton,
        EPISODE_TITLE_CHOICE_LABELS[episodeTitleChoice],
        preferences.episodeTitleChoice === episodeTitleChoice,
      );
    }
    this.duplicateEpisodesSection.hidden = !preferences.isSignedIn;
    writeSwitchSettingRow(
      this.potentialDuplicateEpisodesButton,
      "Show Potentially Duplicate Episodes",
      preferences.showsPotentialDuplicateEpisodes,
    );
    for (const [subDubChoice, subDubChoiceButton] of this.subDubChoiceButtons) {
      writeChoiceSettingRow(
        subDubChoiceButton,
        SUB_DUB_CHOICE_LABELS[subDubChoice],
        preferences.subDubChoice === subDubChoice,
      );
    }
    writeNumberInputValue(this.minimumVideoMinutesInput, preferences.minimumVideoMinutes);
    writeNumberInputValue(this.guideDetailsHeightInput, preferences.guideDetailsHeightPercent);
    writeNumberInputValue(this.zoomInput, preferences.zoomPercent);
    writeSwitchSettingRow(
      this.condensedGuideButton,
      "Condensed guide (titles only, more channels)",
      preferences.showsCondensedGuide,
    );
    for (const writeWebsiteSettingRowLabel of this.websiteSettingRowLabelWriters) writeWebsiteSettingRowLabel();
    this.accountButton.textContent = preferences.isSignedIn
      ? `Signed in as ${preferences.signedInDisplayName ?? "your account"}. Select to sign out.`
      : "Not signed in. Select to sign in.";
    this.unlockSecretsButton.hidden = !this.areStreamingProfilesLocked();
    this.unlockSecretsButton.textContent =
      preferences.secretsLockState === "NOT_SET_UP"
        ? "Encrypted streaming profiles are not set up. Select to set them up with your password."
        : "Encrypted streaming profiles are locked. Select to unlock them with your password.";
    this.renderSourcePriority();
  }

  // TODO: Validate
  private toggleAfterVideoEnds(): void {
    const preferences = this.app.preferences;
    preferences.afterVideoEnds =
      preferences.afterVideoEnds === "PLAY_NEXT_VIDEO" ? "RETURN_TO_GUIDE" : "PLAY_NEXT_VIDEO";
    this.renderSettings();
  }

  // TODO: Validate
  private toggleUpNextInformation(): void {
    this.app.preferences.showsUpNextInformation = !this.app.preferences.showsUpNextInformation;
    if (!this.app.preferences.showsUpNextInformation) stopAnnouncement();
    this.renderSettings();
  }

  // TODO: Validate
  private togglePlayerPageOverlay(): void {
    this.app.preferences.showsPlayerPageOverlay = !this.app.preferences.showsPlayerPageOverlay;
    this.renderSettings();
  }

  // TODO: Validate
  private toggleMarkStartedVideosWatched(): void {
    this.app.preferences.marksStartedVideosWatched = !this.app.preferences.marksStartedVideosWatched;
    this.renderSettings();
  }

  // TODO: Validate
  private toggleMarkFinishedVideosCompleted(): void {
    this.app.preferences.marksFinishedVideosCompleted = !this.app.preferences.marksFinishedVideosCompleted;
    this.renderSettings();
  }

  // TODO: Validate
  private toggleGuideSourceLogos(): void {
    this.app.preferences.showsGuideSourceLogos = !this.app.preferences.showsGuideSourceLogos;
    this.renderSettings();
  }

  // TODO: Validate
  private toggleGuideVideosSizedByText(): void {
    this.app.preferences.sizesGuideVideosByText = !this.app.preferences.sizesGuideVideosByText;
    this.renderSettings();
  }

  // TODO: Validate
  private togglePotentialDuplicateEpisodes(): void {
    this.savePotentialDuplicateEpisodeSettings({
      showsPotentialDuplicateEpisodes: !this.app.preferences.showsPotentialDuplicateEpisodes,
    });
  }

  // TODO: Validate
  private chooseSubDubChoice(subDubChoice: SubDubChoice): void {
    this.savePotentialDuplicateEpisodeSettings({ subDubChoice });
  }

  // TODO: Validate
  /** Saves the changed settings to the account, then reloads the guide so its channels are filtered again. */
  private savePotentialDuplicateEpisodeSettings(
    potentialDuplicateEpisodeSettingChanges: PotentialDuplicateEpisodeSettingChanges,
  ): void {
    if (!this.app.preferences.isSignedIn) return;
    this.app.accountSettings.updatePotentialDuplicateEpisodeSettings(
      potentialDuplicateEpisodeSettingChanges,
      () => {
        this.app.guideRepository.refresh();
        if (this.rootElement.isConnected) this.renderSettings();
      },
      (failureMessage) => {
        if (!this.rootElement.isConnected) return;
        showDialog(this.app.remoteInput, {
          title: "Something went wrong",
          message: failureMessage,
          buttons: [{ label: "OK" }],
        });
      },
    );
  }

  // TODO: Validate
  private chooseEpisodeTitleChoice(episodeTitleChoice: EpisodeTitleChoice): void {
    this.app.preferences.episodeTitleChoice = episodeTitleChoice;
    this.renderSettings();
  }

  // TODO: Validate
  private toggleCondensedGuide(): void {
    this.app.preferences.showsCondensedGuide = !this.app.preferences.showsCondensedGuide;
    this.renderSettings();
  }

  // TODO: Validate
  private editStreamingProfileName(profileStreamingSite: StreamingSite): void {
    const siteDisplayName = profileStreamingSite.pluginKey;
    const profileNameInput = textInput("Profile name, exactly as the website shows it");
    profileNameInput.value = this.app.preferences.streamingProfileName(profileStreamingSite.pluginKey);
    showDialog(this.app.remoteInput, {
      title: `${siteDisplayName} profile name`,
      message:
        `When ${siteDisplayName} asks who is watching after the guide opens it, ` +
        "this profile is picked for you. Leave the name empty to pick the profile yourself.",
      contentElements: [profileNameInput],
      buttons: [
        {
          label: "Save",
          onChosen: () =>
            this.saveStreamingProfiles([
              {
                profileStreamingSite,
                profileName: profileNameInput.value.trim(),
                profilePin: this.app.preferences.streamingProfilePin(profileStreamingSite.pluginKey),
              },
            ]),
        },
        { label: "Cancel" },
      ],
    });
  }

  // TODO: Validate
  private editStreamingProfilePin(pinStreamingSite: StreamingSite): void {
    const siteDisplayName = pinStreamingSite.pluginKey;
    const profilePinInput = this.profilePinInput(pinStreamingSite);
    const profilePinDialog = showDialog(this.app.remoteInput, {
      title: `${siteDisplayName} profile PIN`,
      message:
        `When ${siteDisplayName} asks for the picked profile's PIN, this PIN is entered for you. ` +
        "Leave the PIN empty to enter it yourself.",
      contentElements: [profilePinInput],
      buttons: [
        {
          label: "Save",
          closesDialog: false,
          onChosen: () => {
            if (!this.isEnteredProfilePinValid(profilePinInput.value.trim())) return;
            profilePinDialog.close();
            this.saveStreamingProfiles([
              {
                profileStreamingSite: pinStreamingSite,
                profileName: this.app.preferences.streamingProfileName(pinStreamingSite.pluginKey),
                profilePin: profilePinInput.value.trim(),
              },
            ]);
          },
        },
        { label: "Cancel" },
      ],
    });
  }

  // TODO: Validate
  private profilePinInput(profileStreamingSite: StreamingSite): HTMLInputElement {
    const profilePinInput = textInput("PIN, if the profile has one");
    profilePinInput.inputMode = "numeric";
    profilePinInput.value = this.app.preferences.streamingProfilePin(profileStreamingSite.pluginKey);
    return profilePinInput;
  }

  // TODO: Validate
  /** Writes each site's profile name and PIN, and shows one dialog for any saves that failed. */
  private saveStreamingProfiles(
    streamingProfilesToSave: { profileStreamingSite: StreamingSite; profileName: string; profilePin: string }[],
  ): void {
    const preferences = this.app.preferences;
    if (!preferences.isSignedIn) {
      for (const { profileStreamingSite, profileName, profilePin } of streamingProfilesToSave) {
        preferences.writeStreamingProfile(profileStreamingSite.pluginKey, profileName, profilePin);
      }
      this.renderSettings();
      return;
    }
    const streamingProfileChanges: StreamingProfileChange[] = streamingProfilesToSave.map(
      ({ profileStreamingSite, profileName, profilePin }) => ({
        pluginKey: profileStreamingSite.pluginKey,
        profileName,
        // Only a site that asks for a PIN keeps one.
        profilePin: profileStreamingSite.pinEntry === undefined ? "" : profilePin,
      }),
    );
    this.app.accountSettings.updateAccountStreamingProfiles(
      streamingProfileChanges,
      () => {
        if (this.rootElement.isConnected) this.renderSettings();
      },
      (failureMessage) => {
        if (!this.rootElement.isConnected) return;
        this.renderSettings();
        showDialog(this.app.remoteInput, {
          title: "Something went wrong",
          message: failureMessage,
          buttons: [{ label: "OK" }],
        });
      },
    );
  }

  // TODO: Validate
  /** Returns whether the profile rows show that they are locked: signed in, without the secrets key on this device. */
  private areStreamingProfilesLocked(): boolean {
    return this.app.preferences.isSignedIn && this.app.preferences.secretsLockState !== "UNLOCKED";
  }

  // TODO: Validate
  /** Returns whether a PIN can be saved, and shows a dialog that says why when it cannot. */
  private isEnteredProfilePinValid(enteredProfilePin: string): boolean {
    if (PROFILE_PIN_PATTERN.test(enteredProfilePin)) return true;
    showDialog(this.app.remoteInput, {
      title: "This PIN can't be saved",
      message: "A PIN can only have digits, and at most 16 of them.",
      buttons: [{ label: "OK" }],
    });
    return false;
  }

  // TODO: Validate
  /** Asks for the account password, and opens or sets up the encrypted streaming profiles with it. */
  private showUnlockSecretsDialog(): void {
    const isSettingUp = this.app.preferences.secretsLockState === "NOT_SET_UP";
    const accountPasswordInput = textInput("Account password", "password");
    showDialog(this.app.remoteInput, {
      title: isSettingUp ? "Set up encrypted profiles" : "Unlock encrypted profiles",
      message:
        "Streaming profiles are encrypted on your device with a key made from your account password. Enter the " +
        "password to open them on this device.",
      contentElements: [accountPasswordInput],
      buttons: [
        {
          label: isSettingUp ? "Set up" : "Unlock",
          onChosen: () => {
            const enteredAccountPassword = accountPasswordInput.value;
            if (enteredAccountPassword.length === 0) return;
            void this.unlockSecrets(enteredAccountPassword);
          },
        },
        { label: "Cancel" },
      ],
    });
    accountPasswordInput.focus();
  }

  // TODO: Validate
  private async unlockSecrets(enteredAccountPassword: string): Promise<void> {
    try {
      await this.app.accountSettings.unlockSecretsWithPassword(enteredAccountPassword);
    } catch (unlockError) {
      console.warn("Couldn't unlock the encrypted secrets", unlockError);
      if (!this.rootElement.isConnected) return;
      // AES-GCM refuses to decrypt with a key made from a wrong password.
      const isWrongPassword = unlockError instanceof DOMException && unlockError.name === "OperationError";
      showDialog(this.app.remoteInput, {
        title: "Couldn't unlock the profiles",
        message: isWrongPassword ? "The password is not correct." : errorMessage(unlockError),
        buttons: [{ label: "OK" }],
      });
    }
    if (this.rootElement.isConnected) this.renderSettings();
  }

  // TODO: Validate
  /** Returns the name that the All websites row shows: the unsaved one, or the saved one when every site shares it. */
  private allWebsitesStreamingProfileNameLabel(): string {
    const shownProfileName = this.allWebsitesUnsavedStreamingProfileName ?? this.sharedSavedStreamingProfileName();
    if (shownProfileName === null) return "Mixed";
    return shownProfileName || "None, you pick it";
  }

  // TODO: Validate
  /** Returns the PIN that the All websites row shows: the unsaved one, or the saved one when every PIN site shares it. */
  private allWebsitesStreamingProfilePinLabel(): string {
    const shownProfilePin = this.allWebsitesUnsavedStreamingProfilePin ?? this.sharedSavedStreamingProfilePin();
    if (shownProfilePin === null) return "Mixed";
    return hiddenProfilePinLabel(shownProfilePin);
  }

  // TODO: Validate
  /** Returns the profile name that every profile site has saved, or null when they differ. */
  private sharedSavedStreamingProfileName(): string | null {
    const savedProfileNames = new Set(
      this.streamingSitesWithProfileScreens.map((profileStreamingSite) =>
        this.app.preferences.streamingProfileName(profileStreamingSite.pluginKey),
      ),
    );
    const [onlySavedProfileName] = savedProfileNames;
    return savedProfileNames.size === 1 && onlySavedProfileName !== undefined ? onlySavedProfileName : null;
  }

  // TODO: Validate
  /** Returns the PIN that every site taking a PIN has saved, or null when they differ. */
  private sharedSavedStreamingProfilePin(): string | null {
    const savedProfilePins = new Set(
      this.streamingSitesWithProfilePins.map((pinStreamingSite) =>
        this.app.preferences.streamingProfilePin(pinStreamingSite.pluginKey),
      ),
    );
    const [onlySavedProfilePin] = savedProfilePins;
    return savedProfilePins.size === 1 && onlySavedProfilePin !== undefined ? onlySavedProfilePin : null;
  }

  // TODO: Validate
  /** Asks for the profile name that the All websites row's Save button writes to every profile site. */
  private editAllWebsitesStreamingProfileName(): void {
    const profileSiteNames = this.streamingSitesWithProfileScreens
      .map((profileStreamingSite) => profileStreamingSite.pluginKey)
      .join(", ");
    const profileNameInput = textInput("Profile name, exactly as the websites show it");
    profileNameInput.value =
      this.allWebsitesUnsavedStreamingProfileName ?? this.sharedSavedStreamingProfileName() ?? "";
    showDialog(this.app.remoteInput, {
      title: "Profile name on every website",
      message:
        `When ${profileSiteNames} asks who is watching after the guide opens it, this profile is picked for you. ` +
        "Leave the name empty to pick the profile each website highlights, usually the last one used. Nothing is " +
        "saved until you choose Save next to the profile name.",
      contentElements: [profileNameInput],
      buttons: [
        {
          label: "Done",
          onChosen: () => {
            this.allWebsitesUnsavedStreamingProfileName = profileNameInput.value.trim();
            this.renderSettings();
          },
        },
        { label: "Cancel" },
      ],
    });
  }

  // TODO: Validate
  /** Asks for the PIN that the All websites row's Save button writes to every site that takes a PIN. */
  private editAllWebsitesStreamingProfilePin(): void {
    const pinSiteNames = this.streamingSitesWithProfilePins
      .map((pinStreamingSite) => pinStreamingSite.pluginKey)
      .join(", ");
    const profilePinInput = textInput("PIN, if the profile has one");
    profilePinInput.inputMode = "numeric";
    profilePinInput.value = this.allWebsitesUnsavedStreamingProfilePin ?? this.sharedSavedStreamingProfilePin() ?? "";
    const profilePinDialog = showDialog(this.app.remoteInput, {
      title: "Profile PIN on every website",
      message:
        `When ${pinSiteNames} asks for the picked profile's PIN, this PIN is entered for you. Leave the PIN empty ` +
        "to enter it yourself. Nothing is saved until you choose Save next to the profile PIN.",
      contentElements: [profilePinInput],
      buttons: [
        {
          label: "Done",
          closesDialog: false,
          onChosen: () => {
            if (!this.isEnteredProfilePinValid(profilePinInput.value.trim())) return;
            profilePinDialog.close();
            this.allWebsitesUnsavedStreamingProfilePin = profilePinInput.value.trim();
            this.renderSettings();
          },
        },
        { label: "Cancel" },
      ],
    });
  }

  // TODO: Validate
  private showDebugInformation(): void {
    const debugInformationPages = this.debugInformationPages();
    let shownDebugInformationPageIndex = 0;
    const debugInformationPageText = textLabel("", "debug-information-page");
    const debugInformationDialog = showDialog(this.app.remoteInput, {
      title: "Debug information",
      contentElements: [debugInformationPageText],
      buttons: [
        {
          label: "Previous page",
          closesDialog: false,
          onChosen: () => showDebugInformationPage(shownDebugInformationPageIndex - 1),
        },
        {
          label: "Next page",
          closesDialog: false,
          onChosen: () => showDebugInformationPage(shownDebugInformationPageIndex + 1),
        },
        { label: "Close" },
      ],
    });
    const [previousPageButton, nextPageButton] = debugInformationDialog.buttonElements;

    // TODO: Validate
    function showDebugInformationPage(debugInformationPageIndex: number): void {
      shownDebugInformationPageIndex = debugInformationPageIndex;
      debugInformationDialog.setTitle(
        `Debug information, page ${debugInformationPageIndex + 1} of ${debugInformationPages.length}`,
      );
      debugInformationPageText.textContent = debugInformationPages[debugInformationPageIndex] ?? "";
      if (previousPageButton === undefined || nextPageButton === undefined) return;
      previousPageButton.disabled = debugInformationPageIndex <= 0;
      nextPageButton.disabled = debugInformationPageIndex >= debugInformationPages.length - 1;
      if (nextPageButton.disabled && document.activeElement === nextPageButton) previousPageButton.focus();
      if (previousPageButton.disabled && document.activeElement === previousPageButton) nextPageButton.focus();
    }

    showDebugInformationPage(0);
    nextPageButton?.focus();
  }

  // TODO: Validate
  private debugInformationPages(): string[] {
    const browserAndUserscriptPage = [
      `Userscript: ${GM_info.script.name} ${GM_info.script.version}`,
      `Userscript manager: ${GM_info.scriptHandler} ${GM_info.version}`,
      `Browser: ${navigator.userAgent}`,
      `Platform: ${navigator.platform}`,
      `Screen: ${window.screen.width}x${window.screen.height}, device pixel ratio ${window.devicePixelRatio}`,
      "",
      `Speech for Up next: ${"speechSynthesis" in window ? "available" : "not available"}`,
      `Media autoplay: ${mediaAutoplayPolicy()}`,
      `Full screen: ${document.fullscreenElement !== null || window.matchMedia("(display-mode: fullscreen)").matches}`,
    ].join("\n");
    const streamingSiteLines = ALL_STREAMING_SITES.map((streamingSite) => {
      const pageAutomation = [
        streamingSite.profileButtons === undefined ? null : "profiles",
        streamingSite.pinEntry === undefined ? null : "PIN",
        streamingSite.createAdMarker === undefined ? null : "ads",
      ].filter((automationPart) => automationPart !== null);
      return (
        `${streamingSite.pluginKey} (${streamingSite.domains.join(", ")}): ` +
        `page automation: ${pageAutomation.length === 0 ? "none" : pageAutomation.join(", ")}`
      );
    });
    return [browserAndUserscriptPage, ["Streaming websites:", ...streamingSiteLines].join("\n")];
  }
}

// TODO: Validate
function sourcePriorityLabel(sourceKey: string): string {
  if (sourceKey === "Other") return "Other (custom media)";
  if (sourceKey === "TMDB") return "TMDB (This will enable showing episodes even if there is no way to play them back)";
  return sourceKey;
}

// TODO: Validate
/** Returns the order and enabled state of sourcePreferences as text, so two orders can be compared. */
function sourceOrderAndEnabledJson(sourcePreferences: SourcePreferenceWithEpisodeAvailability[]): string {
  return JSON.stringify(sourcePreferences.map(({ sourceKey, enabled }) => [sourceKey, enabled]));
}

// TODO: Validate
function settingButton(onClick: () => void): HTMLButtonElement {
  return actionButton("", onClick, "setting-button");
}

// TODO: Validate
function autoplayCheckLabel(autoplayCheck: AutoplayCheck | null): string {
  if (autoplayCheck === null) return "Not checked yet. Select to open it once so it can be checked.";
  const checkedAtText = new Date(autoplayCheck.checkedAt).toLocaleString();
  switch (autoplayCheck.autoplayPermission) {
    case "ALLOWED":
      return `Starts with sound (checked ${checkedAtText})`;
    case "MUTED_ONLY":
      return `Starts only without sound. Select to open it and allow Sound (checked ${checkedAtText})`;
    case "BLOCKED":
      return `Blocked. Select to open it and allow Sound (checked ${checkedAtText})`;
  }
}

// TODO: Validate
function streamingSiteSupportsAnyToggle(streamingSite: StreamingSite): boolean {
  return STREAMING_SITE_TOGGLE_SETTINGS.some((toggleSetting) => toggleSetting.isSupportedBy(streamingSite));
}

// TODO: Validate
function settingsTabPanel(): HTMLDivElement {
  const createdSettingsTabPanel = document.createElement("div");
  createdSettingsTabPanel.className = "settings-tab-panel";
  return createdSettingsTabPanel;
}

// TODO: Validate
function sectionHeading(headingText: string): HTMLDivElement {
  return textLabel(headingText, "settings-section-heading");
}

// TODO: Validate
function streamingProfileWarning(): HTMLDivElement {
  return textLabel(STREAMING_PROFILE_ENCRYPTION_NOTE, "settings-note");
}

// TODO: Validate
/** Returns the settings button that shows how the saved profile names and PINs are protected in a popup. */
function streamingProfileEncryptionExplanationButton(remoteInput: RemoteInput): HTMLButtonElement {
  const explanationButton = settingButton(() =>
    showDialog(remoteInput, {
      title: STREAMING_PROFILE_ENCRYPTION_EXPLANATION_TITLE,
      message: STREAMING_PROFILE_ENCRYPTION_EXPLANATION,
      buttons: [{ label: "OK" }],
    }),
  );
  explanationButton.textContent = STREAMING_PROFILE_ENCRYPTION_EXPLANATION_TITLE;
  return explanationButton;
}

// TODO: Validate
/** Returns why a custom media sign-in cannot be saved next to the other sign-ins, or null when it can. */
function customMediaSignInProblem(
  signInToCheck: CustomMediaSignIn,
  otherSavedSignIns: CustomMediaSignIn[],
): string | null {
  if (!HTTPS_WEB_ADDRESS_PREFIX_PATTERN.test(signInToCheck.web_address_prefix)) {
    return "The web address must start with https://";
  }
  if (otherSavedSignIns.some((otherSignIn) => otherSignIn.web_address_prefix === signInToCheck.web_address_prefix)) {
    return "Another sign-in has the same web address";
  }
  if (signInToCheck.username.length === 0) return "Enter a user name";
  return null;
}

// TODO: Validate
/** Returns a setting row's PIN text, which says whether a PIN is set without showing its digits. */
function hiddenProfilePinLabel(profilePin: string): string {
  return profilePin.length === 0 ? "None, you enter it" : "Set, hidden";
}

// TODO: Validate
function settingRowLabel(labelText: string): HTMLSpanElement {
  const settingLabel = document.createElement("span");
  settingLabel.className = "setting-row-label";
  settingLabel.textContent = labelText;
  return settingLabel;
}

// TODO: Validate
/** Fills settingButton with labelText and a sliding switch, and returns the label so the caller can add to it. */
function writeSwitchSettingRow(
  settingButton: HTMLButtonElement,
  labelText: string,
  switchState: SwitchState,
): HTMLSpanElement {
  settingButton.setAttribute("role", "switch");
  settingButton.setAttribute("aria-checked", switchState === true ? "true" : "false");
  const settingLabel = settingRowLabel(labelText);
  const settingSwitch = document.createElement("span");
  settingSwitch.className = "setting-switch";
  settingSwitch.classList.toggle("is-on", switchState === true);
  // A switch for several websites that differ sits in the middle.
  settingSwitch.classList.toggle("is-mixed", switchState === "MIXED");
  settingButton.replaceChildren(settingLabel, settingSwitch);
  return settingLabel;
}

// TODO: Validate
/** Fills settingButton with labelText and a switch that is on when this is the chosen one of several choices. */
function writeChoiceSettingRow(settingButton: HTMLButtonElement, labelText: string, isChosen: boolean): void {
  writeSwitchSettingRow(settingButton, labelText, isChosen);
  settingButton.setAttribute("role", "radio");
}

// TODO: Validate
/** Fills settingButton with labelText and valueText in a box. Choosing the row opens an editor or runs an action. */
function writeValueSettingRow(settingButton: HTMLButtonElement, labelText: string, valueText: string): HTMLSpanElement {
  const settingLabel = settingRowLabel(labelText);
  const settingValue = document.createElement("span");
  settingValue.className = "setting-value";
  settingValue.textContent = valueText;
  settingButton.replaceChildren(settingLabel, settingValue);
  return settingLabel;
}

// TODO: Validate
/**
 * Returns a number input that saves its entry when it changes, after the viewer presses Enter or leaves it. The entry
 * is kept between minimumValue and maximumValue, and an empty or unreadable entry saves defaultValue.
 */
function numberSettingInput(
  minimumValue: number,
  maximumValue: number,
  defaultValue: number,
  saveEnteredValue: (enteredValue: number) => void,
): HTMLInputElement {
  const numberInput = textInput(String(defaultValue), "number");
  numberInput.classList.add("setting-number-input");
  numberInput.min = String(minimumValue);
  numberInput.max = String(maximumValue);
  numberInput.addEventListener("change", () => {
    const enteredValue = Number.parseInt(numberInput.value.trim(), 10);
    const savedValue = Number.isNaN(enteredValue)
      ? defaultValue
      : Math.min(maximumValue, Math.max(minimumValue, enteredValue));
    numberInput.value = String(savedValue);
    saveEnteredValue(savedValue);
  });
  return numberInput;
}

// TODO: Validate
function writeNumberInputValue(numberInput: HTMLInputElement, savedValue: number): void {
  // Rewriting the value while the viewer types in it would move the cursor, so the focused input is left alone.
  if (document.activeElement !== numberInput) numberInput.value = String(savedValue);
}

// TODO: Validate
function numberSettingRow(labelText: string, numberInput: HTMLInputElement): HTMLLabelElement {
  const numberSettingRowElement = document.createElement("label");
  numberSettingRowElement.className = "setting-number-row";
  numberSettingRowElement.append(settingRowLabel(labelText), numberInput);
  return numberSettingRowElement;
}

// TODO: Validate
function upNextSpeechNote(): string {
  return "speechSynthesis" in window
    ? "Up next is read aloud with the browser's speech."
    : "This browser can't read Up next aloud, so Up next waits 5 seconds before the next video plays.";
}

// TODO: Validate
/**
 * Returns the guide page's autoplay policy for media elements. Only some browsers have getAutoplayPolicy().
 */
function mediaAutoplayPolicy(): string {
  const navigatorWithAutoplayPolicy = navigator as Navigator & {
    getAutoplayPolicy?: (mediaType: "mediaelement") => string;
  };
  return navigatorWithAutoplayPolicy.getAutoplayPolicy?.("mediaelement") ?? "unknown in this browser";
}
