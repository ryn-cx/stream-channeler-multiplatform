// TODO: Validate
import { type EpisodeTitleChoice, type EpisodeTitles, formatChannelNumber, type GuideVideo } from "./models";

/** A website whose version of an episode's titles is shown. */
export type TitleWebsite = "TMDB" | "SOURCE";

/**
 * One line of the guide's detail panel. The other website's version of the line is set only when it differs and the
 * choice shows differences, and the panel shows it in parentheses after the line.
 */
export interface DetailPanelTitleLine {
  lineText: string;
  differingOtherWebsiteLineText: string | null;
}

/** The title line and the season and episode lines that the guide's detail panel shows for an episode. */
export interface DetailPanelEpisodeTitleLines {
  /** The website whose versions are in differingOtherWebsiteLineText, so the panel can show its icon. */
  otherWebsite: TitleWebsite;
  titleLine: DetailPanelTitleLine;
  seasonAndEpisodeLines: DetailPanelTitleLine[];
  durationSeconds: number | null;
  airDate: string | null;
}

type ComparedValue = string | number | null;

// TODO: Validate
/**
 * Returns whether any source value differs from its TMDB value. Everything that is not a letter or a digit is left
 * out and case is ignored, and a missing value counts as empty.
 */
export function anySourceValueDiffersFromTmdb(sourceAndTmdbValuePairs: [ComparedValue, ComparedValue][]): boolean {
  // TODO: Validate
  const normalizedForComparison = (comparedValue: ComparedValue) =>
    String(comparedValue ?? "")
      .replace(/[^\p{L}\p{N}]/gu, "")
      .toLowerCase();
  return sourceAndTmdbValuePairs.some(
    ([sourceValue, tmdbValue]) => normalizedForComparison(sourceValue) !== normalizedForComparison(tmdbValue),
  );
}

// TODO: Validate
/** Returns the season and episode numbering joined with the episode name, such as "S1 Ep2 · Pilot", or Movie. */
export function formatEpisodeLabel(
  isMovie: boolean,
  seasonNumber: number | null,
  episodeNumber: number | null,
  episodeName: string | null,
): string {
  if (isMovie) return "Movie";
  let episodeNumbering: string | null = null;
  if (seasonNumber !== null && episodeNumber !== null) {
    episodeNumbering = `S${formatChannelNumber(seasonNumber)} Ep${formatChannelNumber(episodeNumber)}`;
  } else if (episodeNumber !== null) {
    episodeNumbering = `Ep${formatChannelNumber(episodeNumber)}`;
  }
  return [episodeNumbering, episodeName].filter((episodeLabelPart) => episodeLabelPart !== null).join(" · ");
}

// TODO: Validate
/**
 * Returns the title row and the line under it for one of an Internet Archive uploader's uploads, which show only the
 * episode's name. With a title name, the episode's name is the line under it. Without one, the episode's name moves
 * up into the title row so that row is not left empty, and the line under it is empty.
 */
export function internetArchiveUploaderTitleAndEpisodeLabel(
  shownTitleName: string | null,
  episodeName: string | null,
): { titleName: string; episodeLabel: string } {
  const shownEpisodeName = episodeName ?? "Untitled";
  return shownTitleName === null
    ? { titleName: shownEpisodeName, episodeLabel: "" }
    : { titleName: shownTitleName, episodeLabel: shownEpisodeName };
}

// TODO: Validate
/** Returns the website whose titles a choice shows first: TMDB's for both TMDB choices, the source's for the others. */
function primaryWebsiteOf(episodeTitleChoice: EpisodeTitleChoice): TitleWebsite {
  return episodeTitleChoice === "TMDB" || episodeTitleChoice === "TMDB_WITH_SOURCE_DIFFERENCES" ? "TMDB" : "SOURCE";
}

// TODO: Validate
/**
 * Returns the title name and episode label that a guide cell shows. The two source choices show the source website's
 * titles, and the two TMDB choices show TMDB's. An episode that is not linked to TMDB keeps its own titles in title
 * and subtitle, so it shows those under every choice.
 */
export function guideButtonEpisodeTitles(
  video: GuideVideo,
  episodeTitleChoice: EpisodeTitleChoice,
): { titleName: string | null; episodeLabel: string } {
  const episodeTitleVersions = video.episodeTitleVersions;
  if (episodeTitleVersions === null || primaryWebsiteOf(episodeTitleChoice) === "TMDB") {
    return { titleName: video.title, episodeLabel: video.subtitle };
  }
  const sourceTitles = episodeTitleVersions.sourceTitles;
  if (video.isInternetArchiveUploaderVideo) {
    return internetArchiveUploaderTitleAndEpisodeLabel(sourceTitles.titleName, sourceTitles.episodeName);
  }
  return {
    titleName: sourceTitles.titleName,
    episodeLabel: formatEpisodeLabel(
      episodeTitleVersions.isMovie,
      sourceTitles.seasonNumber,
      sourceTitles.episodeNumber,
      sourceTitles.episodeName,
    ),
  };
}

