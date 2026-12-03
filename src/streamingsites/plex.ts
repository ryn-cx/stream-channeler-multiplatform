import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import type { StreamingSite } from "./streaming-site";

export const plexSite: StreamingSite = {
  pluginKey: "Plex",
  domains: ["watch.plex.tv"],
  faviconUrl: "https://watch.plex.tv/icons/favicon.ico",
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  episodeVideoSelector: 'video[src^="blob:"]',
};
