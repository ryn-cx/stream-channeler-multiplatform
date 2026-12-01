// TODO: Validate
import { describe, expect, it } from "vitest";
import type { GuideVideo, SubDubChoice } from "../../src/data/models";
import { hidePotentialDuplicateEpisodes } from "../../src/data/potential-duplicate-episodes";

// TODO: Validate
function linkedVideo(
  episodeId: string,
  linkedTmdbEpisodeId: string | null,
  sourceEpisodeName: string,
  { sourceTitleName = "Show", sourceKey = "Netflix" }: { sourceTitleName?: string; sourceKey?: string } = {},
): GuideVideo {
  const sourceTitles = {
    titleName: sourceTitleName,
    seasonNumber: 1,
    seasonName: "Season 1",
    episodeNumber: 1,
    episodeName: sourceEpisodeName,
    durationSeconds: null,
    airDate: null,
  };
  return {
    episodeId,
    title: sourceTitleName,
    subtitle: "",
    url: null,
    durationSeconds: 60,
    airDate: null,
    thumbnailUrl: null,
    faviconUrl: null,
    sourceKey,
    pluginKey: sourceKey,
    watched: false,
    watchCompleted: false,
    watchId: null,
    titleId: null,
    description: null,
    episodeTitleVersions:
      linkedTmdbEpisodeId === null ? null : { isMovie: false, tmdbTitles: sourceTitles, sourceTitles },
    linkedTmdbEpisodeId,
  };
}

const VIDEOS = [
  linkedVideo("a", "t1", "Pilot"),
  linkedVideo("b", "t1", "pilot!"),
  linkedVideo("c", "t1", "Pilot", { sourceKey: "Hulu" }),
  linkedVideo("d", "t2", "Two", { sourceTitleName: "Show (Sub)" }),
  linkedVideo("e", "t2", "Two", { sourceTitleName: "Show (Dub)" }),
  linkedVideo("f", "t3", "Three"),
  linkedVideo("g", "t3", "Three (English Dub)"),
  linkedVideo("h", null, "Unlinked"),
  linkedVideo("i", null, "Unlinked"),
];

// TODO: Validate
function shownEpisodeIds(showsPotentialDuplicateEpisodes: boolean, subDubChoice: SubDubChoice): string {
  return hidePotentialDuplicateEpisodes(VIDEOS, { showsPotentialDuplicateEpisodes, subDubChoice })
    .map((video) => video.episodeId)
    .join("");
}

describe("hidePotentialDuplicateEpisodes", () => {
  it("hides a same-site duplicate of the video before it and keeps sub and dub versions", () => {
    expect(shownEpisodeIds(false, "BOTH")).toBe("acdefghi");
  });

  it("shows everything when duplicates are shown and both versions are allowed", () => {
    expect(shownEpisodeIds(true, "BOTH")).toBe("abcdefghi");
  });

  it("keeps only the subtitled or unmarked version when sub is chosen", () => {
    expect(shownEpisodeIds(false, "SUB")).toBe("acdfhi");
  });

  it("keeps only the dubbed version when dub is chosen", () => {
    expect(shownEpisodeIds(false, "DUB")).toBe("aceghi");
  });
});
