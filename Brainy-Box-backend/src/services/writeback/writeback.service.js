import { WooWriteback } from '../../models/wooWriteback.model.js';
import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { MirrorOrder } from '../../models/mirrorOrder.model.js';
import { MirrorReview } from '../../models/mirrorReview.model.js';
import {
  pingWoo,
  updateProduct,
  createProduct,
  deleteProduct,
  createCategory,
  createTag,
  createProductReview,
  updateProductReview,
  deleteProductReview,
} from '../woo.service.js';
import {
  getActiveCompanyId,
  getActiveCompany,
  runWithTenant,
  wooDisconnected,
} from '../../utils/tenantContext.js';
import { Company } from '../../models/company.model.js';
import { logger } from '../../utils/logger.js';
import { config } from '../../config/env.js';

// ── DB-first write-back engine ───────────────────────────────────────────
//
// Callers write our Mongo mirror first, then call `enqueue(...)` here. The
// worker (jobs/wooWritebackJob.js) drains the queue → pushes to Woo. This
// module owns:
//   · enqueue()      — add a change to the queue (with coalescing)
//   · drainCompany() — push all due jobs for one company to Woo, in order,
//                      gated on Woo being reachable, with backoff on failure
//   · id backfill    — after a `create`, patch the mirror doc + dependent
//                      queued jobs with the new Woo id (dependency ordering)
//   · flag clear     — clear the mirror doc's pendingWriteback once its queue
//                      is empty (so the read-sync may resume touching it)

const MAX_ATTEMPTS = 12; // after this many tries a job is parked as `failed`
const BATCH_SIZE = 50; // jobs drained per company per tick

// Whether write-back is active for the CURRENT tenant. Same gate as the read
// cutover: master switch on + this company opted in. When off, callers push
// straight to Woo (legacy behavior) and never enqueue.
export function writebackActive() {
  // Disconnected → always take the DB-first path (writes land in Mongo; the
  // enqueue step then no-ops so nothing is pushed to Woo).
  if (wooDisconnected()) return true;
  if (!config.mirror?.readFromDb) return false;
  return !!getActiveCompany()?.mirrorEnabled;
}

// Exponential backoff with a ceiling. attempt 1 → ~30s, 2 → 1m, 3 → 2m …
// capped at 30m so a persistently-down Woo is retried twice an hour.
function backoffMs(attempts) {
  const base = 30_000; // 30s
  const ms = base * 2 ** Math.max(0, attempts - 1);
  return Math.min(ms, 30 * 60_000);
}

/**
 * Enqueue a change for later push to Woo.
 *
 * @param {object} p
 * @param {string} p.entity   product|order|stock|review|category|tag|media
 * @param {string} p.op       create|update|delete
 * @param {number|null} p.wooId    target Woo id (null for creates w/o one yet)
 * @param {string} p.localRef  mirror doc _id (string) this change belongs to
 * @param {object} p.payload   WC REST body to send
 * @param {string} [p.dedupeKey]  coalescing key (merges onto a pending job)
 * @param {string} [p.source]     audit label
 */
export async function enqueue({
  entity,
  op,
  wooId = null,
  localRef = '',
  payload = null,
  dedupeKey = '',
  source = '',
}) {
  const companyId = getActiveCompanyId();
  if (!companyId) {
    throw new Error('[writeback] no active company — cannot enqueue');
  }

  // Fully disconnected → drop the Woo queue entirely. The DB mirror write
  // has already happened (callers write Mongo BEFORE enqueuing), so skipping
  // here means the change lives only in our DB — exactly standalone mode.
  // Clear the doc's pendingWriteback flag so nothing stays half-queued.
  if (wooDisconnected()) {
    if (localRef) {
      const Model = entity === 'order' ? MirrorOrder : MirrorProduct;
      await Model.updateOne(
        { _id: localRef },
        { $set: { pendingWriteback: false } },
      ).catch(() => {});
    }
    return null;
  }

  // Coalesce: if there's already a queued job with the same dedupeKey, merge
  // this payload onto it rather than stacking a new one. Keeps a burst of
  // rapid edits (e.g. stock +1 five times) to a single push of the final
  // state.
  if (dedupeKey) {
    const existing = await WooWriteback.findOne({
      companyId,
      dedupeKey,
      status: 'queued',
    }).sort({ createdAt: -1 });
    if (existing) {
      existing.payload = { ...(existing.payload || {}), ...(payload || {}) };
      // A later edit may now know the wooId a create will produce.
      if (wooId != null && existing.wooId == null) existing.wooId = wooId;
      existing.runAt = new Date(); // ready immediately
      await existing.save();
      return existing;
    }
  }

  return WooWriteback.create({
    companyId,
    entity,
    op,
    wooId,
    localRef,
    payload,
    dedupeKey,
    source,
    runAt: new Date(),
    status: 'queued',
  });
}

