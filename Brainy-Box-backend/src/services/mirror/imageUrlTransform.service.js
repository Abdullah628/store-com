import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../config/env.js';
import { getActiveCompany } from '../../utils/tenantContext.js';
import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { absoluteAssetUrl } from '../templateVars.js';

// Storage root on disk (mirrors imageMirror.service's STORAGE_ROOT). A local
// image URL is only emitted when the file actually exists — otherwise the
// URL would 404 (e.g. the image was never downloaded before Woo/WP was
// disconnected). Falling back to the original src is handled by the callers.
const DISK_ROOT = path.isAbsolute(config.storage?.root || 'uploads')
  ? config.storage.root
  : path.join(process.cwd(), config.storage?.root || 'uploads');

// True when <slug>/<relPath> exists on disk. Cheap fs.existsSync; results are
// stable per file so the ~60s-cached product list amortizes the cost.
function localFileExists(slug, relPath) {
  try {
    return fs.existsSync(path.join(DISK_ROOT, slug, relPath));
  } catch {
    return false;
  }
}

// Single chokepoint that rewrites a mirrored image's origin URL to the
// local /api/uploads/<slug>/<relPath> path. EVERY read seam that emits
// image URLs (storefront publicProductShape, order line-item images,
// SEO ogImage, Pathao POD) routes through here so the behaviour is
// consistent and reversible.
//
// Whether we rewrite is governed by the active company's `imageSource`:
//   · 'server'    → serve our downloaded copy (/api/uploads/…)
//   · 'wordpress' → leave the original WooCommerce URL untouched
// Default is 'server'. Graceful fallback: even in 'server' mode, if the
// local file hasn't been downloaded yet (relPath missing) we return the
// ORIGINAL WC/Pathao URL so nothing 404s during an initial backfill.

// True when images should be served from our server for the current tenant.
function serveFromServer() {
  const src = getActiveCompany()?.imageSource;
  // Default to 'server' when unset (mirror's own copies).
  return src !== 'wordpress';
}

function localUrl(slug, relPath) {
  // Relative path so it works on any host the storefront/portal is
  // served from (Nginx proxies /api to the backend). Callers that
  // need an absolute URL (emails) can prefix config.publicUrl.
  return `/api/uploads/${slug}/${relPath}`;
}

export function absoluteLocalUrl(slug, relPath) {
  return `${config.publicUrl}/api/uploads/${slug}/${relPath}`;
}

// Build a lookup from a mirror product's localImages[] array:
//   wooImageId -> relPath
function localImageMap(localImages) {
  const map = new Map();
  for (const li of localImages || []) {
    if (li?.wooId != null && li?.localPath) map.set(li.wooId, li.localPath);
  }
  return map;
}

// Rewrite the images[] of a reshaped product (WC shape) to local URLs
// where available. Mutates a shallow copy and returns it.
export function rewriteProductImages(slug, product, localImages) {
  if (!product?.images?.length) return product;
  // 'wordpress' mode: leave every image on its original WooCommerce URL.
  if (!serveFromServer()) return product;
  const map = localImageMap(localImages);
  const images = product.images.map((img) => {
    const rel = map.get(img.id);
    // Only serve the local copy when it's actually on disk; else keep the
    // image's existing src (a locally-uploaded /api/uploads URL, or the
    // original WC URL). Prevents broken thumbnails from a missing download.
    return rel && localFileExists(slug, rel)
      ? { ...img, src: localUrl(slug, rel) }
      : img;
  });
  return { ...product, images };
}

// Rewrite a single category image.
export function rewriteCategoryImage(slug, category, localImage) {
  if (!category?.image?.src || !localImage) return category;
  if (!serveFromServer()) return category;
  return {
    ...category,
    image: { ...category.image, src: localUrl(slug, localImage) },
  };
}

// Rewrite a variation image.
export function rewriteVariationImage(slug, variation, localImage) {
  if (!variation?.image?.src || !localImage) return variation;
  if (!serveFromServer()) return variation;
  return {
    ...variation,
    image: { ...variation.image, src: localUrl(slug, localImage) },
  };
}

// Rewrite an ORDER's line-item images to the mirrored, locally-hosted copy
// (/api/uploads/<slug>/products/…). Orders captured while Woo/WP was
// connected stored the original WordPress image URL (e.g.
// https://…hostingersite.com/wp-content/uploads/…). Once WP is disconnected
// those URLs are dead, so every order view — the storefront account page AND
// all order emails — must swap them for our server copy. Mirrors the
// storefront's enrichItemImages(): look each product up in the mirror by
// wooId and take its current local main-image URL.
//
// Leaves a line item untouched when it's already a local /api/uploads URL or
// when we have no downloaded copy (keeps whatever it had rather than blanking
// it). Async (DB lookup) — call before building email vars. Never throws:
// an image lookup must not break a send.
export async function rewriteOrderLineItemImages(companyId, order) {
  const items = Array.isArray(order?.line_items) ? order.line_items : [];
  if (!companyId || items.length === 0) return order;
  const ids = [
    ...new Set(items.map((li) => Number(li.product_id)).filter(Boolean)),
  ];
  if (ids.length === 0) return order;
  let products;
  try {
    products = await MirrorProduct.find({
      companyId,
      wooId: { $in: ids },
      isDeleted: { $ne: true },
    })
      .select('wooId slug images localImages')
      .lean();
  } catch {
    return order;
  }
  const srcById = new Map();
  for (const p of products) {
    const rw = rewriteProductImages(p.slug, p, p.localImages);
    const src = rw?.images?.[0]?.src || '';
    if (!src) continue;
    // rewriteProductImages returns a relative /api/uploads/... path (right
    // for the portal, which resolves it client-side against its own API
    // origin). An email has no page origin to resolve against, so it needs
    // the full absolute URL — same reasoning as absolutizeUploads() in
    // publicStorefront.controller.js for next/image without a same-origin
    // /api proxy. absoluteAssetUrl leaves already-external URLs untouched
    // (original WC/Pathao src, or 'wordpress' imageSource mode).
    srcById.set(Number(p.wooId), absoluteAssetUrl(src));
  }
  if (srcById.size === 0) return order;
  const line_items = items.map((li) => {
    const current = li.image?.src || '';
    if (current.includes('/api/uploads/')) return li; // already local
    const fresh = srcById.get(Number(li.product_id));
    if (!fresh) return li; // no local copy on disk — keep what we have
    return { ...li, image: { ...(li.image || {}), src: fresh } };
  });
  return { ...order, line_items };
}
