// TODO: Validate
import { zoomScale } from "./ui";

// Speed at 100% zoom. The settings' zoom scales the text, so the speed is scaled with it.
const SCROLL_PIXELS_PER_SECOND_AT_FULL_ZOOM = 40;
const PAUSE_AT_START_MILLISECONDS = 2_000;
const SCROLLING_TEXT_CLASS = "scrolling-text";
const SCROLLING_TEXT_COPY_CLASS = "scrolling-text-copy";
const SCROLLING_LINE_CLASS = "is-scrolling-line";

// TODO: Validate
/** Stops any scrolling on lineElements and puts each line's own text back without the scrolling copy. */
function stopScrollingText(lineElements: HTMLElement[]): void {
  for (const lineElement of lineElements) {
    lineElement.classList.remove(SCROLLING_LINE_CLASS);
    const scrollingTextSpan = lineElement.querySelector<HTMLElement>(`:scope > .${SCROLLING_TEXT_CLASS}`);
    if (scrollingTextSpan === null) continue;
    for (const runningAnimation of scrollingTextSpan.getAnimations()) runningAnimation.cancel();
    const originalTextCopy = scrollingTextSpan.querySelector<HTMLElement>(`:scope > .${SCROLLING_TEXT_COPY_CLASS}`);
    lineElement.replaceChildren(...(originalTextCopy?.childNodes ?? []));
  }
}

// TODO: Validate
/**
 * Scrolls each single-line element in lineElements whose text does not fit, like a marquee. The text is followed by a
 * gap and a copy of itself. After a 2 second pause at the start, the text scrolls left at a steady speed until the
 * copy reaches the start, which looks the same as the start, and the cycle repeats. Lines that fit do not move.
 * Calling this again restarts every line from the start.
 */
export function scrollTextIfOverflowing(lineElements: HTMLElement[]): void {
  stopScrollingText(lineElements);
  // The lines are measured on the next frame, after the browser has laid out their new text.
  requestAnimationFrame(() => {
    for (const lineElement of lineElements) startScrollingIfOverflowing(lineElement);
  });
}

// TODO: Validate
function startScrollingIfOverflowing(lineElement: HTMLElement): void {
  if (!lineElement.isConnected || lineElement.closest("[hidden]") !== null) return;
  // A pixel of rounding is not worth scrolling for.
  if (lineElement.scrollWidth - lineElement.clientWidth <= 1) return;
  const originalTextCopy = document.createElement("span");
  originalTextCopy.className = SCROLLING_TEXT_COPY_CLASS;
  originalTextCopy.append(...lineElement.childNodes);
  const followingTextCopy = originalTextCopy.cloneNode(true) as HTMLElement;
  // Screen readers read the text once.
  followingTextCopy.setAttribute("aria-hidden", "true");
  const scrollingTextSpan = document.createElement("span");
  scrollingTextSpan.className = SCROLLING_TEXT_CLASS;
  scrollingTextSpan.append(originalTextCopy, followingTextCopy);
  lineElement.append(scrollingTextSpan);
  // The ellipsis would hide the moving text, so a scrolling line clips its text instead.
  lineElement.classList.add(SCROLLING_LINE_CLASS);
  // The copy's width includes the gap after it, so moving by it puts the following copy exactly at the start.
  const loopDistancePixels = originalTextCopy.getBoundingClientRect().width;
  const scrollMilliseconds = (loopDistancePixels / (SCROLL_PIXELS_PER_SECOND_AT_FULL_ZOOM * zoomScale())) * 1000;
  const cycleMilliseconds = PAUSE_AT_START_MILLISECONDS + scrollMilliseconds;
  // A transform animation runs on the compositor every frame with sub-pixel positions, so the scrolling is smooth.
  scrollingTextSpan.animate(
    [
      { transform: "translateX(0)", offset: 0 },
      { transform: "translateX(0)", offset: PAUSE_AT_START_MILLISECONDS / cycleMilliseconds },
      { transform: `translateX(-${loopDistancePixels}px)`, offset: 1 },
    ],
    { duration: cycleMilliseconds, iterations: Number.POSITIVE_INFINITY, easing: "linear" },
  );
}
