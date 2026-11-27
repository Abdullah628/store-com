import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import {
  runMirrorForCompany,
  getMirrorStatus,
  getImageReport,
  ALL_ENTITIES,
} from '../services/mirror/mirrorSync.service.js';
import { invalidateAll } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import {
  queueStatus,
  retryFailed,
  drainCompany,
} from '../services/writeback/writeback.service.js';

// Portal-facing mirror controls: trigger a sync, read sync status,
// toggle whether this company reads from the mirror.

function activeCompany(req) {
  const company = req.company || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return company;
}

// POST /api/mirror/sync   body: { entities?: string[] }
// Kicks off a sync in the background and returns immediately so the
// HTTP request doesn't block on a long pull. The portal polls
// /status to watch progress.
export const triggerSync = asyncHandler(async (req, res) => {
  const company = activeCompany(req);
  const entities = Array.isArray(req.body?.entities)
    ? req.body.entities.filter((e) => ALL_ENTITIES.includes(e))
    : undefined;

  // Re-load the full Mongoose doc (req.company may be lean) so
  // decryptCreds() works inside the sync.
  const fullCompany = await Company.findById(company._id || company.id);
  if (!fullCompany) {
    return res.status(404).json({ error: 'Company not found.' });
  }

  // Fire-and-forget. runMirrorForCompany sets up its own tenant
  // context (mirrorBypass) so it's safe outside this request scope.
  setImmediate(() => {
    runMirrorForCompany(fullCompany, { entities })
      .then(() => {
        // Bust caches so the first post-sync read isn't masked by a
        // stale pre-mirror cache entry.
        invalidateAll();
      })
      .catch((err) =>
        logger.error(`[mirror] manual sync failed: ${err.message}`),
      );
  });

  res.status(202).json({
    ok: true,
    message: 'Sync started. Data will refresh in the background.',
    entities: entities || ALL_ENTITIES,
  });
});

// GET /api/mirror/status
export const syncStatus = asyncHandler(async (req, res) => {
  const company = activeCompany(req);
  const cid = String(company._id || company.id);
  const [items, imageReport] = await Promise.all([
    getMirrorStatus(cid),
    getImageReport(company._id || company.id),
  ]);
  res.json({
    mirrorEnabled: !!company.mirrorEnabled,
    imageSource: company.imageSource || 'server',
    mirrorLastSyncedAt: company.mirrorLastSyncedAt || null,
    wooDisconnected: company.wooDisconnected === true,
    items,
    imageReport,
  });
});

// PUT /api/mirror/enabled  body: { enabled: boolean }
// Flips whether the portal + storefront read this company from the
// DB mirror. Busts caches on flip so the new source is honoured
// immediately.
export const setMirrorEnabled = asyncHandler(async (req, res) => {
  const company = activeCompany(req);
  const enabled = !!req.body?.enabled;
  await Company.updateOne(
    { _id: company._id || company.id },
    { $set: { mirrorEnabled: enabled } },
  );
  invalidateAll();
  res.json({ ok: true, mirrorEnabled: enabled });
});

// PUT /api/mirror/woo-disconnected  body: { disconnected: boolean }
// Master switch for the WooCommerce/WordPress integration. Turning it ON
// makes the company fully standalone (DB mirror is the sole source of truth;
// no live Woo/WP calls, no write-back queue, sync jobs skip it). Guarded so
// it can only be turned on once the mirror has actually been populated —
// otherwise the store would go standalone with no data.
export const setWooDisconnected = asyncHandler(async (req, res) => {
  const company = activeCompany(req);
  const disconnected = !!req.body?.disconnected;

  if (disconnected) {
    // Safety guard: require a populated mirror before cutting Woo. We accept
    // either an explicit mirrorEnabled (the operator already flipped the read
    // cutover) or evidence of a completed sync (mirrorLastSyncedAt set).
    const ready =
      company.mirrorEnabled === true || !!company.mirrorLastSyncedAt;
    if (!ready) {
      return res.status(409).json({
        error:
          'Sync WooCommerce into the mirror first (run a full sync and enable “read from mirror”) before disconnecting. This prevents going standalone with an empty store.',
      });
    }
  }

  // Turning it on implies reading from the mirror — enable that too so the
  // storefront/portal don't try to hit a Woo we no longer talk to.
  const patch = { wooDisconnected: disconnected };
  if (disconnected) patch.mirrorEnabled = true;
  await Company.updateOne({ _id: company._id || company.id }, { $set: patch });
  invalidateAll();
  res.json({
    ok: true,
    wooDisconnected: disconnected,
    mirrorEnabled: disconnected ? true : !!company.mirrorEnabled,
  });
});

// PUT /api/mirror/image-source  body: { source: 'server' | 'wordpress' }
// Chooses where product/category images are served from (our server vs the
// original WordPress URLs). Busts caches so the change is reflected at once.
export const setImageSource = asyncHandler(async (req, res) => {
  const company = activeCompany(req);
  const source = req.body?.source === 'wordpress' ? 'wordpress' : 'server';
  await Company.updateOne(
    { _id: company._id || company.id },
    { $set: { imageSource: source } },
  );
  invalidateAll();
  res.json({ ok: true, imageSource: source });
});

// ── DB-first write-back queue controls ───────────────────────────────────

// GET /api/mirror/writeback/status — pending/failed counts for the panel.
export const writebackStatus = asyncHandler(async (req, res) => {
  activeCompany(req); // ensures tenant context
  const status = await queueStatus();
  res.json(status);
});

// POST /api/mirror/writeback/retry — re-queue all failed writeback jobs.
export const writebackRetry = asyncHandler(async (req, res) => {
  activeCompany(req);
  const result = await retryFailed();
  // Kick a drain right away so the retried jobs don't wait for the cron.
  drainCompany().catch((err) =>
    logger.warn(`[mirror] manual drain after retry failed: ${err.message}`),
  );
  res.json({ ok: true, ...result });
});

// POST /api/mirror/writeback/drain — force a drain now (push queue to Woo).
export const writebackDrain = asyncHandler(async (req, res) => {
  activeCompany(req);
  const result = await drainCompany();
  res.json({ ok: true, ...result });
});
