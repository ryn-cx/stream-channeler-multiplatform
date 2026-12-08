import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import { findPinInput, findProfileButtonsInside } from "../profiles/streaming-profile-screen";
import { HiddenPlayerControlsWaker } from "../screenautomation/hidden-player-controls-waker";
import { findFirstVisibleElement } from "../screenautomation/visible-elements";
import type { StreamingSite } from "./streaming-site";

const forcePeacockToShowSkipButtons = new HiddenPlayerControlsWaker(
  '[data-testid="overlay"]',
  (controlsOverlay) => controlsOverlay.dataset.visible === "true",
);

// TODO: Validate
export const peacockSite: StreamingSite = {
  pluginKey: "Peacock",
  domains: ["peacocktv.com"],
  faviconUrl: "https://www.peacocktv.com/favicon.ico",
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  skipIntroButton: {
    find: () =>
      forcePeacockToShowSkipButtons.findWhileAwake('button[data-testid="skip-button"][aria-label="Skip Intro"]'),
  },
  nextEpisodeButton: {
    find: () => findFirstVisibleElement(document, 'button[data-testid="binge-card"]'),
    findDismissButton: () => findFirstVisibleElement(document, 'button[data-testid="binge-dismiss-button"]'),
  },
  // Peacock's profile screen keeps the video's address in its return parameter and goes back to the video after a
  // profile is picked, so pathAfterProfileScreen is not needed.
  profileButtons: () =>
    findProfileButtonsInside(
      '[data-testid="profile-list-container"] [role="button"][data-testid^="profile-item-"]',
      ":scope > span",
    ),
  pinEntry: () => findPinInput('[data-testid="pin-component"] input[data-testid="pin-input"]'),
};
