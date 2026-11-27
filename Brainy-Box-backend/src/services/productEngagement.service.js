import crypto from 'node:crypto';
import { ProductEngagement } from '../models/productEngagement.model.js';
import {
  randomFakeSeed,
  fakeOverlay,
  withFake,
} from '../utils/fakeMetrics.js';

// Engagement (views + reactions) for storefront products. Mirrors the blog
// engagement service (storefrontBlog.service.js) — hashed visitor tokens,
// atomic de-dup, and a `$size` recompute so counts and membership sets can
// never drift. Unlike the blog (a native Mongo doc), the engagement row
// won't pre-exist, so writes use `upsert: true` to create it on first hit.
//
// All functions take an explicit companyId (from withTenantCompany on the
// storefront, or getActiveCompanyId on the portal). `productId` is the
// numeric WooCommerce id.

// Hash a raw visitor id before it touches the DB so we never store a stable
// cross-product identifier in plaintext. 16 bytes is plenty to avoid
// collisions while keeping the arrays compact. (Same as the blog.)
function hashVisitor(visitorId) {
  const raw = String(visitorId || '').trim();
  if (!raw) return '';
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

// Seed the per-product random fake numbers once, the first time we touch the
// row. Idempotent (guarded on fakeSeeded). Returns the seeded doc's fake
// fields merged onto `doc`.
async function ensureFakeSeed(companyId, productId, doc) {
  if (doc?.fakeSeeded) return doc;
  const seed = randomFakeSeed();
  await ProductEngagement.updateOne(
    { companyId, productId: Number(productId), fakeSeeded: { $ne: true } },
    { $set: { fakeSeeded: true, ...seed } },
    { upsert: true },
  );
  return { ...(doc || {}), fakeSeeded: true, fakeEnabled: doc?.fakeEnabled !== false, ...seed };
}

// Merge the fake overlay into a real { views, reactions[, impressions] } shape.
function applyFake(counts, doc) {
  const o = fakeOverlay(doc);
  return {
    views: withFake(counts.views, o.views),
    reactions: withFake(counts.reactions, o.reactions),
    impressions: withFake(counts.impressions || 0, o.impressions),
  };
}

// Read current counts (portal / SSR). Real + fake combined. Seeds fake on
// first read so numbers exist immediately.
export async function getEngagement(companyId, productId) {
  const pid = Number(productId);
  let doc = await ProductEngagement.findOne({ companyId, productId: pid })
    .select('views reactions impressions fakeEnabled fakeSeeded fakeViews fakeImpressions fakeReactions')
    .lean();
  doc = await ensureFakeSeed(companyId, pid, doc);
  const combined = applyFake(
    { views: doc?.views || 0, reactions: doc?.reactions || 0, impressions: doc?.impressions || 0 },
    doc,
  );
  return {
    ...combined,
    // Also expose the raw pieces so the portal can show real vs fake + edit.
    real: {
      views: doc?.views || 0,
      reactions: doc?.reactions || 0,
      impressions: doc?.impressions || 0,
    },
    fake: {
      enabled: doc?.fakeEnabled !== false,
      views: doc?.fakeViews || 0,
      impressions: doc?.fakeImpressions || 0,
      reactions: doc?.fakeReactions || 0,
    },
  };
}

// Update the fake-metric settings for a product (portal).
export async function setFakeSettings(companyId, productId, patch) {
  const pid = Number(productId);
  const set = {};
  if (patch.enabled !== undefined) set.fakeEnabled = !!patch.enabled;
  if (patch.views !== undefined) set.fakeViews = Math.max(0, Number(patch.views) || 0);
  if (patch.impressions !== undefined) set.fakeImpressions = Math.max(0, Number(patch.impressions) || 0);
  if (patch.reactions !== undefined) set.fakeReactions = Math.max(0, Number(patch.reactions) || 0);
  set.fakeSeeded = true; // an explicit edit counts as seeded
  await ProductEngagement.updateOne(
    { companyId, productId: pid },
    { $set: set },
    { upsert: true },
  );
  return getEngagement(companyId, pid);
}

// Count card impressions for a batch of products shown in a list (no
// per-visitor dedup — matches the blog impression model). Upserts rows so a
// product with no prior engagement still accrues impressions.
export async function recordImpressions({ companyId, productIds }) {
  const ids = [
    ...new Set(
      (Array.isArray(productIds) ? productIds : [])
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n !== 0),
    ),
  ].slice(0, 60);
  if (ids.length === 0) return { matched: 0 };
  // updateMany won't upsert multiple; do a bulk upsert per id.
  const ops = ids.map((pid) => ({
    updateOne: {
      filter: { companyId, productId: pid },
      update: { $inc: { impressions: 1 } },
      upsert: true,
    },
  }));
  const out = await ProductEngagement.bulkWrite(ops, { ordered: false }).catch(
    () => ({ modifiedCount: 0 }),
  );
  return { matched: (out.modifiedCount || 0) + (out.upsertedCount || 0) };
}

