import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import axios from 'axios';
import { config } from '../../config/env.js';
import {
  seoBaseName,
  seoBaseFromUpload,
  uniqueSeoFileName,
} from '../../utils/seoFilename.js';
import { logger } from '../../utils/logger.js';

// Image mirror: downloads remote WC/Pathao images to per-company
// folders on disk and exposes helpers to build deterministic
// destination paths. Idempotent — a file that already exists with
// size > 0 is skipped, so re-syncs are cheap.
//
// FOLDER KEY = the company's Mongo _id (NOT its slug/name). The _id is
// immutable, so a company renaming its slug or display name never orphans
// its image folder. All the `companyDir`/`ensure`/`download` helpers take
// this key (a string). Callers pass String(company._id).
//
// Layout (under config.storage.root, default `uploads/`):
//   <companyId>/products/<wooProductId>/<wooImageId>.<ext>
//   <companyId>/categories/<wooCategoryId>.<ext>
//   <companyId>/pathao/<consignmentId>/pod.pdf
//   <companyId>/pages/<hash>.<ext>
//
// All paths returned by the `*Path` helpers are RELATIVE to the
// company root (e.g. "products/123/456.jpg") and stored on the
// mirror docs; the URL transform turns them into /api/uploads/...

const STORAGE_ROOT = path.isAbsolute(config.storage.root)
  ? config.storage.root
  : path.join(process.cwd(), config.storage.root);

const SUBFOLDERS = ['products', 'categories', 'pages', 'pathao'];

export function storageRoot() {
  return STORAGE_ROOT;
}

// `key` is the company _id (a 24-char hex string). We still sanitise for
// safety so any accidental non-id value can't escape the storage root.
export function companyDir(key) {
  return path.join(STORAGE_ROOT, sanitizeKey(key));
}

function sanitizeKey(key) {
  return String(key || 'unknown')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-');
}

// Create the per-company folder tree + a defensive .gitignore at the
// storage root (ignores everything except itself). Safe to call
// repeatedly. Called on company create + first sync. `key` = company _id.
export function ensureStorageFolder(key) {
  fs.mkdirSync(STORAGE_ROOT, { recursive: true });
  // Root-level .gitignore so the entire uploads tree is never
  // committed even if the repo .gitignore is edited.
  const gitignorePath = path.join(STORAGE_ROOT, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, '*\n!.gitignore\n');
  }
  const dir = companyDir(key);
  for (const sub of SUBFOLDERS) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  return dir;
}

// LEGACY no-op. Folders are now keyed by the immutable company _id, so a
// slug change never orphans images and there's nothing to rename. Kept as a
// harmless no-op so existing call sites don't break.
export function renameCompanyFolder(oldKey, newKey) {
  const from = companyDir(oldKey);
  const to = companyDir(newKey);
  if (from === to) return;
  try {
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
    }
  } catch (err) {
    logger.warn(`[imageMirror] folder rename ${oldSlug}→${newSlug} failed: ${err.message}`);
  }
}

function extFromUrl(url, contentType) {
  // Prefer a real extension from the URL path; fall back to the
  // content-type; default to .jpg.
  const clean = String(url || '').split('?')[0];
  const m = clean.match(/\.([a-z0-9]{2,5})$/i);
  if (m) return m[1].toLowerCase();
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('svg')) return 'svg';
  if (ct.includes('pdf')) return 'pdf';
  return 'jpg';
}

/* ─────────── deterministic relative-path builders ─────────── */

export function productImageRel(wooProductId, wooImageId, url) {
  return `products/${wooProductId}/${wooImageId}.${extFromUrl(url)}`;
}
/**
 * True when <companyKey>/<relPath> is a real, non-empty file on disk.
 * Lets callers keep an existing (e.g. SEO-renamed) filename instead of
 * assuming the deterministic path above is the only valid one.
 */
