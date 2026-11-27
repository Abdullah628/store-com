import pLimit from 'p-limit';
import {
  fetchAllProducts,
  fetchProductVariations,
  fetchAllCategories,
  fetchAllTags,
  fetchAllOrders,
  fetchReviewsForProduct,
} from '../woo.service.js';
import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { MirrorCategory } from '../../models/mirrorCategory.model.js';
import { MirrorTag } from '../../models/mirrorTag.model.js';
import { MirrorOrder } from '../../models/mirrorOrder.model.js';
import { MirrorReview } from '../../models/mirrorReview.model.js';
import { getActiveCompany, getActiveCompanyId } from '../../utils/tenantContext.js';
import { config } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import path from 'node:path';
import {
  downloadImage,
  seoProductImageRel,
  localImageExists,
  categoryImageRel,
} from './imageMirror.service.js';
import { dispatchRestockNotifications } from '../restockNotify.service.js';

// Write side of the mirror. MUST run inside
// runWithTenant({ ..., mirrorBypass: true }) so the woo.service
// fetch* calls below hit LIVE WooCommerce, not the mirror.
//
// Each sync function does a FULL pull then a tombstone reconcile:
// any local wooId no longer present in WC is marked isDeleted (we
// never hard-delete, so orphaned references in orders/SEO still
// resolve). Returns { inserted, updated, deleted, images }.

function normalizePhone(p) {
  const digits = String(p || '').replace(/\D/g, '');
  return digits.slice(-11);
}

async function downloadProductImages(slug, product, prevLocalImages = []) {
  if (config.mirror.skipImages) return [];
  const images = product.images || [];
  if (!images.length) return [];

  // Paths we already hold for this product. The SEO rename job
  // (scripts/renameProductImagesSeo) renames these files away from the
  // legacy numeric `<wooImageId>.<ext>` name, so WITHOUT this map a sync
  // find the numeric path missing, re-download, and silently undo the
  // rename — churning image URLs Google has already indexed.
  const prevByWooId = new Map();
  for (const li of prevLocalImages) {
    if (li?.wooId != null && li?.localPath) prevByWooId.set(li.wooId, li.localPath);
  }

  // Assign every filename SYNCHRONOUSLY, before any download starts.
  // uniqueSeoFileName checks the disk and the `claimed` set, so naming
  // concurrently would let two images race to the same name.
  const claimed = new Set();
  const plan = [];
  images.forEach((img, index) => {
    if (!img?.src) return;
    // Keep whatever name the file already has, as long as it is really
    // on disk — that preserves names the migration script assigned and
    // avoids re-downloading anything.
    const prev = prevByWooId.get(img.id);
    if (prev && localImageExists(slug, prev)) {
      claimed.add(path.basename(prev));
      plan.push({ img, rel: prev, alreadyLocal: true });
      return;
    }
    const rel = seoProductImageRel(
      slug,
      {
        productId: product.id,
        productName: product.name,
        imageUrl: img.src,
        index,
      },
      claimed,
    );
    claimed.add(path.basename(rel));
    plan.push({ img, rel, alreadyLocal: false });
  });

  const limit = pLimit(config.mirror.concurrency);
  const results = await Promise.all(
    plan.map((entry) =>
      limit(async () => {
        if (entry.alreadyLocal) {
          return { wooId: entry.img.id, localPath: entry.rel };
        }
        const ok = await downloadImage(slug, entry.img.src, entry.rel);
        return ok ? { wooId: entry.img.id, localPath: entry.rel } : null;
      }),
    ),
  );
  return results.filter(Boolean);
}

