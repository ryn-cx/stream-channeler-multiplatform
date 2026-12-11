// TODO: Validate
import tmdbLogoSvgDataUrl from "../../assets/tmdb-short.svg";
import type { DetailPanelTitleLine, TitleWebsite } from "../../data/episode-titles";
import type { GuideVideo } from "../../data/models";
import { streamingSiteName } from "../../streamingsites/streaming-site";
import type { ImageLoader } from "../common/image-loader";

// TODO: Validate
/**
 * Writes a title line the way the website's episode cards write it. The label comes first, and only the line's text is
 * bold. The other website's differing version follows in parentheses and grayed out, after that website's icon: the
 * source's favicon, or the TMDB logo. The icon is an inline image, so it scrolls with the text.
 *
 * TODO: Warning: This docstring was AI generated.
 */
export function writeTitleLine(
  lineElement: HTMLElement,
  shownTitleLine: DetailPanelTitleLine | null,
  otherWebsite: TitleWebsite,
  video: GuideVideo,
  imageLoader: ImageLoader,
): void {
  lineElement.replaceChildren();
  if (shownTitleLine === null) return;
  appendLabelAndText(lineElement, shownTitleLine);
  const differingOtherWebsiteLine = shownTitleLine.differingOtherWebsiteLine;
  if (differingOtherWebsiteLine === null) return;
  const otherWebsiteIcon = document.createElement("img");
  otherWebsiteIcon.className = "inline-website-icon";
  if (otherWebsite === "TMDB") {
    otherWebsiteIcon.alt = "TMDB";
    otherWebsiteIcon.src = tmdbLogoSvgDataUrl;
  } else {
    otherWebsiteIcon.classList.add("source-favicon");
    otherWebsiteIcon.alt = streamingSiteName(video);
    imageLoader.loadInto(otherWebsiteIcon, video.faviconUrl);
  }
  const otherWebsiteVersionSpan = document.createElement("span");
  otherWebsiteVersionSpan.className = "other-website-version";
  otherWebsiteVersionSpan.append("(", otherWebsiteIcon);
  appendLabelAndText(otherWebsiteVersionSpan, differingOtherWebsiteLine);
  otherWebsiteVersionSpan.append(")");
  lineElement.append(" ", otherWebsiteVersionSpan);
}

// TODO: Validate
/** Appends the label and a space before the text. A line without text writes nothing, not even its label. */
function appendLabelAndText(parentElement: HTMLElement, shownTitleLine: DetailPanelTitleLine): void {
  if (shownTitleLine.lineText === null) return;
  if (shownTitleLine.labelText !== null) parentElement.append(`${shownTitleLine.labelText} `);
  if (!shownTitleLine.isBold) {
    parentElement.append(shownTitleLine.lineText);
    return;
  }
  const boldTextSpan = document.createElement("span");
  boldTextSpan.className = "title-line-bold";
  boldTextSpan.textContent = shownTitleLine.lineText;
  parentElement.append(boldTextSpan);
}