export function localImageExists(key, relPath) {
  if (!relPath) return false;
  try {
    const st = fs.statSync(path.join(companyDir(key), relPath));
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/**
 * SEO-named relative path for a product image, used at DOWNLOAD time so
 * mirrored images arrive correctly named instead of as
 * `<wooImageId>.<ext>` needing a later rename pass.
 *
 *   products/1841/wooden-alphabet-puzzle.jpg
 *   products/1841/wooden-alphabet-puzzle-2.jpg
 *
 * `claimed` carries names already taken by earlier images in the SAME
 * product so a batch can't assign one filename twice. Callers must
 * build the whole batch synchronously (before any await) for that to
 * hold — concurrent naming would race.
 */
export function seoProductImageRel(key, { productId, productName, imageUrl, index }, claimed = new Set()) {
  const slug = seoBaseName(productName, `product-${productId}`);
  const base = index === 0 ? slug : `${slug}-${index + 1}`;
  const dirRel = `products/${productId}`;
  const absDir = path.join(companyDir(key), dirRel);
  const fileName = uniqueSeoFileName(absDir, base, `.${extFromUrl(imageUrl)}`, claimed);
  return `${dirRel}/${fileName}`;
}

export function categoryImageRel(wooCategoryId, url) {
  return `categories/${wooCategoryId}.${extFromUrl(url)}`;
}
export function pathaoPodRel(consignmentId) {
  return `pathao/${consignmentId}/pod.pdf`;
}

const ALLOWED_IMAGE_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.svg',
]);

/**
 * Persist an uploaded image buffer (from the portal page editor) into
 * <slug>/pages/<unique>.<ext> and return its PUBLIC URL path
 * (/api/uploads/<slug>/pages/<file>) — the same path the static mount
 * serves. Used by every page's image field so content lives on our
 * own server, not a remote URL.
 */
export function savePageImageBuffer(key, buffer, originalName = '') {
  ensureStorageFolder(key);
  const safeKey = sanitizeKey(key);
  let ext = path.extname(String(originalName)).toLowerCase();
  if (!ALLOWED_IMAGE_EXT.has(ext)) ext = '.png';
  // Name the file after what the operator uploaded ("hero-banner.jpg"),
  // not a timestamp. `uniqueSeoFileName` appends a short random token
  // only when that name is already taken, so re-uploading a file with
  // the same name never overwrites the earlier one.
  const pagesDir = path.join(companyDir(key), 'pages');
  const fileName = uniqueSeoFileName(pagesDir, seoBaseFromUpload(originalName, 'page-image'), ext);
  const rel = `pages/${fileName}`;
  const absPath = path.join(companyDir(key), rel);
  fs.writeFileSync(absPath, buffer);
  return `/api/uploads/${safeKey}/${rel}`;
}

// Allowed video extensions for product-video uploads (mirrors the mimetypes
// the portal accepts). Kept broad; the controller already validates the MIME.
const ALLOWED_VIDEO_EXT = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.ogg',
  '.ogv',
]);

/**
 * Persist an uploaded product media buffer (image OR video) into
 * <companyId>/products/<unique>.<ext> and return { id, url }. Used when Woo
 * is disconnected so product image/video uploads go to OUR server instead of
 * WordPress. The returned URL is the same /api/uploads/... path the static
 * mount serves, so it renders everywhere like any mirrored image.
 */
export function saveMediaBuffer(key, buffer, originalName = '', mimetype = '') {
  ensureStorageFolder(key);
  const safeKey = sanitizeKey(key);
  const isVideo = /^video\//i.test(mimetype);
  let ext = path.extname(String(originalName)).toLowerCase();
  const allowed = isVideo ? ALLOWED_VIDEO_EXT : ALLOWED_IMAGE_EXT;
  if (!allowed.has(ext)) ext = isVideo ? '.mp4' : '.png';
  // Same SEO naming as page images and the nightly product rename:
  // the uploaded filename, slugified, uniquified only on collision.
  const productsDir = path.join(companyDir(key), 'products');
  const fileName = uniqueSeoFileName(
    productsDir,
    seoBaseFromUpload(originalName, isVideo ? 'product-video' : 'product-image'),
    ext,
  );
  const rel = `products/${fileName}`;
  const absPath = path.join(companyDir(key), rel);
  fs.writeFileSync(absPath, buffer);
  // A synthetic negative id so it never collides with a real WP media id.
  const id = -Math.floor(1e9 + Math.random() * 8e9);
  return { id, url: `/api/uploads/${safeKey}/${rel}` };
}

