// TODO: Validate
import { withLocallyWatchedVideos } from "./guide-repository";
import { describeLoadError } from "./load-errors";
import type { ChannelOrderChoice, GuideVideo } from "./models";
import type { StreamChannelerApi } from "./stream-channeler-api";

// The channel browse view keeps this many episodes loaded past the focused row, so each page is that size.
const CHANNEL_ORDER_VIDEOS_PAGE_SIZE = 512;
// Random seeds stay inside the range of a 32 bit signed integer, which the server stores them as.
const RANDOM_SEED_LIMIT = 2 ** 31;

// TODO: Validate
/**
 * The episodes of one browsed channel in a channel order the viewer chose for the channel browse view. They are kept
 * apart from the guide's episodes, so the guide and every other view keep the channel's default order. The order is
 * dropped when the browse view closes.
 */
export class BrowsedChannelOrder {
  videos: GuideVideo[] = [];
  hasMoreVideos = false;
  isLoading = false;
  private loadGeneration = 0;
  private hasStopped = false;

  // TODO: Validate
  constructor(
    private readonly api: StreamChannelerApi,
    readonly channelId: string,
    readonly channelOrder: ChannelOrderChoice,
    private episodeSeed: number | null,
    private readonly readWatchedEpisodeIds: () => Set<string>,
    private readonly onVideosChanged: () => void,
    private readonly onLoadFailed: (failureMessage: string) => void,
  ) {}

  // TODO: Validate
  /** Loads the first page again, in place of every loaded episode. */
  reload(): void {
    void this.loadPage(0);
  }

  // TODO: Validate
  loadMore(): void {
    if (!this.hasMoreVideos || this.isLoading) return;
    void this.loadPage(this.videos.length);
  }

  // TODO: Validate
  /** Shuffles only these episodes with a new random seed. The guide's episodes keep their seed. */
  shuffle(): void {
    this.episodeSeed = Math.floor(Math.random() * RANDOM_SEED_LIMIT);
    this.reload();
  }

  // TODO: Validate
  /** Makes the server forget the channel's stored episode orders, so new episodes are added, then loads again. */
  async checkForNewEpisodes(): Promise<void> {
    const checkGeneration = ++this.loadGeneration;
    this.isLoading = true;
    try {
      await this.api.forgetStoredEpisodeOrders([this.channelId]);
    } catch (forgetError) {
      if (checkGeneration === this.loadGeneration && !this.hasStopped) {
        this.isLoading = false;
        this.onLoadFailed(`Couldn't check for new episodes: ${describeLoadError(forgetError)}.`);
      }
      return;
    }
    if (checkGeneration !== this.loadGeneration || this.hasStopped) return;
    this.reload();
  }

  // TODO: Validate
  /** Drops every answer that arrives after the browse view closed or chose another order. */
  stop(): void {
    this.hasStopped = true;
    this.loadGeneration++;
  }

  // TODO: Validate
  /**
   * Copies the watch states of the guide's versions of the same episodes, and the episodes watched on this device,
   * onto these episodes. A video menu action only updates the guide's episodes. Returns whether any episode changed.
   */
  updateWatchStates(guideVideos: GuideVideo[]): boolean {
    const episodeIdToGuideVideo = new Map(guideVideos.map((guideVideo) => [guideVideo.episodeId, guideVideo]));
    const watchedEpisodeIds = this.readWatchedEpisodeIds();
    let didChangeAnyVideo = false;
    const updatedVideos = this.videos.map((video) => {
      const guideVideo = episodeIdToGuideVideo.get(video.episodeId);
      const latestWatched = (guideVideo?.watched ?? video.watched) || watchedEpisodeIds.has(video.episodeId);
      const latestWatchCompleted = guideVideo?.watchCompleted ?? video.watchCompleted;
      const latestWatchId = guideVideo?.watchId ?? video.watchId;
      if (
        latestWatched === video.watched &&
        latestWatchCompleted === video.watchCompleted &&
        latestWatchId === video.watchId
      ) {
        return video;
      }
      didChangeAnyVideo = true;
      return { ...video, watched: latestWatched, watchCompleted: latestWatchCompleted, watchId: latestWatchId };
    });
    if (didChangeAnyVideo) this.videos = updatedVideos;
    return didChangeAnyVideo;
  }

  // TODO: Validate
  private async loadPage(videoOffset: number): Promise<void> {
    const pageGeneration = ++this.loadGeneration;
    this.isLoading = true;
    try {
      const videosPage = await this.api.fetchChannelVideosInChannelOrder(
        this.channelId,
        this.channelOrder.id,
        this.episodeSeed,
        videoOffset,
        CHANNEL_ORDER_VIDEOS_PAGE_SIZE,
      );
      if (pageGeneration !== this.loadGeneration || this.hasStopped) return;
      const pageVideos = withLocallyWatchedVideos(videosPage.videos, this.readWatchedEpisodeIds());
      if (videoOffset === 0) {
        this.videos = pageVideos;
      } else {
        const loadedEpisodeIds = new Set(this.videos.map((video) => video.episodeId));
        this.videos = [...this.videos, ...pageVideos.filter((video) => !loadedEpisodeIds.has(video.episodeId))];
      }
      this.hasMoreVideos = videosPage.hasMoreVideos;
      this.isLoading = false;
      this.onVideosChanged();
    } catch (loadError) {
      if (pageGeneration !== this.loadGeneration || this.hasStopped) return;
      this.isLoading = false;
      this.onLoadFailed(
        `Couldn't load the episodes in ${channelOrderLabel(this.channelOrder)}: ${describeLoadError(loadError)}.`,
      );
    }
  }
}

// TODO: Validate
/** Returns the order's icon and name the way the reorder menu and the browse view show it. */
export function channelOrderLabel(channelOrder: ChannelOrderChoice): string {
  const channelOrderName = channelOrder.name ?? "Untitled order";
  return channelOrder.icon === null ? channelOrderName : `${channelOrder.icon} ${channelOrderName}`;
}