// TODO: Validate
/** Returns whether a name only restates its label and number, such as "Season 2". Case is ignored. */
function nameMatchesNumber(numberLabel: string, labelledNumber: number, labelledName: string): boolean {
  return labelledName.trim().toLowerCase() === `${numberLabel.toLowerCase()} ${labelledNumber}`;
}

// TODO: Validate
/** Returns a line combining a label, a number, and a name, without repeating a name that only restates the number. */
function formatNumberedLine(
  numberLabel: string,
  labelledNumber: number | null,
  labelledName: string | null,
): string | null {
  // Season 0 is TMDB's specials, so a number is only missing when it is null.
  if (labelledNumber === null) return labelledName === null ? null : `${numberLabel} ${labelledName}`;
  if (labelledName === null) return `${numberLabel} ${labelledNumber}`;
  if (nameMatchesNumber(numberLabel, labelledNumber, labelledName)) return labelledName;
  return `${numberLabel} ${labelledNumber} ∙ ${labelledName}`;
}

// TODO: Validate
/**
 * Returns an episode's name. When the episode has a number, the number comes first, as on the website's episode cards.
 */
function formatEpisodeLine(episodeTitles: EpisodeTitles): string {
  const episodeName = episodeTitles.episodeName ?? "Untitled";
  return episodeTitles.episodeNumber === null ? episodeName : `${episodeTitles.episodeNumber}. ${episodeName}`;
}

// TODO: Validate
/**
 * Returns a season name for comparing TMDB's season with the source's, or null when the name is missing or only
 * restates the season number, such as "Season 1".
 */
function seasonNameForComparison(episodeTitles: EpisodeTitles): string | null {
  if (episodeTitles.seasonName === null) return null;
  if (
    episodeTitles.seasonNumber !== null &&
    nameMatchesNumber("Season", episodeTitles.seasonNumber, episodeTitles.seasonName)
  ) {
    return null;
  }
  return episodeTitles.seasonName;
}

// TODO: Validate
/**
 * Returns the primary website's line. The other website's line is attached to it when three things are true:
 * differences are shown, the other website has the line, and any of the values it shows differ. A missing primary line
 * is replaced by the other line.
 */
function primaryLineWithDifferingOtherLine(
  primaryLineText: string | null,
  otherLineText: string | null,
  sourceAndTmdbValuePairs: [ComparedValue, ComparedValue][],
  showsDifferences: boolean,
): DetailPanelTitleLine | null {
  if (primaryLineText === null) {
    return otherLineText === null ? null : { lineText: otherLineText, differingOtherWebsiteLineText: null };
  }
  const otherLineDiffers =
    showsDifferences && otherLineText !== null && anySourceValueDiffersFromTmdb(sourceAndTmdbValuePairs);
  return { lineText: primaryLineText, differingOtherWebsiteLineText: otherLineDiffers ? otherLineText : null };
}

// TODO: Validate
/**
 * Returns the lines the guide's detail panel shows for a video under the saved title choice. The primary website's
 * title, season line, and episode line are shown, TMDB's for the TMDB choices and the source's for the others. The two
 * difference choices attach the other website's version of each line that differs. A title name missing on either
 * side is not a difference, and a movie can only differ in its title. A video that is not linked to TMDB shows its own
 * title and subtitle under every choice. The duration and air date are the primary website's, or the other website's
 * when the primary one has none.
 */
