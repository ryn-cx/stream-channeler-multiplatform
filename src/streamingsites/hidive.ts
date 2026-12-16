import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import { findProfileButtonsNextTo } from "../profiles/streaming-profile-screen";
import type { StreamingSite } from "./streaming-site";

export const hidiveSite: StreamingSite = {
  pluginKey: "HIDIVE",
  domains: ["hidive.com"],
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  profileButtons: () =>
    findProfileButtonsNextTo('#dice-modal [role="listitem"] button[aria-label^="Select Profile: "]', "p"),
};