// ── Woo push dispatch ────────────────────────────────────────────────────
// Turns one queued job into the appropriate Woo REST call. Returns the Woo
// response (used to backfill ids). Throws on failure so the worker can
// classify + back off.
async function pushToWoo(job) {
  switch (job.entity) {
    case 'product':
      if (job.op === 'create') return createProduct(job.payload || {});
      if (job.op === 'delete') return deleteProduct(job.wooId);
      return updateProduct(job.wooId, job.payload || {});
    case 'stock':
      // Stock is just a product update carrying stock fields.
      return updateProduct(job.wooId, job.payload || {});
    case 'order': {
      // Orders use the raw-axios WC endpoint (matching the controller's
      // historical behavior + response shape).
      const { createOrderRaw, updateOrderRaw } = await import(
        './wooOrderWrite.service.js'
      );
      if (job.op === 'create') return createOrderRaw(job.payload || {});
      return updateOrderRaw(job.wooId, job.payload || {});
    }
    case 'review':
      if (job.op === 'delete') return deleteProductReview(job.wooId);
      if (job.op === 'update') return updateProductReview(job.wooId, job.payload || {});
      return createProductReview(job.payload || {});
    case 'category': {
      // Categories are DB-first too (see categoryWrite.service.js), so the
      // queue replays whichever change Woo missed.
      const { updateCategory, deleteCategory } = await import('../woo.service.js');
      if (job.op === 'update') return updateCategory(job.wooId, job.payload || {});
      if (job.op === 'delete') return deleteCategory(job.wooId);
      return createCategory(job.payload || {});
    }
    case 'tag':
      return createTag(job.payload || {});
    case 'media':
      // Media is uploaded to WP directly at request time (images already live
      // on our server); nothing to replay here yet. No-op success.
      return { skipped: true };
    default:
      throw new Error(`[writeback] unknown entity ${job.entity}`);
  }
}

// After a create succeeds, propagate the new Woo id everywhere it's needed:
// the mirror doc, and any still-queued jobs for the same localRef that were
// waiting on it (e.g. a stock update for a just-created product).
async function backfillWooId(job, wooResponse) {
  const newId = wooResponse?.id;
  if (!newId || !job.localRef) return;
  const companyId = job.companyId;

  if (job.entity === 'product' || job.entity === 'stock') {
    await MirrorProduct.updateOne(
      { _id: job.localRef, companyId },
      { $set: { wooId: newId } },
    );
  } else if (job.entity === 'order') {
    await MirrorOrder.updateOne(
      { _id: job.localRef, companyId },
      { $set: { wooId: newId } },
    );
  } else if (job.entity === 'review') {
    // Back-fill the real WC review id onto the mirror doc so later
    // update/delete replays target the correct Woo review.
    await MirrorReview.updateOne(
      { _id: job.localRef, companyId },
      { $set: { wooId: newId } },
    );
  } else if (job.entity === 'category') {
    // A locally-created category carried a negative temp id; swap in the
    // real Woo one, and re-point any child category / product that
    // referenced the temporary id.
    const { MirrorCategory } = await import('../../models/mirrorCategory.model.js');
    const doc = await MirrorCategory.findOne({ _id: job.localRef, companyId }).select('wooId');
    const tempId = doc?.wooId;
    await MirrorCategory.updateOne({ _id: job.localRef, companyId }, { $set: { wooId: newId } });
    if (tempId != null && tempId < 0) {
      await MirrorCategory.updateMany({ companyId, parent: tempId }, { $set: { parent: newId } });
      await MirrorProduct.updateMany(
        { companyId, 'categories.id': tempId },
        { $set: { 'categories.$[c].id': newId } },
        { arrayFilters: [{ 'c.id': tempId }] },
      );
    }
  }

  // Unblock dependent queued jobs (they were created with wooId=null because
  // the target didn't exist in Woo yet).
  await WooWriteback.updateMany(
    { companyId, localRef: job.localRef, status: 'queued', wooId: null },
    { $set: { wooId: newId } },
  );
}

