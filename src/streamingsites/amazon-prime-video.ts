import { MediaIdChangeEndsVideo } from "../playback/endrules/media-id-change-ends-video";
import { findPinInputWithSubmitButton, findProfileButtonsInside } from "../profiles/streaming-profile-screen";
import { findFirstVisibleElement, findVisibleElements } from "../screenautomation/visible-elements";
import type { StreamingSite } from "./streaming-site";

export const primeVideoSite: StreamingSite = {
  pluginKey: "Prime Video",
  domains: ["primevideo.com", "amazon.com"],
  faviconUrl: "https://m.media-amazon.com/images/G/01/digital/video/DVUI/favicons/apple-touch-icon-152x152.png",
  // BrowserMediaEndedEndsVideo does not work.
  playbackEndDetection: () => new MediaIdChangeEndsVideo(),
  skipIntroButton: { find: () => findFirstVisibleElement(document, 'button[aria-label="Skip Intro"]') },
  skipRecapButton: { find: () => findFirstVisibleElement(document, 'button[aria-label="Skip Recap"]') },
  nextEpisodeButton: { find: findNextEpisodeButton, findDismissButton: findNextEpisodeDismissButton },
  // This screen never actually shows up when opening a link and the last used profile will be used instead.
  // TODO: Consider implementing a feature where the profile is always manually picked before playing the video.
  profileButtons: () =>
    findProfileButtonsInside(
      '[data-testid="profile-identity-form"] button[aria-label^="Switch to "]',
      '[data-automation-id="profile-item-name"]',
    ),
  // Amazon does not submit the PIN by itself after the fifth digit, so the Continue button is pressed.
  pinEntry: () =>
    findPinInputWithSubmitButton(
      '[data-testid="profile-pin-challenge-modal"] input[data-testid="pin-challenge-input"]',
      '[data-testid="profile-pin-challenge-modal"] button[data-testid="pin-challenge-continue"]',
    ),
};

function findNextEpisodeButton(): HTMLElement | null {
  // Used for episodes in the middle of the series.
  const nextEpisodeCard = findFirstVisibleElement(
    document,
    ".atvwebplayersdk-nextupcard-show .atvwebplayersdk-nextupcard-button",
  );
  if (nextEpisodeCard) return nextEpisodeCard;

  // Used for movies (and probably the last episode of a series).
  const nextEpisodeCarousel = findVisibleElements(
    document,
    ".atvwebplayersdk-carousel .atvweb-inplayback-carousel-card-status",
  ).find((carouselCardStatus) => (carouselCardStatus.textContent ?? "").trim().startsWith("Starts in"));
  if (nextEpisodeCarousel) return nextEpisodeCarousel.closest("button");

  return null;
}

function findNextEpisodeDismissButton(): HTMLElement | null {
  // Episode in the middle of the series show an upcoming episode card.
  const nextEpisodeCardButton = findFirstVisibleElement(
    document,
    ".atvwebplayersdk-nextupcard-show .atvwebplayersdk-nextupcardhide-button",
  );
  if (nextEpisodeCardButton) return nextEpisodeCardButton;

  // This version of the next episode button is used for movies.
  const nextEpisodeCarouselButton = findFirstVisibleElement(document, 'button[aria-label="Stop autoplay"]');
  if (nextEpisodeCarouselButton) return nextEpisodeCarouselButton;

  return null;
}