export async function syncProducts() {
  const companyId = getActiveCompanyId();
  const company = getActiveCompany();
  // Folder key is the immutable company _id, NOT the slug (which can change).
  const slug = String(companyId);
  const products = await fetchAllProducts(); // live (mirrorBypass)
  const seen = new Set();
  let inserted = 0;
  let updated = 0;
  let skippedDirty = 0; // docs left untouched because pendingWriteback (our value wins)
  let images = 0;
  // Products that flipped out-of-stock → in-stock this sync. We email
  // waiting customers after the loop so the sync isn't blocked on SMTP.
  const restocked = [];

  for (const p of products) {
    seen.add(p.id);

    // Detect a restock: was the prior mirror copy out of stock?
    const prevDoc = await MirrorProduct.findOne({ companyId, wooId: p.id })
      .select('stock_status localImages')
      .lean();
    const prevStatus = prevDoc?.stock_status;
    if (prevStatus === 'outofstock' && p.stock_status === 'instock') {
      restocked.push({
        productId: p.id,
        productSlug: p.slug,
        productName: p.name,
      });
    }

    // Pull variations for variable products and embed them.
    let variations = [];
    if (p.type === 'variable' && Array.isArray(p.variations) && p.variations.length) {
      try {
        const raw = await fetchProductVariations(p.id);
        variations = (raw || []).map((v) => ({
          id: v.id,
          sku: v.sku,
          price: v.price,
          regular_price: v.regular_price,
          sale_price: v.sale_price,
          on_sale: v.on_sale,
          stock_status: v.stock_status,
          stock_quantity: v.stock_quantity == null ? null : Number(v.stock_quantity),
          image: v.image || null,
          attributes: v.attributes || [],
        }));
      } catch (err) {
        logger.warn(`[mirrorWoo][${slug}] variations ${p.id} failed: ${err.message}`);
      }
    }

    const localImages = await downloadProductImages(slug, p, prevDoc?.localImages);
    images += localImages.length;

    const doc = {
      companyId,
      wooId: p.id,
      name: p.name,
      slug: p.slug,
      permalink: p.permalink,
      sku: p.sku,
      type: p.type,
      status: p.status,
      catalog_visibility: p.catalog_visibility,
      password: p.password || '',
      price: p.price,
      regular_price: p.regular_price,
      sale_price: p.sale_price,
      on_sale: p.on_sale,
      price_html: p.price_html,
      stock_status: p.stock_status,
      stock_quantity: p.stock_quantity == null ? null : Number(p.stock_quantity),
      manage_stock: p.manage_stock,
      description: p.description,
      short_description: p.short_description,
      images: p.images || [],
      localImages,
      categories: p.categories || [],
      tags: p.tags || [],
      attributes: p.attributes || [],
      variationIds: Array.isArray(p.variations) ? p.variations : [],
      variations,
      average_rating: p.average_rating,
      rating_count: Number(p.rating_count) || 0,
      weight: p.weight,
      dimensions: p.dimensions || null,
      meta_data: p.meta_data || [],
      date_created_gmt: p.date_created_gmt || p.date_created || '',
      date_modified_gmt: p.date_modified_gmt || p.date_modified || '',
      isDeleted: false,
      lastSyncedAt: new Date(),
    };

    // "Our DB wins": if this product has an un-pushed local change
    // (pendingWriteback), do NOT let the read-sync overwrite it with the
    // (older) Woo value — the write-back worker is about to push OUR value
    // to Woo. We must NOT upsert in that case either (a plain upsert with a
    // pendingWriteback filter would try to insert a duplicate {companyId,
    // wooId} and violate the unique index). So: try a clean-only update
    // first; only when nothing existed at all do we insert.
    const upd = await MirrorProduct.updateOne(
      { companyId, wooId: p.id, pendingWriteback: { $ne: true } },
      { $set: doc },
    );
    if (upd.matchedCount) {
      updated++;
    } else {
      // Nothing matched — either the doc doesn't exist yet, or it exists but
      // is dirty. Distinguish so we don't insert a duplicate.
      const exists = await MirrorProduct.exists({ companyId, wooId: p.id });
      if (exists) {
        skippedDirty++; // dirty doc, left untouched (our value wins)
      } else {
        await MirrorProduct.create(doc);
        inserted++;
      }
    }
  }

  // Tombstone reconcile.
  const deleted = await tombstone(MirrorProduct, companyId, seen);

  // Fire back-in-stock emails for anything that came back this run.
  if (restocked.length && company) {
    for (const r of restocked) {
      try {
        await dispatchRestockNotifications(company, r);
      } catch (err) {
        logger.warn(`[mirrorWoo][${slug}] restock notify failed: ${err.message}`);
      }
    }
  }

  if (skippedDirty) {
    logger.info(
      `[mirrorWoo][${slug}] read-sync skipped ${skippedDirty} product(s) with pending local writes (our DB wins)`,
    );
  }
  return {
    inserted,
    updated,
    deleted,
    images,
    skippedDirty,
    restocked: restocked.length,
  };
}