export function detailPanelEpisodeTitleLines(
  video: GuideVideo,
  episodeTitleChoice: EpisodeTitleChoice,
): DetailPanelEpisodeTitleLines {
  const primaryWebsite = primaryWebsiteOf(episodeTitleChoice);
  const otherWebsite: TitleWebsite = primaryWebsite === "TMDB" ? "SOURCE" : "TMDB";
  const showsDifferences =
    episodeTitleChoice === "TMDB_WITH_SOURCE_DIFFERENCES" || episodeTitleChoice === "SOURCE_WITH_TMDB_DIFFERENCES";
  const episodeTitleVersions = video.episodeTitleVersions;
  if (episodeTitleVersions === null) {
    return {
      otherWebsite,
      titleLine: { lineText: video.title ?? "", differingOtherWebsiteLineText: null },
      seasonAndEpisodeLines:
        video.subtitle.length > 0 ? [{ lineText: video.subtitle, differingOtherWebsiteLineText: null }] : [],
      durationSeconds: video.durationSeconds,
      airDate: video.airDate,
    };
  }
  const { isMovie, tmdbTitles, sourceTitles } = episodeTitleVersions;
  const primaryTitles = primaryWebsite === "TMDB" ? tmdbTitles : sourceTitles;
  const otherTitles = primaryWebsite === "TMDB" ? sourceTitles : tmdbTitles;
  const durationSeconds = primaryTitles.durationSeconds ?? otherTitles.durationSeconds;
  const airDate = primaryTitles.airDate ?? otherTitles.airDate;
  if (video.isInternetArchiveUploaderVideo) {
    const primaryTitleAndEpisodeLabel = internetArchiveUploaderTitleAndEpisodeLabel(
      primaryTitles.titleName,
      primaryTitles.episodeName,
    );
    const otherTitleAndEpisodeLabel = internetArchiveUploaderTitleAndEpisodeLabel(
      otherTitles.titleName,
      otherTitles.episodeName,
    );
    const uploaderTitleLine = primaryLineWithDifferingOtherLine(
      primaryTitleAndEpisodeLabel.titleName,
      otherTitleAndEpisodeLabel.titleName,
      [[primaryTitleAndEpisodeLabel.titleName, otherTitleAndEpisodeLabel.titleName]],
      showsDifferences,
    ) ?? { lineText: "", differingOtherWebsiteLineText: null };
    // An empty episode label means the episode's name moved up into the title row.
    const uploaderEpisodeLine =
      primaryTitleAndEpisodeLabel.episodeLabel === ""
        ? null
        : primaryLineWithDifferingOtherLine(
            primaryTitleAndEpisodeLabel.episodeLabel,
            otherTitleAndEpisodeLabel.episodeLabel === "" ? null : otherTitleAndEpisodeLabel.episodeLabel,
            [[sourceTitles.episodeName, tmdbTitles.episodeName]],
            showsDifferences,
          );
    return {
      otherWebsite,
      titleLine: uploaderTitleLine,
      seasonAndEpisodeLines: uploaderEpisodeLine === null ? [] : [uploaderEpisodeLine],
      durationSeconds,
      airDate,
    };
  }
  const titleLine = primaryLineWithDifferingOtherLine(
    primaryTitles.titleName,
    otherTitles.titleName,
    [[sourceTitles.titleName, tmdbTitles.titleName]],
    showsDifferences,
  ) ?? { lineText: "", differingOtherWebsiteLineText: null };
  if (isMovie) {
    return {
      otherWebsite,
      titleLine,
      seasonAndEpisodeLines: [{ lineText: "Movie", differingOtherWebsiteLineText: null }],
      durationSeconds,
      airDate,
    };
  }
  const tmdbSeasonNameForComparison = seasonNameForComparison(tmdbTitles);
  const sourceSeasonNameForComparison = seasonNameForComparison(sourceTitles);
  // A season name missing on one side, or one that only restates the season number, is not treated as a difference.
  const seasonSourceAndTmdbValuePairs: [ComparedValue, ComparedValue][] = [
    [sourceTitles.seasonNumber, tmdbTitles.seasonNumber],
  ];
  if (tmdbSeasonNameForComparison !== null && sourceSeasonNameForComparison !== null) {
    seasonSourceAndTmdbValuePairs.push([sourceSeasonNameForComparison, tmdbSeasonNameForComparison]);
  }
  const seasonLine = primaryLineWithDifferingOtherLine(
    formatNumberedLine("Season", primaryTitles.seasonNumber, primaryTitles.seasonName),
    formatNumberedLine("Season", otherTitles.seasonNumber, otherTitles.seasonName),
    seasonSourceAndTmdbValuePairs,
    showsDifferences,
  );
  const episodeLine = primaryLineWithDifferingOtherLine(
    formatEpisodeLine(primaryTitles),
    formatEpisodeLine(otherTitles),
    [
      [sourceTitles.episodeNumber, tmdbTitles.episodeNumber],
      [sourceTitles.episodeName, tmdbTitles.episodeName],
    ],
    showsDifferences,
  );
  return {
    otherWebsite,
    titleLine,
    seasonAndEpisodeLines: [seasonLine, episodeLine].filter((seasonOrEpisodeLine) => seasonOrEpisodeLine !== null),
    durationSeconds,
    airDate,
  };
}