// Clear the mirror doc's pendingWriteback flag once no queued/running jobs
// remain for it — signalling the read-sync it's safe to touch that doc again.
async function clearFlagIfDrained(job) {
  if (!job.localRef) return;
  const remaining = await WooWriteback.countDocuments({
    companyId: job.companyId,
    localRef: job.localRef,
    status: { $in: ['queued', 'running'] },
  });
  if (remaining > 0) return;
  const Model =
    job.entity === 'order' ? MirrorOrder : MirrorProduct;
  await Model.updateOne(
    { _id: job.localRef, companyId: job.companyId },
    { $set: { pendingWriteback: false } },
  );
}

// Classify an error: is Woo unreachable (retry later, don't burn attempts as
// hard) vs a permanent validation error (4xx → park sooner).
function isTransient(err) {
  const status = err?.response?.status;
  if (status && status >= 400 && status < 500) return false; // validation
  // Network down / timeout / 5xx / gateway → transient.
  return true;
}

/**
 * Drain due write-back jobs for the CURRENT tenant (must be called inside
 * runWithTenant). Gated on Woo reachability — if Woo is down we return early
 * and leave everything queued for the next tick.
 */
export async function drainCompany() {
  const companyId = getActiveCompanyId();
  if (!companyId) return { skipped: 'no-tenant' };

  const pending = await WooWriteback.countDocuments({
    companyId,
    status: 'queued',
    runAt: { $lte: new Date() },
  });
  if (pending === 0) return { drained: 0 };

  // Only ping Woo when there's actually work — avoids a needless roundtrip
  // every minute on an idle store.
  const wooUp = await pingWoo();
  if (!wooUp) {
    logger.warn(
      `[writeback] Woo unreachable for company ${companyId}; ${pending} job(s) stay queued`,
    );
    return { skipped: 'woo-down', pending };
  }

  let ok = 0;
  let failed = 0;
  for (let i = 0; i < BATCH_SIZE; i++) {
    const job = await WooWriteback.findOneAndUpdate(
      { companyId, status: 'queued', runAt: { $lte: new Date() } },
      { $set: { status: 'running', pickedUpAt: new Date() }, $inc: { attempts: 1 } },
      { sort: { runAt: 1 }, new: true },
    );
    if (!job) break;

    // A dependent job that still has no wooId for a non-create op can't run
    // yet — requeue it briefly (its create is presumably ahead of it).
    if (job.op !== 'create' && job.entity !== 'review' && job.entity !== 'category' && job.entity !== 'tag' && job.wooId == null) {
      job.status = 'queued';
      job.runAt = new Date(Date.now() + 15_000);
      job.pickedUpAt = null;
      await job.save();
      continue;
    }

    try {
      const res = await pushToWoo(job);
      if (job.op === 'create') await backfillWooId(job, res);
      job.status = 'done';
      job.completedAt = new Date();
      job.lastError = '';
      await job.save();
      await clearFlagIfDrained(job);
      ok++;
    } catch (err) {
      const transient = isTransient(err);
      const msg = String(err?.message || err).slice(0, 500);
      if (!transient || job.attempts >= MAX_ATTEMPTS) {
        job.status = 'failed';
        job.completedAt = new Date();
        job.lastError = msg;
        await job.save();
        logger.error(
          `[writeback] job ${job._id} (${job.entity}/${job.op}) parked failed: ${msg}`,
        );
        failed++;
      } else {
        job.status = 'queued';
        job.pickedUpAt = null;
        job.runAt = new Date(Date.now() + backoffMs(job.attempts));
        job.lastError = msg;
        await job.save();
        logger.warn(
          `[writeback] job ${job._id} (${job.entity}/${job.op}) retry in ${Math.round(
            backoffMs(job.attempts) / 1000,
          )}s: ${msg}`,
        );
      }
      // If Woo just went down mid-batch, stop hammering it this tick.
      if (transient && !err?.response) break;
    }
  }
  return { drained: ok, failed };
}

