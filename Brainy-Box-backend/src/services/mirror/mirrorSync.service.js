import { Company } from '../../models/company.model.js';
import { SyncState } from '../../models/syncState.model.js';
import { runWithTenant } from '../../utils/tenantContext.js';
import { logger } from '../../utils/logger.js';
import { ensureStorageFolder } from './imageMirror.service.js';
import * as woo from './mirrorWoo.service.js';
import * as pathao from './mirrorPathao.service.js';

// Orchestrates a full per-company mirror run. Runs inside
// runWithTenant({ ..., mirrorBypass: true }) so every woo/pathao
// fetch* call inside the sync hits LIVE upstream, never the mirror.
//
// Each entity sync is guarded by a SyncState advisory lock so two
// triggers (cron + manual + webhook) can't run the same entity for
// the same company concurrently. Failures are caught per-entity,
// recorded on SyncState, and don't abort the rest of the run.

const ENTITY_RUNNERS = {
  'woo:products': (opts) => woo.syncProducts(opts),
  'woo:categories': (opts) => woo.syncCategories(opts),
  'woo:tags': (opts) => woo.syncTags(opts),
  'woo:orders': (opts) => woo.syncOrders(opts),
  'woo:reviews': (opts) => woo.syncReviews(opts),
  'pathao:consignments': (opts) => pathao.syncConsignments(opts),
  'pathao:refdata': (opts) => pathao.syncRefData(opts),
};

export const ALL_ENTITIES = Object.keys(ENTITY_RUNNERS);

// Default order: categories + tags first (products reference them),
// then products, then reviews (need products), then orders, then
// pathao.
const DEFAULT_ORDER = [
  'woo:categories',
  'woo:tags',
  'woo:products',
  'woo:reviews',
  'woo:orders',
  'pathao:consignments',
  'pathao:refdata',
];

const LOCK_TTL_MS = 15 * 60_000; // a lock older than this is stale

// Try to claim the lock for one entity. Returns true if claimed.
async function acquireLock(companyId, syncType) {
  const staleBefore = new Date(Date.now() - LOCK_TTL_MS);
  const res = await SyncState.findOneAndUpdate(
    {
      companyId,
      syncType,
      $or: [{ lockedAt: null }, { lockedAt: { $lt: staleBefore } }],
    },
    { $set: { lockedAt: new Date(), status: 'running' } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).catch(() => null);
  // If the doc exists but was already locked (not stale), the filter
  // won't match and findOneAndUpdate returns null on a non-upsert.
  // Upsert can throw a duplicate-key error when racing — treat as
  // "couldn't acquire".
  return !!res && !!res.lockedAt;
}

async function releaseLock(companyId, syncType, patch) {
  await SyncState.updateOne(
    { companyId, syncType },
    { $set: { lockedAt: null, ...patch } },
  ).catch(() => {});
}

async function runEntity(company, syncType, opts) {
  const companyId = String(company._id);
  const claimed = await acquireLock(companyId, syncType);
  if (!claimed) {
    return { skipped: true, reason: 'locked' };
  }
  const t0 = Date.now();
  try {
    const runner = ENTITY_RUNNERS[syncType];
    const counts = await runner(opts || {});
    await releaseLock(companyId, syncType, {
      status: 'idle',
      lastError: '',
      attempts: 0,
      lastIncrementalAt: new Date(),
      lastRunMs: Date.now() - t0,
      counts,
    });
    return counts;
  } catch (err) {
    logger.warn(`[mirror][${company.slug}] ${syncType} failed: ${err.message}`);
    await SyncState.updateOne(
      { companyId, syncType },
      {
        $set: { lockedAt: null, status: 'error', lastError: err.message, lastRunMs: Date.now() - t0 },
        $inc: { attempts: 1 },
      },
    ).catch(() => {});
    return { error: err.message };
  }
}

// Run a full mirror sync for ONE company. `entities` lets a webhook
// scope the run to a single source (e.g. ['woo:products']).
export async function runMirrorForCompany(company, { entities } = {}) {
  const order = entities
    ? DEFAULT_ORDER.filter((e) => entities.includes(e))
    : DEFAULT_ORDER;

  return runWithTenant(
    { company, companyId: String(company._id), mirrorBypass: true },
    async () => {
      ensureStorageFolder(String(company._id));
      const summary = {};
      for (const syncType of order) {
        summary[syncType] = await runEntity(company, syncType);
      }
      await Company.updateOne(
        { _id: company._id },
        { $set: { mirrorLastSyncedAt: new Date() } },
      ).catch(() => {});
      return summary;
    },
  );
}

// Run for every active company that has WooCommerce configured. Used
// by the scheduled cron. Companies are processed sequentially to
// avoid a thundering herd against WC/Pathao.
export async function runMirrorForAllCompanies({ entities } = {}) {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    if (!company.wooUrl) continue; // nothing to mirror
    // Fully disconnected → no live Woo to pull from; the DB is authoritative.
    if (company.wooDisconnected === true) continue;
    try {
      const t0 = Date.now();
      const summary = await runMirrorForCompany(company, { entities });
      const total = Object.values(summary).reduce(
        (acc, c) => acc + ((c?.inserted || 0) + (c?.updated || 0)),
        0,
      );
      logger.info(
        `[cron][${company.slug}] mirror · ${total} rows · ${Date.now() - t0}ms`,
      );
    } catch (err) {
      logger.warn(`[cron][${company.slug}] mirror failed: ${err.message}`);
    }
  }
}

