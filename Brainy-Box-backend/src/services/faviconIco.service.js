// Generates a favicon.ico alongside an uploaded favicon (SVG/PNG/WebP/
// etc), so the storefront can offer both: <link rel="icon" type="image/
// svg+xml"> for modern browsers/crawlers, and a classic .ico for maximum
// legacy/edge-case compatibility (bookmark icons, old browser tab
// restores hitting a bare /favicon.ico, etc).
//
// .ico is a multi-resolution CONTAINER format — a single file holding
// several PNG-equivalent images at different sizes. We render the
// source at 16/32/48px with sharp (handles SVG rasterization natively
// via librsvg) then pack those into one .ico with png-to-ico.

import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.js';

const ICO_SIZES = [16, 32, 48];

/**
 * Reads the source image at `sourcePath`, rasterizes it at 16/32/48px,
 * and writes a favicon.ico into the same directory. Best-effort — on
 * any failure (corrupt image, unsupported input, sharp/ico error) it
 * logs a warning and returns false rather than throwing, since the
 * upload itself already succeeded and the SVG/PNG the merchant uploaded
 * is still perfectly usable on its own.
 */
export async function generateFaviconIco(sourcePath, outDir) {
  try {
    const pngBuffers = await Promise.all(
      ICO_SIZES.map((size) =>
        sharp(sourcePath, { density: 384 }) // high density so SVG rasterizes crisp at small sizes
          .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer(),
      ),
    );
    const icoBuffer = await pngToIco(pngBuffers);
    fs.writeFileSync(path.join(outDir, 'favicon.ico'), icoBuffer);
    return true;
  } catch (err) {
    logger.warn(`[favicon] .ico generation failed: ${err.message}`);
    return false;
  }
}
