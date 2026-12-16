// TODO: Validate
import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import type { StreamingSite } from "./streaming-site";

/**
 * The guide opens a custom media file's link with this added to the end of its path. A browser downloads a video file
 * that is opened directly, and the userscript does not run on a download. The server answers the longer link with an
 * error page instead, and the userscript runs on that page because the userscript's metadata matches this ending on
 * every host. The player page then swaps the error page for a video that plays the file.
 */
export const CUSTOM_MEDIA_PLAYER_PAGE_PATH_ENDING = "/stream-channeler-player";

const CUSTOM_MEDIA_VIDEO_CLASS = "stream-channeler-custom-media-video";

const CUSTOM_MEDIA_PLAYER_PAGE_STYLE = `
  html,
  body {
    margin: 0;
    height: 100%;
    background: #000;
    overflow: hidden;
  }
  video.${CUSTOM_MEDIA_VIDEO_CLASS} {
    display: block;
    width: 100vw;
    height: 100vh;
    object-fit: contain;
  }
  p {
    margin: 0;
    padding: 24px;
    color: #fff;
    font: 18px sans-serif;
  }
`;

// TODO: Validate
/**
 * Returns the address the guide opens to play a custom media file, or null when the file's saved path is not an https
 * link. A user name and password written in the link are kept, so the browser signs in to the file's server with them.
 */
export function customMediaPlayerPageUrl(customMediaPath: string): string | null {
  let playerPageUrl: URL;
  try {
    playerPageUrl = new URL(customMediaPath);
  } catch {
    return null;
  }
  if (playerPageUrl.protocol !== "https:") return null;
  playerPageUrl.pathname += CUSTOM_MEDIA_PLAYER_PAGE_PATH_ENDING;
  return playerPageUrl.href;
}

// TODO: Validate
/** Returns the address of the custom media file that a player page plays, or null when pageUrl is another page. */
export function customMediaFileUrl(pageUrl: URL): string | null {
  if (pageUrl.protocol !== "https:" || !pageUrl.pathname.endsWith(CUSTOM_MEDIA_PLAYER_PAGE_PATH_ENDING)) return null;
  const filePath = pageUrl.pathname.slice(0, -CUSTOM_MEDIA_PLAYER_PAGE_PATH_ENDING.length);
  if (filePath === "") return null;
  // The user name and password are left out. Browsers refuse a video whose address has them, and the browser already
  // signs in to this server with the ones the player page was opened with.
  return `${pageUrl.origin}${filePath}${pageUrl.search}`;
}

// TODO: Validate
function customMediaFileName(fileUrl: string): string {
  const encodedFileName = new URL(fileUrl).pathname.split("/").pop() ?? "";
  try {
    return decodeURIComponent(encodedFileName);
  } catch {
    return encodedFileName;
  }
}

// TODO: Validate
/** Replaces the server's error page with a video that plays the custom media file. */
function replaceErrorPageWithVideo(): void {
  const fileUrl = customMediaFileUrl(new URL(window.location.href));
  if (fileUrl === null) return;
  const fileName = customMediaFileName(fileUrl);
  window.stop();
  const pageHead = document.createElement("head");
  const pageTitleElement = document.createElement("title");
  pageTitleElement.textContent = fileName;
  const pageStyle = document.createElement("style");
  pageStyle.textContent = CUSTOM_MEDIA_PLAYER_PAGE_STYLE;
  pageHead.append(pageTitleElement, pageStyle);
  const customMediaVideo = document.createElement("video");
  customMediaVideo.className = CUSTOM_MEDIA_VIDEO_CLASS;
  customMediaVideo.controls = true;
  customMediaVideo.autoplay = true;
  const pageBody = document.createElement("body");
  // The error event fires when the server refuses the file and when the browser cannot decode the file.
  customMediaVideo.addEventListener(
    "error",
    () => {
      const problemText = document.createElement("p");
      problemText.textContent = `This browser could not play ${fileName}.`;
      pageBody.replaceChildren(problemText);
    },
    { once: true },
  );
  customMediaVideo.src = fileUrl;
  pageBody.append(customMediaVideo);
  document.documentElement.replaceChildren(pageHead, pageBody);
}

export const customMediaSite: StreamingSite = {
  pluginKey: "Custom Media",
  // A custom media file can be on any host, so its player page is found by the ending of its path instead.
  domains: [],
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  preparePlayerPage: replaceErrorPageWithVideo,
};