export async function syncCategories() {
  const companyId = getActiveCompanyId();
  // Folder key is the immutable company _id, not the slug.
  const slug = String(companyId);
  const cats = await fetchAllCategories();
  const seen = new Set();
  let inserted = 0;
  let updated = 0;
  let images = 0;

  for (const c of cats) {
    seen.add(c.id);
    let localImage = '';
    if (!config.mirror.skipImages && c.image?.src) {
      const rel = categoryImageRel(c.id, c.image.src);
      const ok = await downloadImage(slug, c.image.src, rel);
      if (ok) {
        localImage = rel;
        images++;
      }
    }
    const res = await MirrorCategory.updateOne(
      { companyId, wooId: c.id },
      {
        $set: {
          companyId,
          wooId: c.id,
          name: c.name,
          slug: c.slug,
          parent: c.parent || 0,
          description: c.description || '',
          count: Number(c.count) || 0,
          image: c.image || null,
          localImage,
          isDeleted: false,
          lastSyncedAt: new Date(),
        },
      },
      { upsert: true },
    );
    if (res.upsertedCount) inserted++;
    else updated++;
  }
  const deleted = await tombstone(MirrorCategory, companyId, seen);
  return { inserted, updated, deleted, images };
}

export async function syncTags() {
  const companyId = getActiveCompanyId();
  const tags = await fetchAllTags();
  const seen = new Set();
  let inserted = 0;
  let updated = 0;
  for (const t of tags) {
    seen.add(t.id);
    const res = await MirrorTag.updateOne(
      { companyId, wooId: t.id },
      {
        $set: {
          companyId,
          wooId: t.id,
          name: t.name,
          slug: t.slug,
          count: Number(t.count) || 0,
          isDeleted: false,
          lastSyncedAt: new Date(),
        },
      },
      { upsert: true },
    );
    if (res.upsertedCount) inserted++;
    else updated++;
  }
  const deleted = await tombstone(MirrorTag, companyId, seen);
  return { inserted, updated, deleted, images: 0 };
}

