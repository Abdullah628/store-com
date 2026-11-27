import fs from 'node:fs';
import path from 'node:path';

/**
 * Pure filename primitives shared by every image path in the app.
 *
 * Lives in utils/ with NO service imports on purpose: both
 * services/mirror/imageMirror (upload time) and
 * services/seoImageNaming (the nightly rename) need these, and
 * seoImageNaming already imports imageMirror. Putting them here keeps
 * that from becoming an import cycle.
 */

// Long enough to stay descriptive, short enough that the index and a
// possible random suffix still fit inside every filesystem's limit.
const MAX_BASE_LENGTH = 80;

/**
 * Turn arbitrary text (a product name, an uploaded filename) into a
 * lowercase, hyphenated, URL-safe base name.
 *
 * Non-ASCII is stripped rather than transliterated. A Bangla-only name
 * therefore reduces to nothing and falls back — deliberate, because a
 * percent-encoded filename is worse for SEO than a neutral one and
 * awkward across filesystems and CDNs.
 */
export function seoBaseName(text, fallback = 'image') {
  const slug = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    // Drop combining marks left behind by the decomposition above.
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/-+$/g, '');

  return slug || fallback;
}

/**
 * Strip the extension off an uploaded filename and slugify what's left,
 * so "IMG_2938 (final).JPG" becomes "img-2938-final".
 */
export function seoBaseFromUpload(originalName, fallback = 'image') {
  const stem = path.basename(String(originalName || ''), path.extname(String(originalName || '')));
  return seoBaseName(stem, fallback);
}

/**
 * Pick a filename free both on disk and among names already claimed in
 * this batch.
 *
 * Collisions get a short random token rather than an incrementing
 * counter: two products named "Gift Box" in one folder would race to
 * the same "-2", and a counter would also renumber files on every run,
 * churning URLs (and their search rankings) for no reason.
 */
export function uniqueSeoFileName(absDir, baseName, ext, claimed = new Set()) {
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
  const first = `${baseName}${normalizedExt}`;
  if (!claimed.has(first) && !fs.existsSync(path.join(absDir, first))) {
    return first;
  }
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const token = Math.random().toString(36).slice(2, 8);
    const candidate = `${baseName}-${token}${normalizedExt}`;
    if (!claimed.has(candidate) && !fs.existsSync(path.join(absDir, candidate))) {
      return candidate;
    }
  }
  // Astronomically unlikely; the timestamp guarantees termination.
  return `${baseName}-${Date.now().toString(36)}${normalizedExt}`;
}