// Re-queue jobs stuck in `running` (worker crashed mid-push). Idempotent.
const STUCK_MS = 5 * 60_000;
export async function rescueStuck() {
  const cutoff = new Date(Date.now() - STUCK_MS);
  await WooWriteback.updateMany(
    { status: 'running', pickedUpAt: { $lt: cutoff } },
    { $set: { status: 'queued', pickedUpAt: null, lastError: 'auto-rescued from stuck running' } },
  );
}

// Queue summary for the portal panel (current tenant).
// `checkWoo` (default true) pings Woo so the panel can show an "offline"
// banner; pass false for cheap polling that doesn't hit Woo every time.
export async function queueStatus({ checkWoo = true } = {}) {
  const companyId = getActiveCompanyId();
  if (!companyId) {
    return { queued: 0, running: 0, failed: 0, done: 0, wooReachable: null };
  }
  const [queued, running, failed, done] = await Promise.all([
    WooWriteback.countDocuments({ companyId, status: 'queued' }),
    WooWriteback.countDocuments({ companyId, status: 'running' }),
    WooWriteback.countDocuments({ companyId, status: 'failed' }),
    WooWriteback.countDocuments({ companyId, status: 'done' }),
  ]);
  const oldestFailed = await WooWriteback.find({ companyId, status: 'failed' })
    .sort({ updatedAt: -1 })
    .limit(20)
    .lean();
  // Only bother pinging Woo when there's something waiting OR the caller
  // explicitly asked — an idle store shouldn't ping every poll.
  let wooReachable = null;
  if (checkWoo && (queued > 0 || running > 0 || failed > 0)) {
    wooReachable = await pingWoo().catch(() => false);
  }
  return {
    queued,
    running,
    failed,
    done,
    wooReachable,
    failedSample: oldestFailed,
  };
}

// Manually re-queue all failed jobs for the current tenant (portal button).
export async function retryFailed() {
  const companyId = getActiveCompanyId();
  if (!companyId) return { requeued: 0 };
  const res = await WooWriteback.updateMany(
    { companyId, status: 'failed' },
    { $set: { status: 'queued', attempts: 0, runAt: new Date(), lastError: '' } },
  );
  return { requeued: res.modifiedCount };
}

// Drain across all mirror-enabled companies (used by the cron).
export async function drainAllCompanies() {
  // Skip fully-disconnected companies: there's no Woo to push to, and new
  // writes aren't even queued for them. Any pre-disconnect backlog stays put.
  const companies = await Company.find({
    mirrorEnabled: true,
    isActive: true,
    wooDisconnected: { $ne: true },
  })
    .select('_id name slug mirrorEnabled')
    .lean();
  for (const c of companies) {
    // Need a full doc for tenant context (woo client / creds).
    const company = await Company.findById(c._id);
    if (!company) continue;
    await runWithTenant(
      { company, companyId: String(company._id) },
      async () => {
        try {
          await drainCompany();
        } catch (err) {
          logger.error(
            `[writeback] drain failed for ${company.slug}: ${err.message}`,
          );
        }
      },
    );
  }
}
