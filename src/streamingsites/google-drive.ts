// TODO: Validate
import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import { findFirstVisibleElement } from "../screenautomation/visible-elements";
import { FILLS_WINDOW_SELECTOR } from "../screenautomation/window-filler";
import type { StreamingSite } from "./streaming-site";

const GOOGLE_DRIVE_FILE_PATH_PATTERN = /^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/;
/**
 * Holds the ID of the file whose direct stream the browser could not play, so the reloaded page keeps Google Drive's
 * own player for that file instead of swapping it out again.
 */
const DRIVE_PLAYER_FILE_ID_SESSION_KEY = "streamChannelerGoogleDrivePlayerFileId";
const DIRECT_STREAM_VIDEO_CLASS = "stream-channeler-google-drive-video";
const DRIVE_PLAYER_OBJECT_SELECTOR = '[id^="drive-viewer-video-player-object"]';

const DIRECT_STREAM_PAGE_STYLE = `
  html,
  body {
    margin: 0;
    height: 100%;
    background: #000;
    overflow: hidden;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  video.${DIRECT_STREAM_VIDEO_CLASS} {
    max-width: 100%;
    max-height: 100%;
  }
`;

const GOOGLE_DRIVE_FILL_WINDOW_STYLE = `
  ${FILLS_WINDOW_SELECTOR} video.${DIRECT_STREAM_VIDEO_CLASS} {
    width: 100vw;
    height: 100vh;
    object-fit: contain;
  }
  /*
   * The rules below are for Google Drive's own player, which is only shown for files whose direct stream the browser
   * cannot play. The player's ancestors lose anything that would pin the player to them instead of the window.
   */
  ${FILLS_WINDOW_SELECTOR},
  ${FILLS_WINDOW_SELECTOR} body {
    overflow: hidden !important;
  }
  ${FILLS_WINDOW_SELECTOR} :has(${DRIVE_PLAYER_OBJECT_SELECTOR}) {
    transform: none !important;
    filter: none !important;
    backdrop-filter: none !important;
    perspective: none !important;
    contain: none !important;
    will-change: auto !important;
    isolation: auto !important;
    z-index: 2147483000 !important;
  }
  ${FILLS_WINDOW_SELECTOR} ${DRIVE_PLAYER_OBJECT_SELECTOR} {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100vh !important;
    max-width: none !important;
    max-height: none !important;
    margin: 0 !important;
    z-index: 2147483000 !important;
    background: #000 !important;
  }
  ${FILLS_WINDOW_SELECTOR} ${DRIVE_PLAYER_OBJECT_SELECTOR} :has(iframe),
  ${FILLS_WINDOW_SELECTOR} ${DRIVE_PLAYER_OBJECT_SELECTOR} iframe {
    width: 100% !important;
    height: 100% !important;
    max-width: none !important;
    max-height: none !important;
  }
`;

// TODO: Validate
/** Returns the ID of the Google Drive file that a drive.google.com/file/d/<ID>/view address shows, or null. */
export function googleDriveFileId(pageUrl: URL): string | null {
  if (pageUrl.hostname !== "drive.google.com") return null;
  return GOOGLE_DRIVE_FILE_PATH_PATTERN.exec(pageUrl.pathname)?.[1] ?? null;
}

// TODO: Validate
/**
 * Returns the address that serves the original file. It answers range requests, so a video element can seek in it, and
 * confirm=t skips the virus scan warning page that Google Drive shows before large downloads.
 */
export function googleDriveDirectStreamUrl(fileId: string): string {
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
}

// TODO: Validate
function readDrivePlayerFileId(): string | null {
  try {
    return window.sessionStorage.getItem(DRIVE_PLAYER_FILE_ID_SESSION_KEY);
  } catch {
    return null;
  }
}

// TODO: Validate
/**
 * Reloads the page with Google Drive's own player. Google Drive converts the file for its player, so the player can
 * play formats that the browser cannot.
 */
function reloadWithDrivePlayer(fileId: string): void {
  try {
    window.sessionStorage.setItem(DRIVE_PLAYER_FILE_ID_SESSION_KEY, fileId);
  } catch {
    // Without session storage the reloaded page would swap the player out again and fail the same way.
    return;
  }
  console.info(`The direct stream of Google Drive file ${fileId} did not play, so Google Drive's own player is used`);
  window.location.reload();
}

// TODO: Validate
/**
 * Replaces Google Drive's page with a plain video that plays the original file. Google Drive's own player stops
 * viewers who are not signed in once a file has been watched too often. The direct stream has a separate download
 * quota, so it often plays when Google Drive's own player refuses to.
 */
function replaceDrivePlayerWithDirectStream(): void {
  const fileId = googleDriveFileId(new URL(window.location.href));
  if (fileId === null || readDrivePlayerFileId() === fileId) return;
  const drivePageTitle = document.title;
  window.stop();
  const pageHead = document.createElement("head");
  const pageTitleElement = document.createElement("title");
  pageTitleElement.textContent = drivePageTitle;
  const pageStyle = document.createElement("style");
  pageStyle.textContent = DIRECT_STREAM_PAGE_STYLE;
  pageHead.append(pageTitleElement, pageStyle);
  const directStreamVideo = document.createElement("video");
  directStreamVideo.className = DIRECT_STREAM_VIDEO_CLASS;
  directStreamVideo.controls = true;
  directStreamVideo.autoplay = true;
  // The error event fires when the browser cannot decode the file, such as an MKV file with MPEG-2 video. It also
  // fires when Google Drive answers with its "Quota exceeded" page instead of the file.
  directStreamVideo.addEventListener("error", () => reloadWithDrivePlayer(fileId), { once: true });
  directStreamVideo.src = googleDriveDirectStreamUrl(fileId);
  const pageBody = document.createElement("body");
  pageBody.append(directStreamVideo);
  document.documentElement.replaceChildren(pageHead, pageBody);
}

export const googleDriveSite: StreamingSite = {
  pluginKey: "Google Drive",
  // Google Drive's own player plays in a youtube.googleapis.com frame, which reports its video to the top frame.
  domains: ["drive.google.com", "youtube.googleapis.com"],
  faviconUrl: "https://drive.google.com/favicon.ico",
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  preparePlayerPage: replaceDrivePlayerWithDirectStream,
  findPlayButton: () => findFirstVisibleElement(document, `${DRIVE_PLAYER_OBJECT_SELECTOR} button[aria-label^="Play"]`),
  fillWindowStyle: { pageStyle: GOOGLE_DRIVE_FILL_WINDOW_STYLE },
};
