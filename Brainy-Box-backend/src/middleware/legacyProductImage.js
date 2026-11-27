import path from 'node:path';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import { logger } from '../utils/logger.js';

/**
 * Resolve legacy numeric product-image URLs to their current SEO name.
 *
 * The SEO rename (scripts/renameProductImagesSeo) moved every mirrored
 * product image from `products/<wooProductId>/<wooImageId>.<ext>` to a
 * product-name-based filename, and updated `localImages[].localPath` —
 * the single source of truth the STOREFRONT reads through.
 *
 * But the storefront is not the only thing holding those URLs. An order
 * snapshots `line_items[].image.src` at purchase time, and that snapshot
 * is what order-confirmation emails render (templateVars.js,
 * customerOrderConfirmation.service.js). Those are historical records of
 * what was sold — rewriting them would be falsifying the record, and it
 * would still miss emails already delivered, pages Google has indexed,
 * and image URLs a merchant pasted into an email template by hand.
 *
 * So instead of chasing every reference, we keep the OLD URLS WORKING.
 * No stored rename map is needed: the legacy path encodes both ids, so
 * the current filename is a direct lookup —
 *
 *   /api/uploads/<companyId>/products/<wooProductId>/<wooImageId>.png
 *                             │                      └─ localImages[].wooId
 *                             └─ MirrorProduct.wooId
 *
 * Mounted AFTER express.static (so live files are served directly, with
 * zero DB cost) and BEFORE the authenticated API router — which is what
 * was turning these misses into a confusing `401 Auth required`.
 */

// Resolutions are cached because a product page requests several images
// at once and a listing many more. Small and TTL'd: the mapping only
// changes when a rename runs, and a stale entry self-corrects within a
// few minutes. Safe as an in-process Map because the API runs as ONE
// PM2 fork-mode process (13 node-cron jobs make clustering unsafe).
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 5000;
const cache = new Map(); // "companyId/productId/imageId" -> { path, at }

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  return hit.path;
}

function cacheSet(key, value) {
  if (cache.size >= CACHE_MAX) {
    // Cheap eviction — drop the oldest insertion.
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { path: value, at: Date.now() });
}

/** Drop cached resolutions — call after a rename run. */
export function clearLegacyImageCache() {
  cache.clear();
}

// `<companyId>/products/<wooProductId>/<file>` under the /api/uploads mount.
const LEGACY_PATH = /^\/([A-Za-z0-9_-]{1,64})\/products\/(\d+)\/([^/]+)$/;

export function legacyProductImageRedirect() {
  return async function legacyProductImage(req, res, next) {
    // Only GET/HEAD for an image that express.static could not serve.
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    const m = LEGACY_PATH.exec(req.path);
    if (!m) return next();

    const [, companyKey, productId, file] = m;
    const stem = path.basename(file, path.extname(file));
    // ONLY legacy numeric names. An SEO-named file that 404s is a real
    // missing file, and should not cost a database lookup on every hit.
    if (!/^\d+$/.test(stem)) return next();

    const key = `${companyKey}/${productId}/${stem}`;
    const cached = cacheGet(key);
    if (cached !== undefined) {
      if (cached === null) return next(); // known-missing
      return res.redirect(301, `/api/uploads/${companyKey}/${cached}`);
    }

    try {
      const doc = await MirrorProduct.findOne({
        companyId: companyKey,
        wooId: Number(productId),
      })
        .select('localImages')
        .lean();

      const current = (doc?.localImages || []).find(
        (li) => Number(li?.wooId) === Number(stem),
      )?.localPath;

      if (!current) {
        cacheSet(key, null);
        return next();
      }

      cacheSet(key, current);
      // 301 so crawlers and email-image proxies learn the new URL rather
      // than re-resolving it on every open.
      return res.redirect(301, `/api/uploads/${companyKey}/${current}`);
    } catch (err) {
      logger.warn(`[legacyProductImage] lookup failed for ${key}: ${err.message}`);
      return next();
    }
  };
}
