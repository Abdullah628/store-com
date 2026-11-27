import { asyncHandler } from '../middleware/asyncHandler.js';
import { MirrorReview } from '../models/mirrorReview.model.js';
import { invalidate } from '../utils/cache.js';
import { enqueue, writebackActive } from '../services/writeback/writeback.service.js';

// Queue a Woo replay for a review change. No-ops when write-back isn't active
// (and is dropped entirely while Woo is disconnected — enqueue handles that).
// On reconnect the queue drains: creates push to Woo (id back-fills onto the
// mirror doc), updates/deletes target the real Woo review id.
async function queueReviewSync(op, doc, payload) {
  if (!writebackActive()) return;
  // Only replay to Woo when we have a real Woo review id (positive) for
  // update/delete; creates always replay (they get an id on push).
  if (op !== 'create' && !(doc.wooId > 0)) return;
  await enqueue({
    entity: 'review',
    op,
    wooId: op === 'create' ? null : doc.wooId,
    localRef: String(doc._id),
    payload: payload || null,
    source: `portal-review-${op}`,
  });
}

// WC review payload from a mirror doc.
function wcReviewPayload(doc) {
  return {
    product_id: doc.product_id,
    reviewer: doc.reviewer || '',
    reviewer_email: 'noreply@brainybox.local',
    rating: doc.rating || 5,
    review: doc.review || '',
    status: doc.status || 'approved',
  };
}

// Portal review management for a product. Reviews live in the mirror
// (MirrorReview) — in standalone mode that's the source of truth. The merchant
// can list, edit (reviewer / rating / text / status), delete, and add reviews.

function shape(r) {
  return {
    id: String(r._id),
    wooId: r.wooId,
    productId: r.product_id,
    reviewer: r.reviewer || '',
    rating: r.rating || 0,
    content: r.review || '',
    status: r.status || 'approved',
    verified: !!r.verified,
    createdAt: r.date_created_gmt || r.createdAt || null,
  };
}

const bustReviewCaches = () => invalidate('reviews:').catch(() => {});

// GET /:id/reviews — all reviews for a product (any status), newest first.
export const listProductReviews = asyncHandler(async (req, res) => {
  const productId = Number(req.params.id);
  const rows = await MirrorReview.find({
    companyId: req.company._id,
    product_id: productId,
    isDeleted: { $ne: true },
  })
    .sort({ date_created_gmt: -1, createdAt: -1 })
    .lean();
  res.json({ items: rows.map(shape) });
});

// POST /:id/reviews — add a review from the portal.
export const addProductReview = asyncHandler(async (req, res) => {
  const productId = Number(req.params.id);
  const { reviewer, rating, content, status, verified } = req.body || {};
  if (!reviewer || !content) {
    return res.status(400).json({ error: 'reviewer and content are required.' });
  }
  // Local reviews use a negative wooId so they never collide with real Woo ids.
  const wooId = -Math.floor(1e9 + Math.random() * 8e9);
  const doc = await MirrorReview.create({
    companyId: req.company._id,
    wooId,
    product_id: productId,
    reviewer: String(reviewer).slice(0, 120),
    rating: Math.min(5, Math.max(1, Number(rating) || 5)),
    review: String(content).slice(0, 5000),
    status: ['approved', 'hold', 'spam'].includes(status) ? status : 'approved',
    verified: !!verified,
    date_created_gmt: new Date().toISOString(),
  });
  await queueReviewSync('create', doc, wcReviewPayload(doc));
  await bustReviewCaches();
  res.status(201).json(shape(doc));
});

// PUT /:id/reviews/:reviewId — edit a review.
export const updateProductReview = asyncHandler(async (req, res) => {
  const { reviewer, rating, content, status, verified } = req.body || {};
  const set = {};
  if (reviewer !== undefined) set.reviewer = String(reviewer).slice(0, 120);
  if (rating !== undefined) set.rating = Math.min(5, Math.max(1, Number(rating) || 5));
  if (content !== undefined) set.review = String(content).slice(0, 5000);
  if (status !== undefined && ['approved', 'hold', 'spam'].includes(status)) {
    set.status = status;
  }
  if (verified !== undefined) set.verified = !!verified;

  const doc = await MirrorReview.findOneAndUpdate(
    { _id: req.params.reviewId, companyId: req.company._id },
    { $set: set },
    { new: true },
  ).lean();
  if (!doc) return res.status(404).json({ error: 'Review not found.' });
  await queueReviewSync('update', doc, wcReviewPayload(doc));
  await bustReviewCaches();
  res.json(shape(doc));
});

// DELETE /:id/reviews/:reviewId — soft-delete a review.
export const deleteProductReview = asyncHandler(async (req, res) => {
  const doc = await MirrorReview.findOne({
    _id: req.params.reviewId,
    companyId: req.company._id,
  }).lean();
  if (!doc) return res.json({ ok: true, deleted: false });
  await MirrorReview.updateOne({ _id: doc._id }, { $set: { isDeleted: true } });
  // Replay the delete to Woo (only if it exists there — positive wooId).
  await queueReviewSync('delete', doc, null);
  await bustReviewCaches();
  res.json({ ok: true, deleted: true });
});
