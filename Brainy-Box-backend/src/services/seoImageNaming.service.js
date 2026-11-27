import fs from 'node:fs';
import path from 'node:path';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import { companyDir } from './mirror/imageMirror.service.js';
import { seoBaseName, uniqueSeoFileName } from '../utils/seoFilename.js';
import { logger } from '../utils/logger.js';

/**
 * SEO image naming for mirrored product images.
 *
 * WooCommerce names every uploaded file after its numeric attachment id,
 * so the mirror lands them as `products/<wooProductId>/<wooImageId>.jpg`.
 * A filename of "48213.jpg" tells Google nothing; "wooden-alphabet-
 * puzzle-2.jpg" is a real ranking signal for image search.
 *
 * This module renames those files on disk and rewrites the ONE field
 * that points at them — `localImages[].localPath` on the mirror doc.
 * Every read seam (storefront product shape, order line items, SEO
 * og:image) resolves URLs through that map in imageUrlTransform, so
 * updating it is sufficient; there is no second place to fix.
 *
 * Alt text is written to `images[].alt` on the same doc.
 */

// Cap on products handled per company per migration run. The rename is
// cheap, but each one invalidates an image URL already baked into a
// cached storefront page, so a very large catalogue is gentler spread
// over a few runs. Override with --limit.
const MAX_PRODUCTS_PER_RUN = 400;

// Alt text longer than this gets truncated. Screen readers and search
// engines both stop finding value well before it.
const MAX_ALT_LENGTH = 125;

/**
 * The base filename for a product's images: its name, slugified, with
 * a neutral `product-<wooId>` fallback when the name yields no ASCII
 * (a Bangla-only title, for instance).
 */
export function productImageSlug(name, wooProductId) {
  return seoBaseName(name, `product-${wooProductId}`);
}

/**
 * Descriptive alt text. The first image is the product itself; later
 * ones are additional views, which is what a human would say and what
 * search engines expect to differ between images on a page.
 */
export function seoAltText(productName, index) {
  const base = String(productName || '').trim() || 'Product image';
  const text = index === 0 ? base : `${base} - view ${index + 1}`;
  return text.length > MAX_ALT_LENGTH
    ? `${text.slice(0, MAX_ALT_LENGTH - 1).trimEnd()}…`
    : text;
}

/**
 * The filename this image should have, before conflict resolution.
 * First image gets the bare slug; the rest are numbered from 2 so the
 * sequence reads naturally to a person scanning a folder.
 */
function desiredBaseName(slug, index) {
  return index === 0 ? slug : `${slug}-${index + 1}`;
}

/**
 * True when `relPath`'s filename already follows this product's SEO
 * scheme. Used to keep the job idempotent — a second run must not
 * rename an already-correct file (which would change a URL Google has
 * already indexed, for nothing).
 */
