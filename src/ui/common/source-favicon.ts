// TODO: Validate
import { imageHeight, imageWidth, type LoadedImage } from "./image-loader";

/**
 * Some sources' favicons are wide tiles (for example 290x218) rather than squares. A favicon keeps its height, and
 * its width follows its aspect ratio up to this many times its height. The `.source-favicon` CSS rule uses the same
 * limit for favicons shown as page images.
 */
export const SOURCE_FAVICON_MAX_WIDTH_TO_HEIGHT_RATIO = 1.5;

// TODO: Validate
export interface SourceFaviconDrawSize {
  drawnFaviconWidthPx: number;
  drawnFaviconHeightPx: number;
}

// TODO: Validate
/**
 * Returns the size to draw faviconImage at so it fits, without cropping or stretching, in a box that is
 * faviconBoxHeightPx tall and at most SOURCE_FAVICON_MAX_WIDTH_TO_HEIGHT_RATIO times as wide. A square favicon fills
 * a square box, and a favicon wider than the limit is shrunk until it fits the widest box.
 */
export function sourceFaviconDrawSize(faviconImage: LoadedImage, faviconBoxHeightPx: number): SourceFaviconDrawSize {
  const faviconNaturalWidth = imageWidth(faviconImage);
  const faviconNaturalHeight = imageHeight(faviconImage);
  if (faviconNaturalWidth <= 0 || faviconNaturalHeight <= 0) {
    return { drawnFaviconWidthPx: faviconBoxHeightPx, drawnFaviconHeightPx: faviconBoxHeightPx };
  }
  const faviconWidthToHeightRatio = faviconNaturalWidth / faviconNaturalHeight;
  const faviconBoxMaxWidthPx = faviconBoxHeightPx * SOURCE_FAVICON_MAX_WIDTH_TO_HEIGHT_RATIO;
  const drawnFaviconWidthPx = Math.min(faviconBoxHeightPx * faviconWidthToHeightRatio, faviconBoxMaxWidthPx);
  return { drawnFaviconWidthPx, drawnFaviconHeightPx: drawnFaviconWidthPx / faviconWidthToHeightRatio };
}
