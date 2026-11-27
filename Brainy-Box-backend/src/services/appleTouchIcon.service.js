import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../utils/logger.js';

// apple-touch-icon must be a RASTER image — the rel has never supported
// SVG or ICO. Previously, when a merchant uploaded an .ico or .svg
// favicon, the storefront fell back to advertising the company LOGO
// under that rel. That is the wrong artwork: Chrome (home-screen adds,
// bookmark tiles, the New Tab shortcut grid) and iOS Safari all treat
// apple-touch-icon as a high-resolution site icon, so the logo showed up
// instead of the favicon.
//
// Generating a real PNG from the FAVICON removes the need for that
// fallback entirely.

// 180x180 is the size iOS actually asks for; everything else downscales
// from it cleanly.
const APPLE_TOUCH_SIZE = 180;
export const APPLE_TOUCH_FILENAME = 'apple-touch-icon.png';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Pull the largest PNG-encoded image out of an .ico container.
 *
 * Needed because sharp cannot decode ICO at all — which is also why
 * generateFaviconIco silently no-ops when a merchant uploads an .ico
 * (the original file is already multi-resolution, so that's harmless).
 * Modern .ico files store their larger entries as embedded PNGs, so we
 * can lift one out byte-for-byte and hand THAT to sharp.
 *
 * Returns a Buffer, or null when the file isn't an ICO or holds only
 * legacy BMP-encoded entries.
 */
export function extractLargestPngFromIco(buffer) {
  if (buffer.length < 6) return null;
  // ICONDIR: reserved(0), type(1 = icon), count
  if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) return null;
  const count = buffer.readUInt16LE(4);
  if (!count) return null;

  let best = null;
  for (let i = 0; i < count; i += 1) {
    const entry = 6 + i * 16;
    if (entry + 16 > buffer.length) break;
    // 0 in the width/height byte means 256.
    const width = buffer[entry] || 256;
    const size = buffer.readUInt32LE(entry + 8);
    const offset = buffer.readUInt32LE(entry + 12);
    if (offset + size > buffer.length) continue;
    const data = buffer.subarray(offset, offset + size);
    if (!data.subarray(0, 8).equals(PNG_MAGIC)) continue; // BMP entry, skip
    if (!best || width > best.width) best = { width, data };
  }
  return best ? best.data : null;
}

/**
 * Write <outDir>/apple-touch-icon.png (180x180) from the merchant's
 * uploaded favicon.
 *
 * Best-effort, exactly like generateFaviconIco: the upload itself has
 * already succeeded, and a missing apple-touch-icon simply means the
 * storefront omits the tag — which is strictly better than pointing it
 * at the wrong image.
 *
 * Returns true when a file was written.
 */
export async function generateAppleTouchIcon(sourcePath, outDir) {
  try {
    let input = sourcePath;

    // sharp can't read ICO, so lift an embedded PNG out first.
    if (path.extname(sourcePath).toLowerCase() === '.ico') {
      const png = extractLargestPngFromIco(fs.readFileSync(sourcePath));
      if (!png) {
        logger.warn('[appleTouchIcon] .ico has no PNG entry — skipping');
        return false;
      }
      input = png;
    }

    await sharp(input, { density: 384 }) // high density so SVG rasterizes crisp
      .resize(APPLE_TOUCH_SIZE, APPLE_TOUCH_SIZE, {
        fit: 'contain',
        // iOS composites the icon onto its own background and ignores
        // alpha, so a transparent favicon would render on black. White
        // matches what every other favicon surface shows.
        background: { r: 255, g: 255, b: 255, alpha: 1 },
      })
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .png()
      .toFile(path.join(outDir, APPLE_TOUCH_FILENAME));

    return true;
  } catch (err) {
    logger.warn(`[appleTouchIcon] generation failed: ${err.message}`);
    return false;
  }
}
