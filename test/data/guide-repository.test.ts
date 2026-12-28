// TODO: Validate
import { describe, expect, it, vi } from "vitest";
import type { AccountSettingsRepository } from "../../src/data/account-settings-repository";
import { GuideRepository } from "../../src/data/guide-repository";
import type { LocalAppStorage } from "../../src/data/local-app-storage";
import type { ChannelListItem, GuideVideo, GuideVideosPage, OrderSeeds } from "../../src/data/models";
import type { PagedChannelList } from "../../src/data/paged-channel-list";
import type { StreamChannelerApi } from "../../src/data/stream-channeler-api";

vi.mock("../../src/userscript/gm-values", () => ({
  // TODO: Validate
  readGmValue: async () => undefined,
  // TODO: Validate
  writeGmValue: async () => undefined,
}));

const EMPTY_CHANNEL_NUMBER = 25;

// TODO: Validate
function videosPageOf(channelNumber: number): GuideVideosPage {
  const videos =
    channelNumber === EMPTY_CHANNEL_NUMBER ? [] : [{ episodeId: `episode-${channelNumber}` } as GuideVideo];
  return { videos, hasMoreVideos: false };
}

// TODO: Validate
/** Returns a repository for a server with the given number of public channels, and the requests it sent. */
function repositoryForChannels(channelCount: number, sentOrderSeeds: OrderSeeds | null) {
  const channelListRequests: { offset: number; limit: number; includesVideos: boolean }[] = [];
  const channelVideosRequests: string[] = [];
  const failingRequests = { failsWithVideos: false };
  const api = {
    // TODO: Validate
    fetchChannelList: async (
      guideScope: string,
      offset: number,
      limit: number,
      _channelOrderSeed: number | null,
      _filterOptions: unknown[],
      _titleId: string | null,
      _runsAutomaticRefresh: boolean,
      includesVideos = true,
    ): Promise<ChannelListItem[]> => {
      if (guideScope !== "PUBLIC") return [];
      channelListRequests.push({ offset, limit, includesVideos });
      if (includesVideos && failingRequests.failsWithVideos) throw new Error("The server did not answer");
      return Array.from({ length: Math.max(0, Math.min(limit, channelCount - offset)) }, (_, itemIndex) => ({
        id: `channel-${offset + itemIndex}`,
        name: `Channel ${offset + itemIndex}`,
        channelNumber: offset + itemIndex,
        defaultOrder: null,
        customName: null,
        customChannelNumber: null,
        imageId: null,
        authorUsername: null,
        bundledVideosPage: includesVideos ? videosPageOf(offset + itemIndex) : null,
      }));
    },
    // TODO: Validate
    fetchChannelVideos: async (channelId: string) => {
      channelVideosRequests.push(channelId);
      return videosPageOf(Number(channelId.replace("channel-", "")));
    },
  } as unknown as StreamChannelerApi;
  const preferences = {
    isSignedIn: sentOrderSeeds === null,
    // TODO: Validate
    readWatchedEpisodeIds: () => new Set<string>(),
    // TODO: Validate
    loadLocalSeeds: () => sentOrderSeeds,
  } as unknown as LocalAppStorage;
  const repository = new GuideRepository(api, preferences, {} as AccountSettingsRepository);
  return { repository, channelListRequests, channelVideosRequests, failingRequests };
}

// TODO: Validate
async function publicListWithNamesLoaded(repository: GuideRepository): Promise<PagedChannelList> {
  repository.refresh();
  await vi.waitFor(() => expect(repository.isRefreshing).toBe(false));
  const publicChannelList = repository.guideChannelList("PUBLIC");
  if (publicChannelList === null) throw new Error("The public list was not loaded");
  repository.loadMoreChannels(publicChannelList);
  await vi.waitFor(() => expect(publicChannelList.loadStatus).not.toBe("LOADING"));
  return publicChannelList;
}

describe("GuideRepository", () => {
  it("lists channel names first and loads the episodes of the wanted channels as a group", async () => {
    const { repository, channelListRequests, channelVideosRequests } = repositoryForChannels(230, null);
    const publicChannelList = await publicListWithNamesLoaded(repository);
    expect(channelListRequests).toEqual([
      { offset: 0, limit: 20, includesVideos: true },
      { offset: 0, limit: 200, includesVideos: false },
    ]);
    expect(repository.channelsIn(publicChannelList)).toHaveLength(200);
    expect(repository.waitingVideosStatus("channel-19")).toBeNull();
    expect(repository.waitingVideosStatus("channel-23")).toBe("LOADING");

    repository.loadNextWaitingVideos(["channel-19", "channel-23"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-23")).toBeNull());
    expect(channelListRequests.at(-1)).toEqual({ offset: 20, limit: 10, includesVideos: true });
    expect(channelVideosRequests).toEqual([]);
    expect(repository.findChannel("channel-29")?.videos).toHaveLength(1);
    expect(repository.waitingVideosStatus("channel-30")).toBe("LOADING");
    // The channel without episodes stays listed.
    expect(repository.findChannel("channel-25")?.videos).toEqual([]);
    expect(repository.channelsIn(publicChannelList)).toHaveLength(200);

    repository.loadMoreChannels(publicChannelList);
    await vi.waitFor(() => expect(publicChannelList.loadStatus).toBe("EXHAUSTED"));
    expect(repository.channelsIn(publicChannelList)).toHaveLength(230);
  });

  it("loads each channel's episodes with its own seed when the viewer has shuffled them signed out", async () => {
    const { repository, channelListRequests, channelVideosRequests } = repositoryForChannels(40, {
      minimumEpisodeOrderSeed: 3,
      channelOrderSeed: 1,
      channelIdToEpisodeOrderSeed: {},
    });
    await publicListWithNamesLoaded(repository);
    channelVideosRequests.length = 0;
    const channelListRequestCount = channelListRequests.length;
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-30")).toBeNull());
    expect(channelVideosRequests).toHaveLength(10);
    expect(channelListRequests).toHaveLength(channelListRequestCount);
  });

  it("keeps channels listed and retries them after a pause when their episodes can't be loaded", async () => {
    const { repository, channelListRequests, failingRequests } = repositoryForChannels(40, null);
    const publicChannelList = await publicListWithNamesLoaded(repository);
    failingRequests.failsWithVideos = true;
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-30")).toBe("FAILED"));
    expect(repository.channelsIn(publicChannelList)).toHaveLength(40);

    failingRequests.failsWithVideos = false;
    const channelListRequestCount = channelListRequests.length;
    await Promise.resolve();
    repository.loadNextWaitingVideos(["channel-30"]);
    expect(channelListRequests).toHaveLength(channelListRequestCount);
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_001);
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.findChannel("channel-30")?.videos).toHaveLength(1));
    dateNow.mockRestore();
  });
});
