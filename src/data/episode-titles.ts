// TODO: Validate
import { type EpisodeTitleChoice, type EpisodeTitles, formatChannelNumber, type GuideVideo } from "./models";

/** A website whose version of an episode's titles is shown. */
export type TitleWebsite = "TMDB" | "SOURCE";

/**
 * One line of the guide's detail panel. The other website's version of the line is set only when it differs and the
 * choice shows differences, and the panel shows it in parentheses after the line.
 */
export interface DetailPanelTitleLine {
  /** The line's text, or null when only the other website has the line and it is shown in parentheses alone. */
  lineText: string | null;
  /** A label written before the text, such as "Video:", which stays regular weight like on the website's cards. */
  labelText: string | null;
  isBold: boolean;
  differingOtherWebsiteLine: DetailPanelTitleLine | null;
}

/** The title line and the season and episode lines that the guide's detail panel shows for an episode. */
export interface DetailPanelEpisodeTitleLines {
  /** The website whose versions are in differingOtherWebsiteLineText, so the panel can show its icon. */
  otherWebsite: TitleWebsite;
  titleLine: DetailPanelTitleLine | null;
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
/** Returns a line of plain or bold text without a label or a differing version. */
function titleLine(
  lineText: string | null,
  isBold: boolean,
  labelText: string | null = null,
): DetailPanelTitleLine | null {
  return lineText === null ? null : { lineText, labelText, isBold, differingOtherWebsiteLine: null };
}

// TODO: Validate
/**
 * Returns the primary website's line with the other website's line attached when the other line differs. Like the
 * website's episode cards, a line only the other website has is shown alone in parentheses when it differs, and is
 * left out otherwise.
 *
 * TODO: Warning: This docstring was AI generated.
 */
function primaryLineWithDifferingOtherLine(
  primaryLine: DetailPanelTitleLine | null,
  otherLine: DetailPanelTitleLine | null,
  otherLineDiffers: boolean,
): DetailPanelTitleLine | null {
  if (!otherLineDiffers || otherLine === null) return primaryLine;
  return {
    ...(primaryLine ?? { lineText: null, labelText: null, isBold: false, differingOtherWebsiteLine: null }),
    differingOtherWebsiteLine: otherLine,
  };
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
  const episodeTitleVersions = video.episodeTitleVersions;
  const sourceTitles = episodeTitleVersions?.sourceTitles ?? video.unlinkedEpisodeTitles;
  if (sourceTitles === null) {
    // A cache saved before the unlinked episode titles were added has only the video's title and subtitle.
    return {
      otherWebsite: "TMDB",
      titleLine: titleLine(video.title, false),
      seasonAndEpisodeLines:
        video.subtitle.length > 0 ? [titleLine(video.subtitle, false)].filter((line) => line !== null) : [],
      durationSeconds: video.durationSeconds,
      airDate: video.airDate,
    };
  }
  const tmdbTitles = episodeTitleVersions?.tmdbTitles ?? null;
  // An episode that is not linked to TMDB shows its own titles, which are the source's, with nothing in parentheses.
  const primaryWebsite: TitleWebsite = tmdbTitles === null ? "SOURCE" : primaryWebsiteOf(episodeTitleChoice);
  const otherWebsite: TitleWebsite = primaryWebsite === "TMDB" ? "SOURCE" : "TMDB";
  const showsDifferences =
    tmdbTitles !== null &&
    (episodeTitleChoice === "TMDB_WITH_SOURCE_DIFFERENCES" || episodeTitleChoice === "SOURCE_WITH_TMDB_DIFFERENCES");
  const primaryTitles = primaryWebsite === "TMDB" && tmdbTitles !== null ? tmdbTitles : sourceTitles;
  const otherTitles = tmdbTitles === null ? null : primaryWebsite === "TMDB" ? sourceTitles : tmdbTitles;
  const durationSeconds = primaryTitles.durationSeconds ?? otherTitles?.durationSeconds ?? null;
  const airDate = primaryTitles.airDate ?? otherTitles?.airDate ?? null;
  if (video.isInternetArchiveUploaderVideo) {
    // Without a title name, the episode's name moves up into the name row, so that row is not left empty.
    const primaryNameRowText = primaryTitles.titleName ?? primaryTitles.episodeName;
    const otherNameRowText = otherTitles === null ? null : (otherTitles.titleName ?? otherTitles.episodeName);
    const uploaderTitleLine = primaryLineWithDifferingOtherLine(
      titleLine(primaryNameRowText ?? otherNameRowText, false),
      titleLine(otherNameRowText, false),
      showsDifferences &&
        primaryNameRowText !== null &&
        otherNameRowText !== null &&
        anySourceValueDiffersFromTmdb([[primaryNameRowText, otherNameRowText]]),
    );
    // The other website's episode line is only compared when that website also shows it under a title name.
    const uploaderEpisodeLine =
      primaryTitles.titleName === null
        ? null
        : primaryLineWithDifferingOtherLine(
            titleLine(primaryTitles.episodeName, true),
            otherTitles?.titleName == null ? null : titleLine(otherTitles.episodeName, true),
            showsDifferences &&
              anySourceValueDiffersFromTmdb([[sourceTitles.episodeName, tmdbTitles?.episodeName ?? null]]),
          );
    return {
      otherWebsite,
      titleLine: uploaderTitleLine,
      seasonAndEpisodeLines: uploaderEpisodeLine === null ? [] : [uploaderEpisodeLine],
      durationSeconds,
      airDate,
    };
  }
  const titleLineWithDifference = primaryLineWithDifferingOtherLine(
    titleLine(primaryTitles.titleName ?? otherTitles?.titleName ?? null, false),
    titleLine(otherTitles?.titleName ?? null, false),
    // A title name missing on one side is replaced by the other side's, so it is not a difference.
    showsDifferences &&
      primaryTitles.titleName !== null &&
      otherTitles?.titleName != null &&
      anySourceValueDiffersFromTmdb([[primaryTitles.titleName, otherTitles.titleName]]),
  );
  if (video.isMovie) {
    // A movie shows no season or episode, so the title name is the only thing that can differ on it.
    return {
      otherWebsite,
      titleLine: titleLineWithDifference,
      seasonAndEpisodeLines: [{ lineText: "Movie", labelText: null, isBold: false, differingOtherWebsiteLine: null }],
      durationSeconds,
      airDate,
    };
  }
  const episodeSourceAndTmdbValuePairs: [ComparedValue, ComparedValue][] = [
    [sourceTitles.episodeNumber, tmdbTitles?.episodeNumber ?? null],
    [sourceTitles.episodeName, tmdbTitles?.episodeName ?? null],
  ];
  let seasonSourceAndTmdbValuePairs: [ComparedValue, ComparedValue][];
  let primarySeasonLine: DetailPanelTitleLine | null;
  let otherSeasonLine: DetailPanelTitleLine | null;
  let primaryEpisodeLine: DetailPanelTitleLine | null;
  let otherEpisodeLine: DetailPanelTitleLine | null;
  if (video.isYouTubeChannelVideo) {
    // TMDB calls them season and episode, and YouTube calls them playlist and video.
    // TODO: Validate
    const youTubeLabelsOf = (website: TitleWebsite) =>
      website === "TMDB"
        ? { seasonLabel: "Season:", episodeLabel: "Episode:" }
        : { seasonLabel: "Playlist:", episodeLabel: "Video:" };
    const primaryLabels = youTubeLabelsOf(primaryWebsite);
    const otherLabels = youTubeLabelsOf(otherWebsite);
    seasonSourceAndTmdbValuePairs = [
      [sourceTitles.seasonNumber, tmdbTitles?.seasonNumber ?? null],
      [sourceTitles.seasonName, tmdbTitles?.seasonName ?? null],
    ];
    primarySeasonLine = titleLine(primaryTitles.seasonName, false, primaryLabels.seasonLabel);
    otherSeasonLine = titleLine(otherTitles?.seasonName ?? null, false, otherLabels.seasonLabel);
    primaryEpisodeLine = titleLine(primaryTitles.episodeName, true, primaryLabels.episodeLabel);
    otherEpisodeLine = titleLine(otherTitles?.episodeName ?? null, true, otherLabels.episodeLabel);
  } else {
    const tmdbSeasonNameForComparison = tmdbTitles === null ? null : seasonNameForComparison(tmdbTitles);
    const sourceSeasonNameForComparison = seasonNameForComparison(sourceTitles);
    // A season name missing on one side, or one that only restates the season number, is not treated as a difference.
    seasonSourceAndTmdbValuePairs = [[sourceTitles.seasonNumber, tmdbTitles?.seasonNumber ?? null]];
    if (tmdbSeasonNameForComparison !== null && sourceSeasonNameForComparison !== null) {
      seasonSourceAndTmdbValuePairs.push([sourceSeasonNameForComparison, tmdbSeasonNameForComparison]);
    }
    primarySeasonLine = titleLine(
      formatNumberedLine("Season", primaryTitles.seasonNumber, primaryTitles.seasonName),
      false,
    );
    otherSeasonLine =
      otherTitles === null
        ? null
        : titleLine(formatNumberedLine("Season", otherTitles.seasonNumber, otherTitles.seasonName), false);
    primaryEpisodeLine = titleLine(formatEpisodeLine(primaryTitles), true);
    otherEpisodeLine = otherTitles === null ? null : titleLine(formatEpisodeLine(otherTitles), true);
  }
  const seasonLine = primaryLineWithDifferingOtherLine(
    primarySeasonLine,
    otherSeasonLine,
    showsDifferences && anySourceValueDiffersFromTmdb(seasonSourceAndTmdbValuePairs),
  );
  const episodeLine = primaryLineWithDifferingOtherLine(
    primaryEpisodeLine,
    otherEpisodeLine,
    showsDifferences && anySourceValueDiffersFromTmdb(episodeSourceAndTmdbValuePairs),
  );
  return {
    otherWebsite,
    titleLine: titleLineWithDifference,
    seasonAndEpisodeLines: [seasonLine, episodeLine].filter((seasonOrEpisodeLine) => seasonOrEpisodeLine !== null),
    durationSeconds,
    airDate,
  };
}