// Record a view. Increments `views` only when this visitor hasn't been seen
// for this product inside the retained window (dedupes refreshes). The
// viewer set is capped to the most-recent VIEWER_TOKEN_CAP hashes. Returns
// { views, reactions, reacted } so the client can adopt authoritative
// numbers over any ISR-stale seed.
export async function recordView({ companyId, productId, visitorId, productSlug = '' }) {
  const pid = Number(productId);
  const h = hashVisitor(visitorId);

  // Count EVERY page load — no per-visitor de-dup. A refresh / re-open by the
  // same person adds another view (product owners wanted a per-load metric).
  let doc = await ProductEngagement.findOneAndUpdate(
    { companyId, productId: pid },
    { $inc: { views: 1 }, $setOnInsert: { productSlug } },
    { new: true, upsert: true },
  )
    .select('+lovedBy views reactions fakeEnabled fakeSeeded fakeViews fakeReactions')
    .lean();
  doc = await ensureFakeSeed(companyId, pid, doc);
  const combined = applyFake({ views: doc.views || 0, reactions: doc.reactions || 0 }, doc);
  return {
    views: combined.views,
    reactions: combined.reactions,
    reacted: h ? (doc.lovedBy || []).includes(h) : false,
  };
}

// Toggle a reaction for a specific visitor. Idempotent: reacting when
// already reacted (or clearing when not) is a no-op, so the count can't be
// inflated by repeat taps / cleared localStorage / a second browser.
// `reactions` is kept equal to the size of `lovedBy`. `react` (bool) chooses
// direction; omit to flip the current state. Returns { views, reactions, reacted }.
export async function toggleReaction({ companyId, productId, visitorId, react, productSlug = '' }) {
  const pid = Number(productId);
  const h = hashVisitor(visitorId);

  if (!h) {
    // Without a token we can't attribute — return current counts unchanged.
    const cur = await getEngagement(companyId, pid);
    return { ...cur, reacted: false };
  }

  // Decide direction: explicit `react` flag, else flip current membership.
  let wantReact = react;
  if (wantReact === undefined) {
    const existing = await ProductEngagement.findOne({
      companyId,
      productId: pid,
      lovedBy: h,
    })
      .select('_id')
      .lean();
    wantReact = !existing;
  }

  // Add/remove the hash only when it changes state (upsert creates the row
  // on a first-ever reaction).
  const arrayOp = wantReact
    ? { $addToSet: { lovedBy: h }, $setOnInsert: { productSlug } }
    : { $pull: { lovedBy: h } };
  await ProductEngagement.updateOne({ companyId, productId: pid }, arrayOp, {
    upsert: wantReact,
  });

  // Recompute reactions = size(lovedBy) so counter + set never drift.
  let doc = await ProductEngagement.findOneAndUpdate(
    { companyId, productId: pid },
    [{ $set: { reactions: { $size: { $ifNull: ['$lovedBy', []] } } } }],
    { new: true },
  )
    .select('+lovedBy views reactions fakeEnabled fakeSeeded fakeViews fakeReactions')
    .lean();
  if (!doc) return { views: 0, reactions: 0, reacted: false };
  doc = await ensureFakeSeed(companyId, pid, doc);
  const combined = applyFake({ views: doc.views || 0, reactions: doc.reactions || 0 }, doc);
  return {
    views: combined.views,
    reactions: combined.reactions,
    reacted: (doc.lovedBy || []).includes(h),
  };
}

// Visitor-aware read (initial state for the storefront button): counts +
// whether THIS visitor has already reacted.
export async function getEngagementForVisitor({ companyId, productId, visitorId }) {
  const pid = Number(productId);
  const h = hashVisitor(visitorId);
  let doc = await ProductEngagement.findOne({ companyId, productId: pid })
    .select('+lovedBy views reactions fakeEnabled fakeSeeded fakeViews fakeReactions')
    .lean();
  doc = await ensureFakeSeed(companyId, pid, doc);
  const combined = applyFake({ views: doc?.views || 0, reactions: doc?.reactions || 0 }, doc);
  return {
    views: combined.views,
    reactions: combined.reactions,
    reacted: h && doc ? (doc.lovedBy || []).includes(h) : false,
  };
}
