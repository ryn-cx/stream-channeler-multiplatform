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
// The server answers null for this channel when it is asked for with others.
const UNORDERED_CHANNEL_NUMBER = 27;

// TODO: Validate
function videosPageOf(channelNumber: number): GuideVideosPage {
  const videos =
    channelNumber === EMPTY_CHANNEL_NUMBER ? [] : [{ episodeId: `episode-${channelNumber}` } as GuideVideo];
  return { videos, hasMoreVideos: false };
}

// TODO: Validate
/** Returns a repository for a server with the given number of public channels, and the requests it sent. */
function repositoryForChannels(channelCount: number, sentOrderSeeds: OrderSeeds | null) {
  const channelListRequests: { offset: number; limit: number }[] = [];
  const channelsVideosRequests: { channelIds: string[]; episodeSeeds: number[] | null }[] = [];
  const channelVideosRequests: string[] = [];
  const failingRequests = { failsVideos: false };
  const api = {
    // TODO: Validate
    fetchChannelList: async (guideScope: string, offset: number, limit: number): Promise<ChannelListItem[]> => {
      if (guideScope !== "PUBLIC") return [];
      channelListRequests.push({ offset, limit });
      return Array.from({ length: Math.max(0, Math.min(limit, channelCount - offset)) }, (_, itemIndex) => ({
        id: `channel-${offset + itemIndex}`,
        name: `Channel ${offset + itemIndex}`,
        channelNumber: offset + itemIndex,
        defaultOrder: null,
        customName: null,
        customChannelNumber: null,
        imageId: null,
        authorUsername: null,
      }));
    },
    // TODO: Validate
    fetchVideosOfChannels: async (channelIds: string[], episodeSeeds: number[] | null) => {
      channelsVideosRequests.push({ channelIds, episodeSeeds });
      if (failingRequests.failsVideos) throw new Error("The server did not answer");
      return channelIds.map((channelId) =>
        channelId === `channel-${UNORDERED_CHANNEL_NUMBER}`
          ? null
          : videosPageOf(Number(channelId.replace("channel-", ""))),
      );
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
  return { repository, channelListRequests, channelsVideosRequests, channelVideosRequests, failingRequests };
}

// TODO: Validate
async function refreshedPublicList(repository: GuideRepository): Promise<PagedChannelList> {
  repository.refresh();
  await vi.waitFor(() => expect(repository.isRefreshing).toBe(false));
  const publicChannelList = repository.guideChannelList("PUBLIC");
  if (publicChannelList === null) throw new Error("The public list was not loaded");
  return publicChannelList;
}

// TODO: Validate
function channelIdsBetween(firstChannelNumber: number, lastChannelNumber: number): string[] {
  return Array.from(
    { length: lastChannelNumber - firstChannelNumber + 1 },
    (_, itemIndex) => `channel-${firstChannelNumber + itemIndex}`,
  );
}

describe("GuideRepository", () => {
  it("lists channel names first and loads the episodes of the wanted channels as a group", async () => {
    const { repository, channelListRequests, channelsVideosRequests, channelVideosRequests } = repositoryForChannels(
      230,
      null,
    );
    const publicChannelList = await refreshedPublicList(repository);
    expect(channelListRequests).toEqual([{ offset: 0, limit: 200 }]);
    expect(channelsVideosRequests).toEqual([
      { channelIds: channelIdsBetween(0, 9), episodeSeeds: null },
      { channelIds: channelIdsBetween(10, 19), episodeSeeds: null },
    ]);
    expect(repository.channelsIn(publicChannelList)).toHaveLength(200);
    expect(repository.waitingVideosStatus("channel-19")).toBeNull();
    expect(repository.waitingVideosStatus("channel-23")).toBe("LOADING");

    repository.loadNextWaitingVideos(["channel-19", "channel-23"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-23")).toBeNull());
    expect(channelsVideosRequests.at(-1)).toEqual({ channelIds: channelIdsBetween(20, 29), episodeSeeds: null });
    // The channel the server could not order with the others is asked for on its own.
    expect(channelVideosRequests).toEqual(["channel-27"]);
    expect(repository.findChannel("channel-27")?.videos).toHaveLength(1);
    expect(repository.findChannel("channel-29")?.videos).toHaveLength(1);
    expect(repository.waitingVideosStatus("channel-30")).toBe("LOADING");
    // The channel without episodes stays listed.
    expect(repository.findChannel("channel-25")?.videos).toEqual([]);
    expect(repository.channelsIn(publicChannelList)).toHaveLength(200);

    repository.loadMoreChannels(publicChannelList);
    await vi.waitFor(() => expect(publicChannelList.loadStatus).toBe("EXHAUSTED"));
    expect(channelListRequests.at(-1)).toEqual({ offset: 200, limit: 200 });
    expect(repository.channelsIn(publicChannelList)).toHaveLength(230);
  });

  it("sends each channel's own seed when the viewer has shuffled them signed out", async () => {
    const { repository, channelsVideosRequests, channelVideosRequests } = repositoryForChannels(40, {
      minimumEpisodeOrderSeed: 3,
      channelOrderSeed: 1,
      channelIdToEpisodeOrderSeed: { "channel-31": 5 },
    });
    await refreshedPublicList(repository);
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-30")).toBeNull());
    expect(channelsVideosRequests.at(-1)).toEqual({
      channelIds: channelIdsBetween(30, 39),
      episodeSeeds: [3, 5, 3, 3, 3, 3, 3, 3, 3, 3],
    });
    expect(channelVideosRequests).toEqual([]);
  });

  it("keeps channels listed and retries them after a pause when their episodes can't be loaded", async () => {
    const { repository, channelsVideosRequests, failingRequests } = repositoryForChannels(40, null);
    const publicChannelList = await refreshedPublicList(repository);
    failingRequests.failsVideos = true;
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.waitingVideosStatus("channel-30")).toBe("FAILED"));
    expect(repository.channelsIn(publicChannelList)).toHaveLength(40);

    failingRequests.failsVideos = false;
    const channelsVideosRequestCount = channelsVideosRequests.length;
    await Promise.resolve();
    repository.loadNextWaitingVideos(["channel-30"]);
    expect(channelsVideosRequests).toHaveLength(channelsVideosRequestCount);
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_001);
    repository.loadNextWaitingVideos(["channel-30"]);
    await vi.waitFor(() => expect(repository.findChannel("channel-30")?.videos).toHaveLength(1));
    dateNow.mockRestore();
  });

  it("lists the channels as failed when the first refresh can't load their episodes", async () => {
    const { repository, failingRequests } = repositoryForChannels(40, null);
    failingRequests.failsVideos = true;
    const publicChannelList = await refreshedPublicList(repository);
    expect(repository.channelsIn(publicChannelList)).toHaveLength(40);
    expect(repository.waitingVideosStatus("channel-0")).toBe("FAILED");
    expect(repository.waitingVideosStatus("channel-20")).toBe("LOADING");
    expect(repository.guideLoadProblems).toHaveLength(1);

    failingRequests.failsVideos = false;
    repository.loadNextWaitingVideos(["channel-0"]);
    await vi.waitFor(() => expect(repository.findChannel("channel-0")?.videos).toHaveLength(1));
  });
});
