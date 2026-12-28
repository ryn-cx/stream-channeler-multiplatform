// TODO: Validate
import { describe, expect, it } from "vitest";
import { BrowsedChannelOrder, channelOrderLabel } from "../../src/data/browsed-channel-order";
import type { GuideVideo, GuideVideosPage } from "../../src/data/models";
import type { StreamChannelerApi } from "../../src/data/stream-channeler-api";

// TODO: Validate
function video(episodeId: string): GuideVideo {
  return {
    episodeId,
    title: "Title",
    subtitle: "",
    url: `https://netflix.com/watch/${episodeId}`,
    durationSeconds: 1_800,
    airDate: null,
    thumbnailUrl: null,
    faviconUrl: null,
    sourceKey: "Netflix",
    pluginKey: "Netflix",
    watched: false,
    watchCompleted: false,
    watchId: null,
    titleId: null,
    description: null,
    episodeTitleVersions: null,
    unlinkedEpisodeTitles: null,
    isMovie: false,
    isYouTubeChannelVideo: false,
    isInternetArchiveUploaderVideo: false,
  };
}

interface ChannelOrderVideosRequest {
  channelOrderId: string;
  episodeSeed: number | null;
  videoOffset: number;
}

// TODO: Validate
/** Returns an API whose channel order pages are the given pages in turn, and the requests it was sent. */
function fakeApiAnswering(channelOrderVideosPages: GuideVideosPage[]): {
  api: StreamChannelerApi;
  sentChannelOrderVideosRequests: ChannelOrderVideosRequest[];
} {
  const sentChannelOrderVideosRequests: ChannelOrderVideosRequest[] = [];
  const api = {
    // TODO: Validate
    fetchChannelVideosInChannelOrder: async (
      _channelId: string,
      channelOrderId: string,
      episodeSeed: number | null,
      videoOffset: number,
    ) => {
      sentChannelOrderVideosRequests.push({ channelOrderId, episodeSeed, videoOffset });
      const answeredPage = channelOrderVideosPages.shift();
      if (answeredPage === undefined) throw new Error("No page left");
      return answeredPage;
    },
  } as unknown as StreamChannelerApi;
  return { api, sentChannelOrderVideosRequests };
}

// TODO: Validate
function settledLoads(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

const freshPicksOrder = { id: "fresh-picks", name: "Fresh Picks", icon: "🍒" };

describe("BrowsedChannelOrder", () => {
  it("loads the chosen order's pages after each other without repeating an episode", async () => {
    const { api, sentChannelOrderVideosRequests } = fakeApiAnswering([
      { videos: [video("a"), video("b")], hasMoreVideos: true },
      { videos: [video("b"), video("c")], hasMoreVideos: false },
    ]);
    const browsedChannelOrder = new BrowsedChannelOrder(
      api,
      "channel",
      freshPicksOrder,
      7,
      () => new Set(["c"]),
      () => {},
      () => {},
    );
    browsedChannelOrder.reload();
    await settledLoads();
    browsedChannelOrder.loadMore();
    await settledLoads();
    expect(browsedChannelOrder.videos.map((loadedVideo) => loadedVideo.episodeId)).toEqual(["a", "b", "c"]);
    expect(browsedChannelOrder.videos[2]?.watched).toBe(true);
    expect(browsedChannelOrder.hasMoreVideos).toBe(false);
    expect(sentChannelOrderVideosRequests).toEqual([
      { channelOrderId: "fresh-picks", episodeSeed: 7, videoOffset: 0 },
      { channelOrderId: "fresh-picks", episodeSeed: 7, videoOffset: 2 },
    ]);
  });

  it("drops a page that arrives after the order was stopped", async () => {
    const { api } = fakeApiAnswering([{ videos: [video("a")], hasMoreVideos: false }]);
    let videosChangedCount = 0;
    const browsedChannelOrder = new BrowsedChannelOrder(
      api,
      "channel",
      freshPicksOrder,
      null,
      () => new Set(),
      () => {
        videosChangedCount++;
      },
      () => {},
    );
    browsedChannelOrder.reload();
    browsedChannelOrder.stop();
    await settledLoads();
    expect(browsedChannelOrder.videos).toEqual([]);
    expect(videosChangedCount).toBe(0);
  });

  it("copies the guide's watch states onto the same episodes", async () => {
    const { api } = fakeApiAnswering([{ videos: [video("a"), video("b")], hasMoreVideos: false }]);
    const browsedChannelOrder = new BrowsedChannelOrder(
      api,
      "channel",
      freshPicksOrder,
      null,
      () => new Set(),
      () => {},
      () => {},
    );
    browsedChannelOrder.reload();
    await settledLoads();
    const unchangedVideoB = browsedChannelOrder.videos[1];
    const guideVideoA = { ...video("a"), watched: true, watchCompleted: true, watchId: "watch" };
    expect(browsedChannelOrder.updateWatchStates([guideVideoA, video("b")])).toBe(true);
    expect(browsedChannelOrder.videos[0]).toMatchObject({ watched: true, watchCompleted: true, watchId: "watch" });
    expect(browsedChannelOrder.videos[1]).toBe(unchangedVideoB);
    expect(browsedChannelOrder.updateWatchStates([guideVideoA, video("b")])).toBe(false);
  });

  it("names an order with its icon, or as untitled", () => {
    expect(channelOrderLabel(freshPicksOrder)).toBe("🍒 Fresh Picks");
    expect(channelOrderLabel({ id: "mine", name: null, icon: null })).toBe("Untitled order");
  });
});