export function isSeoNamed(relPath, slug) {
  const file = path.basename(String(relPath || ''), path.extname(String(relPath || '')));
  if (!file) return false;
  if (file === slug) return true;
  // slug-2, slug-3, … and the random-suffixed variants of those.
  const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}(-\\d+)?(-[a-z0-9]{4,8})?$`).test(file);
}

/**
 * Rename one product's image files and return the updated arrays.
 *
 * Pure-ish: performs the disk renames, but returns new `localImages`
 * and `images` arrays for the caller to persist, so a DB failure can't
 * leave the doc pointing at paths that no longer exist (we write the
 * doc immediately after, and a crash between the two is recoverable by
 * re-running — the files are already SEO-named and will be skipped).
 *
 * `dryRun` computes everything and reports it without touching disk.
 */
export function renameProductImages(companyKey, doc, { dryRun = false } = {}) {
  const slug = productImageSlug(doc.name, doc.wooId);
  const root = companyDir(companyKey);

  const localByWooId = new Map();
  for (const li of doc.localImages || []) {
    if (li?.wooId != null && li?.localPath) localByWooId.set(li.wooId, li.localPath);
  }

  const claimed = new Set();
  const nextLocal = [];
  const renames = [];
  let renamedCount = 0;

  const images = doc.images || [];
  images.forEach((img, index) => {
    if (img?.id == null) return;
    const relPath = localByWooId.get(img.id);
    if (!relPath) return; // never downloaded — nothing on disk to rename

    const dir = path.dirname(relPath);
    const ext = path.extname(relPath) || '.jpg';
    const absDir = path.join(root, dir);

    // Already correct: keep it, and claim the name so a sibling image
    // can't be renamed on top of it.
    if (isSeoNamed(relPath, slug)) {
      claimed.add(path.basename(relPath));
      nextLocal.push({ wooId: img.id, localPath: relPath });
      return;
    }

    const absFrom = path.join(root, relPath);
    if (!fs.existsSync(absFrom)) {
      // Recorded but missing (interrupted download, manual delete).
      // Leave the mapping alone; the next mirror sync re-fetches it.
      nextLocal.push({ wooId: img.id, localPath: relPath });
      return;
    }

    const fileName = uniqueSeoFileName(absDir, desiredBaseName(slug, index), ext, claimed);
    claimed.add(fileName);
    const relTo = path.posix.join(dir.split(path.sep).join('/'), fileName);

    if (!dryRun) {
      try {
        fs.renameSync(absFrom, path.join(root, relTo));
      } catch (err) {
        logger.warn(
          `[seoImageNaming] rename failed ${relPath} → ${relTo}: ${err.message}`,
        );
        nextLocal.push({ wooId: img.id, localPath: relPath });
        return;
      }
    }

    renames.push({ from: relPath, to: relTo });
    renamedCount += 1;
    nextLocal.push({ wooId: img.id, localPath: relTo });
  });

  // Alt text is independent of the rename — set it even for images with
  // no local file, since it improves the markup either way.
  let altChanged = 0;
  const nextImages = images.map((img, index) => {
    const alt = seoAltText(doc.name, index);
    if (img?.alt === alt) return img;
    altChanged += 1;
    return { ...img, alt };
  });

  return {
    slug,
    localImages: nextLocal,
    images: nextImages,
    renames,
    renamedCount,
    altChanged,
    changed: renamedCount > 0 || altChanged > 0,
  };
}

/**
 * Backfill one company's product images.
 *
 * Only needed for images mirrored BEFORE download-time SEO naming
 * existed (see seoProductImageRel in imageMirror) — anything synced
 * since already arrives correctly named and is skipped here.
 *
 * `limit` caps the batch: the rename itself is cheap, but each one
 * invalidates an image URL already baked into a cached storefront page,
 * so a very large catalogue is gentler spread over a few runs.
 */
export async function renameImagesForCompany(company, { dryRun = false, limit = MAX_PRODUCTS_PER_RUN } = {}) {
  const companyId = company._id;
  // Folder key is the immutable company _id, matching imageMirror's layout.
  const companyKey = String(companyId);

  const products = await MirrorProduct.find({
    companyId,
    isDeleted: { $ne: true },
    'localImages.0': { $exists: true },
  })
    .select('wooId name images localImages')
    .limit(limit)
    .lean();

  let productsTouched = 0;
  let filesRenamed = 0;
  let altsWritten = 0;

  for (const doc of products) {
    let result;
    try {
      result = renameProductImages(companyKey, doc, { dryRun });
    } catch (err) {
      logger.warn(
        `[seoImageRename][${company.slug}] product ${doc.wooId} failed: ${err.message}`,
      );
      continue;
    }
    if (!result.changed) continue;

    productsTouched += 1;
    filesRenamed += result.renamedCount;
    altsWritten += result.altChanged;

    if (dryRun) continue;

    // Persist immediately after the disk rename for this product rather
    // than batching: a crash mid-run then leaves at most ONE product
    // with files moved but paths unwritten, and re-running repairs it.
    try {
      await MirrorProduct.updateOne(
        { _id: doc._id },
        { $set: { localImages: result.localImages, images: result.images } },
      );
    } catch (err) {
      logger.error(
        `[seoImageRename][${company.slug}] product ${doc.wooId} renamed on disk ` +
          `but DB update FAILED — re-run to repair: ${err.message}`,
      );
    }
  }

  return { scanned: products.length, productsTouched, filesRenamed, altsWritten };
}
