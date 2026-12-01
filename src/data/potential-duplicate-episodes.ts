// TODO: Validate
// This mirrors the website's frontend/src/lib/potentialDuplicateEpisodes.ts. Keep the two in step.
import type { GuideVideo, SubDubChoice } from "./models";

export interface PotentialDuplicateEpisodeSettings {
  showsPotentialDuplicateEpisodes: boolean;
  subDubChoice: SubDubChoice;
}

type EpisodeLanguage = "SUB" | "DUB" | null;

const SUB_MARKER = "sub|subs|subbed|subtitled|subtitles";
const DUB_MARKER = "dub|dubs|dubbed";
// A language name in front of a marker, as in "English Dub", is removed with it.
const LANGUAGE_WORD =
  "english|japanese|spanish|french|german|italian|portuguese|korean|chinese|mandarin|cantonese|hindi";
const SUB_MARKER_PATTERN = new RegExp(`\\b(?:${SUB_MARKER})\\b`);
const DUB_MARKER_PATTERN = new RegExp(`\\b(?:${DUB_MARKER})\\b`);
const BRACKETED_MARKER_PATTERN = new RegExp(`[([{][^)\\]}]*\\b(?:${SUB_MARKER}|${DUB_MARKER})\\b[^)\\]}]*[)\\]}]`, "g");
const BARE_MARKER_PATTERN = new RegExp(`(?:\\b(?:${LANGUAGE_WORD})\\s+)?\\b(?:${SUB_MARKER}|${DUB_MARKER})\\b`, "g");

// TODO: Validate
/** Lowercases the text and keeps only its letters and digits. */
function comparableText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

// TODO: Validate
/** Returns the source website's show, season, and episode names of a video that is linked to TMDB. */
function sourceNamesOf(video: GuideVideo): string[] {
  const sourceTitles = video.episodeTitleVersions?.sourceTitles;
  return [sourceTitles?.titleName ?? "", sourceTitles?.seasonName ?? "", sourceTitles?.episodeName ?? ""];
}

// TODO: Validate
function sourceEpisodeNameOf(video: GuideVideo): string {
  return video.episodeTitleVersions?.sourceTitles.episodeName ?? "";
}

// TODO: Validate
/** Returns whether the source website's names mark the video as subtitled or dubbed, or null for neither or both. */
function languageOf(video: GuideVideo): EpisodeLanguage {
  const lowercaseSourceNames = sourceNamesOf(video).join(" ").toLowerCase();
  const isMarkedSub = SUB_MARKER_PATTERN.test(lowercaseSourceNames);
  const isMarkedDub = DUB_MARKER_PATTERN.test(lowercaseSourceNames);
  if (isMarkedSub === isMarkedDub) return null;
  return isMarkedDub ? "DUB" : "SUB";
}

// TODO: Validate
/**
 * Returns the source website's names with every sub and dub marker removed, so the subtitled and dubbed versions of
 * one episode give the same key.
 */
function namesWithoutSubDubMarkers(video: GuideVideo): string {
  return sourceNamesOf(video)
    .map((sourceName) =>
      comparableText(sourceName.toLowerCase().replace(BRACKETED_MARKER_PATTERN, " ").replace(BARE_MARKER_PATTERN, " ")),
    )
    .join("|");
}

// TODO: Validate
/**
 * Returns the videos of one run of videos in a row that are linked to the same TMDB episode, without the ones the
 * settings hide.
 *
 * Unless potential duplicates are shown, a later video whose site, source episode name, and sub or dub marking match
 * an earlier one is hidden. When the settings choose sub or dub, a video of the other kind is hidden when its site and
 * its names match a kept video of the chosen kind once sub and dub are removed. A video with no counterpart of the
 * chosen kind is always kept.
 */
function shownVideosOfTmdbEpisodeRun(
  tmdbEpisodeRun: GuideVideo[],
  settings: PotentialDuplicateEpisodeSettings,
): GuideVideo[] {
  const videosAfterDuplicates: GuideVideo[] = [];
  for (const video of tmdbEpisodeRun) {
    const isPotentialDuplicate =
      !settings.showsPotentialDuplicateEpisodes &&
      videosAfterDuplicates.some(
        (keptVideo) =>
          keptVideo.sourceKey === video.sourceKey &&
          comparableText(sourceEpisodeNameOf(keptVideo)) === comparableText(sourceEpisodeNameOf(video)) &&
          languageOf(keptVideo) === languageOf(video),
      );
    if (!isPotentialDuplicate) videosAfterDuplicates.push(video);
  }
  if (settings.subDubChoice === "BOTH") return videosAfterDuplicates;

  // TODO: Validate
  // A video with no marker counts as the subtitled version, since the original language is what a dub is set against.
  const isChosenLanguage = (video: GuideVideo) => (languageOf(video) === "DUB") === (settings.subDubChoice === "DUB");
  return videosAfterDuplicates.filter(
    (video) =>
      isChosenLanguage(video) ||
      !videosAfterDuplicates.some(
        (chosenLanguageVideo) =>
          isChosenLanguage(chosenLanguageVideo) &&
          chosenLanguageVideo.sourceKey === video.sourceKey &&
          namesWithoutSubDubMarkers(chosenLanguageVideo) === namesWithoutSubDubMarkers(video),
      ),
  );
}

// TODO: Validate
/**
 * Returns the videos without the potential duplicates and the sub or dub versions the settings hide. Only videos in a
 * row that are linked to the same TMDB episode are compared.
 */
export function hidePotentialDuplicateEpisodes(
  videos: GuideVideo[],
  settings: PotentialDuplicateEpisodeSettings,
): GuideVideo[] {
  if (settings.showsPotentialDuplicateEpisodes && settings.subDubChoice === "BOTH") return videos;
  const shownVideos: GuideVideo[] = [];
  let tmdbEpisodeRun: GuideVideo[] = [];
  for (const video of videos) {
    const runTmdbEpisodeId = tmdbEpisodeRun[0]?.linkedTmdbEpisodeId ?? null;
    if (video.linkedTmdbEpisodeId !== null && video.linkedTmdbEpisodeId === runTmdbEpisodeId) {
      tmdbEpisodeRun.push(video);
      continue;
    }
    shownVideos.push(...shownVideosOfTmdbEpisodeRun(tmdbEpisodeRun, settings));
    tmdbEpisodeRun = [video];
  }
  shownVideos.push(...shownVideosOfTmdbEpisodeRun(tmdbEpisodeRun, settings));
  return shownVideos;
}
