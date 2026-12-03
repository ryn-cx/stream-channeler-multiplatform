// TODO: Validate
import { BrowserMediaEndedEndsVideo } from "../playback/endrules/browser-media-ended-ends-video";
import type { StreamingSite } from "./streaming-site";

// TODO: Validate
export const plexSite: StreamingSite = {
  pluginKey: "Plex",
  domains: ["watch.plex.tv"],
  faviconUrl: "https://watch.plex.tv/icons/favicon.ico",
  // Plex plays the next episode in the same player at the same address, so neither the address nor a next episode card
  // marks the end. The episode's video fires its ended event right before the next episode loads.
  playbackEndDetection: () => new BrowserMediaEndedEndsVideo(),
  // The episode streams from a blob: address through Media Source Extensions. Plex plays each ad in its own video
  // element from a plain file address, and those videos fire ended events of their own.
  episodeVideoSelector: 'video[src^="blob:"]',
};