// Read the SyncState rows for a company (portal status panel).
export async function getMirrorStatus(companyId) {
  const rows = await SyncState.find({ companyId }).lean();
  return rows.map((r) => ({
    syncType: r.syncType,
    status: r.status,
    lastIncrementalAt: r.lastIncrementalAt,
    lastFullSyncAt: r.lastFullSyncAt,
    lastError: r.lastError,
    counts: r.counts,
    lastRunMs: r.lastRunMs,
    lockedAt: r.lockedAt,
  }));
}

// Image-download report for the portal panel: how many products/categories
// exist, how many have their images downloaded to our server, and the total
// image file count. Drives the "115/117 products have local images" line.
export async function getImageReport(companyId) {
  const { MirrorProduct } = await import('../../models/mirrorProduct.model.js');
  const { MirrorCategory } = await import(
    '../../models/mirrorCategory.model.js'
  );
  const liveFilter = { companyId, isDeleted: { $ne: true } };

  const [
    products,
    productsWithImages, // products that HAVE at least one WC image
    productsWithLocal, // products whose images are downloaded locally
    categories,
    categoriesWithLocal,
  ] = await Promise.all([
    MirrorProduct.countDocuments(liveFilter),
    MirrorProduct.countDocuments({ ...liveFilter, 'images.0': { $exists: true } }),
    MirrorProduct.countDocuments({
      ...liveFilter,
      'localImages.0': { $exists: true },
    }),
    MirrorCategory.countDocuments(liveFilter),
    MirrorCategory.countDocuments({
      ...liveFilter,
      localImage: { $nin: [null, ''] },
    }),
  ]);

  // Total downloaded image files across all products (sum of localImages len).
  const agg = await MirrorProduct.aggregate([
    { $match: liveFilter },
    { $project: { n: { $size: { $ifNull: ['$localImages', []] } } } },
    { $group: { _id: null, total: { $sum: '$n' } } },
  ]);
  const totalImageFiles = agg[0]?.total || 0;

  return {
    products,
    productsWithImages,
    productsWithLocal,
    productsMissingLocal: Math.max(0, productsWithImages - productsWithLocal),
    categories,
    categoriesWithLocal,
    totalImageFiles,
    // Overall completeness — % of image-bearing products fully downloaded.
    complete:
      productsWithImages === 0
        ? true
        : productsWithLocal >= productsWithImages,
  };
}