export async function syncOrders({ startDate } = {}) {
  const companyId = getActiveCompanyId();
  // Default lookback: 180 days for a manual/scheduled run. Full
  // backfill can pass an early startDate.
  const since =
    startDate || new Date(Date.now() - 180 * 86400_000).toISOString();
  const orders = await fetchAllOrders({ startDate: since });
  let inserted = 0;
  let updated = 0;
  let skippedDirty = 0; // orders left untouched because pendingWriteback

  for (const o of orders) {
    // Extract Pathao consignment id from meta if present (denormalize).
    let consignmentId = '';
    for (const m of o.meta_data || []) {
      if (typeof m?.key === 'string' && /consignment|pathao/i.test(m.key) && m.value) {
        const v = String(m.value).trim();
        if (/^[A-Z0-9]{6,24}$/i.test(v)) {
          consignmentId = v;
          break;
        }
      }
    }
    const archived = (o.meta_data || []).some(
      (m) => m?.key === '_brainybox_archived' && (m.value === '1' || m.value === 'yes' || m.value === true),
    );
    const set = {
      companyId,
      wooId: o.id,
      number: o.number,
      status: o.status,
      currency: o.currency,
      total: o.total,
      date_created_gmt: o.date_created_gmt || o.date_created || '',
      date_modified_gmt: o.date_modified_gmt || o.date_modified || '',
      billing: o.billing || {},
      shipping: o.shipping || {},
      billingPhoneKey: normalizePhone(o.billing?.phone),
      line_items: o.line_items || [],
      // Delivery charge — keep the shipping lines + roll-up so it shows on
      // the invoice / emails / order modal after the DB cutover.
      shipping_lines: o.shipping_lines || [],
      shipping_total: o.shipping_total ?? '',
      // Woo's own copy of the discount (our negative fee line, or a native
      // coupon). discount_total/coupon_code are deliberately NOT synced
      // (see mirrorOrder.model.js) — these are the Woo-side record of it.
      fee_lines: o.fee_lines || [],
      coupon_lines: o.coupon_lines || [],
      meta_data: o.meta_data || [],
      pathaoConsignmentId: consignmentId,
      archived,
      createdVia: o.created_via,
      isDeleted: false,
      lastSyncedAt: new Date(),
    };
    // "Our DB wins": skip orders with un-pushed local changes so the
    // read-sync can't revert a status/meta change we're about to push.
    const upd = await MirrorOrder.updateOne(
      { companyId, wooId: o.id, pendingWriteback: { $ne: true } },
      { $set: set },
    );
    if (upd.matchedCount) {
      updated++;
    } else {
      const exists = await MirrorOrder.exists({ companyId, wooId: o.id });
      if (exists) {
        skippedDirty++;
      } else {
        await MirrorOrder.create(set);
        inserted++;
      }
    }
  }
  if (skippedDirty) {
    logger.info(
      `[mirrorWoo] read-sync skipped ${skippedDirty} order(s) with pending local writes (our DB wins)`,
    );
  }
  // Orders are not tombstoned on incremental (we only fetched a
  // window); a full reconcile would need the whole history.
  return { inserted, updated, deleted: 0, images: 0, skippedDirty };
}

export async function syncReviews() {
  const companyId = getActiveCompanyId();
  // Reviews are fetched per-product; pull for every mirrored product.
  const products = await MirrorProduct.find({
    companyId,
    isDeleted: { $ne: true },
  })
    .select('wooId rating_count')
    .lean();
  let inserted = 0;
  let updated = 0;
  const limit = pLimit(config.mirror.concurrency);

  await Promise.all(
    products
      .filter((p) => Number(p.rating_count) > 0)
      .map((p) =>
        limit(async () => {
          let reviews = [];
          try {
            reviews = await fetchReviewsForProduct(p.wooId);
          } catch {
            return;
          }
          for (const r of reviews) {
            const res = await MirrorReview.updateOne(
              { companyId, wooId: r.id },
              {
                $set: {
                  companyId,
                  wooId: r.id,
                  product_id: r.product_id,
                  reviewer: r.reviewer,
                  rating: Number(r.rating) || 0,
                  review: r.review,
                  date_created_gmt: r.date_created_gmt || r.date_created || '',
                  verified: !!r.verified,
                  reviewer_avatar_urls: r.reviewer_avatar_urls || {},
                  status: r.status || 'approved',
                  isDeleted: false,
                  lastSyncedAt: new Date(),
                },
              },
              { upsert: true },
            );
            if (res.upsertedCount) inserted++;
            else updated++;
          }
        }),
      ),
  );
  return { inserted, updated, deleted: 0, images: 0 };
}

// Mark any local doc whose wooId wasn't seen in this full pull as
// deleted. Returns the number tombstoned.
async function tombstone(Model, companyId, seenSet) {
  const res = await Model.updateMany(
    { companyId, wooId: { $nin: [...seenSet] }, isDeleted: { $ne: true } },
    { $set: { isDeleted: true, lastSyncedAt: new Date() } },
  );
  return res.modifiedCount || 0;
}