/**
 * Delete a page image we previously stored. Only touches files inside
 * this company's own <slug>/pages folder — external URLs and anything
 * outside that folder are ignored (returns false). Path-traversal safe.
 * Returns true if a file was actually removed.
 */
export function deletePageImageByUrl(key, url) {
  if (!url) return false;
  const safeKey = sanitizeKey(key);
  const prefix = `/api/uploads/${safeKey}/pages/`;
  if (!String(url).startsWith(prefix)) return false; // not our upload
  const file = String(url).slice(prefix.length);
  if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) {
    return false;
  }
  const pagesDir = path.join(companyDir(key), 'pages');
  const abs = path.join(pagesDir, file);
  // Defence-in-depth: the resolved path must stay inside pagesDir.
  if (path.relative(pagesDir, abs).startsWith('..')) return false;
  try {
    fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Delete a product image OR video we previously stored via
 * saveMediaBuffer() (both land in <slug>/products/). Only touches files
 * inside this company's own products folder — a WordPress media URL or
 * anything outside that folder is ignored (returns false). Path-traversal
 * safe, same shape as deletePageImageByUrl above.
 *
 * Unlike page images (stored/returned as a relative path), saveMediaLocal()
 * prepends config.publicUrl before handing the URL back to the portal, so
 * what comes back here to delete is usually absolute
 * (https://api.example.com/api/uploads/<slug>/products/<file>) — strip
 * that host off first so the prefix check below still matches.
 */
export function deleteProductMediaByUrl(key, url) {
  if (!url) return false;
  const safeKey = sanitizeKey(key);
  const base = (config.publicUrl || '').replace(/\/+$/, '');
  let path_ = String(url);
  if (base && path_.startsWith(base)) path_ = path_.slice(base.length);
  const prefix = `/api/uploads/${safeKey}/products/`;
  if (!path_.startsWith(prefix)) return false; // not our upload
  const file = path_.slice(prefix.length);
  if (!file || file.includes('/') || file.includes('\\') || file.includes('..')) {
    return false;
  }
  const productsDir = path.join(companyDir(key), 'products');
  const abs = path.join(productsDir, file);
  // Defence-in-depth: the resolved path must stay inside productsDir.
  if (path.relative(productsDir, abs).startsWith('..')) return false;
  try {
    fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Download `url` into <companyDir>/<relPath>. Idempotent: skips when
 * the file already exists non-empty. Streams to a .tmp then renames
 * so a crash mid-download never leaves a truncated file. Returns the
 * relPath on success, null on failure (caller keeps the origin URL
 * as fallback).
 */
export async function downloadImage(key, url, relPath, { retries = 2 } = {}) {
  if (!url || !relPath) return null;
  if (config.mirror.skipImages) return null;

  const abs = path.join(companyDir(key), relPath);
  try {
    const st = fs.statSync(abs);
    if (st.size > 0) return relPath; // already mirrored
  } catch {
    /* not downloaded yet */
  }

  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}`;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await axios.get(url, {
        responseType: 'stream',
        timeout: 30_000,
        // WP media is public; no auth needed. Pathao POD may need a
        // token — handled by the caller passing a pre-signed URL.
      });
      await pipeline(res.data, fs.createWriteStream(tmp));
      // Reject empty downloads.
      const size = fs.statSync(tmp).size;
      if (size === 0) throw new Error('empty download');
      fs.renameSync(tmp, abs);
      return relPath;
    } catch (err) {
      try {
        fs.existsSync(tmp) && fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
      if (attempt === retries) {
        logger.warn(`[imageMirror][${slug}] download failed ${url}: ${err.message}`);
        return null;
      }
      // backoff
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  return null;
}
