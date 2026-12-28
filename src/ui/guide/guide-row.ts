// TODO: Validate
import { DEFAULT_MINIMUM_VIDEO_MINUTES } from "../../data/local-app-storage";
import type { GuideChannel, GuideVideo } from "../../data/models";

export interface ScheduledVideo {
  video: GuideVideo;
  startMinute: number;
  minutes: number;
}

export interface GuideRow {
  channel: GuideChannel;
  scheduledVideos: ScheduledVideo[];
  isCurrentChannelRow: boolean;
  isFavorite: boolean;
  channelStatusText: string | null;
  isLoadingMoreVideos: boolean;
  isWaitingForVideos: boolean;
  /** The text shown where the row's videos would be, or null when the row has videos. */
  messageInsteadOfVideos: string | null;
}

// TODO: Validate
/**
 * Lays videos out one after another. Each video is as long as its duration, stretched to minimumVideoMinutes. When
 * textFittingMinutes is given, each video is instead exactly as long as its text needs.
 */
export function scheduleChannelVideos(
  videos: GuideVideo[],
  minimumVideoMinutes = DEFAULT_MINIMUM_VIDEO_MINUTES,
  textFittingMinutes: ((video: GuideVideo) => number) | null = null,
): ScheduledVideo[] {
  let nextStartMinute = 0;
  return videos.map((video) => {
    const videoMinutes =
      textFittingMinutes === null
        ? // Every video is at least 1 minute wide, so a video under 30 seconds still gets a cell that can be focused.
          Math.max(1, minimumVideoMinutes, Math.round((video.durationSeconds ?? 1800) / 60))
        : textFittingMinutes(video);
    const scheduledVideo = { video, startMinute: nextStartMinute, minutes: videoMinutes };
    nextStartMinute += videoMinutes;
    return scheduledVideo;
  });
}

// TODO: Validate
export function guideWindowStart(now: number): number {
  const windowStart = new Date(now);
  windowStart.setMinutes(windowStart.getMinutes() < 30 ? 0 : 30, 0, 0);
  return windowStart.getTime();
}

// How many rows past the last visible one have their episodes loaded, before and after the viewer has scrolled past
// the first page of 20 channels.
const VIDEO_ROWS_AHEAD_BEFORE_SCROLLING = 40;
const VIDEO_ROWS_AHEAD_WHILE_SCROLLING = 100;

// TODO: Validate
/**
 * Returns the channels whose episodes should be loaded, most urgent first: the visible rows, then the rows after them.
 *
 * TODO: Warning: This docstring was AI generated.
 */
export function channelIdsInVideoLoadOrder(
  guideRows: GuideRow[],
  firstVisibleRowIndex: number,
  lastVisibleRowIndex: number,
): string[] {
  const rowCountAhead = lastVisibleRowIndex < 20 ? VIDEO_ROWS_AHEAD_BEFORE_SCROLLING : VIDEO_ROWS_AHEAD_WHILE_SCROLLING;
  return guideRows
    .slice(firstVisibleRowIndex, lastVisibleRowIndex + 1 + rowCountAhead)
    .map((guideRow) => guideRow.channel.id);
}
