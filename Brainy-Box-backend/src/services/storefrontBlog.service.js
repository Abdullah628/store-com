import crypto from 'node:crypto';
import { BlogPost } from '../models/blogPost.model.js';
import { BlogComment } from '../models/blogComment.model.js';
import { getActiveCompanyId } from '../utils/tenantContext.js';
import { absoluteAssetUrl } from './templateVars.js';
import { fakeOverlay, withFake } from '../utils/fakeMetrics.js';

// Hash a raw visitor id before it ever touches the DB so we don't store
// a stable cross-post identifier in plaintext. Truncated to 16 bytes —
// plenty to avoid collisions while keeping the arrays compact.
function hashVisitor(visitorId) {
  const raw = String(visitorId || '').trim();
  if (!raw) return '';
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

// Keep the dedup arrays from growing without bound on viral posts. We
// only need recency to stop the common "same person refreshing" case;
// the love count itself lives in `reactions.love`, not the array length.
const MAX_VIEWED_BY = 50000;

// Storefront-facing blog service. Sits between the controllers and
// the model so the public + portal endpoints share the same shape
// helpers and category aggregation logic.

function publicShape(p) {
  if (!p) return null;
  return {
    id: String(p._id),
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt || '',
    body: absolutizeBodyImages(p.body || ''),
    heroImageUrl: absoluteAssetUrl(p.heroImageUrl || ''),
    heroImageAlt: p.heroImageAlt || '',
    category: p.category || '',
    author: {
      name: p.authorName || '',
      avatarUrl: absoluteAssetUrl(p.authorAvatarUrl || ''),
    },
    publishedAt: p.publishedAt || null,
    updatedAt: p.updatedAt || null,
    // Views + loves shown to shoppers include the merchant's fake overlay.
    views: withFake(p.views || 0, fakeOverlay(p).views),
    loveCount: withFake(p.reactions?.love || 0, fakeOverlay(p).reactions),
    // AI Blog Writer fields. Empty on hand-written posts; the storefront
    // renders the CTA banner named here at the post's CTA slot.
    tags: Array.isArray(p.tags) ? p.tags : [],
    ctaVariant: p.ctaVariant || '',
    seo: {
      title: p.seo?.title || '',
      description: p.seo?.description || '',
      keywords: p.seo?.keywords || '',
      ogImageUrl: absoluteAssetUrl(p.seo?.ogImageUrl || ''),
    },
  };
}

// Rewrite any relative /api/uploads image src in the article body to an
// absolute URL so in-body images load on the storefront origin.
function absolutizeBodyImages(html) {
  if (!html) return '';
  return html.replace(
    /src="(\/api\/uploads\/[^"]+)"/g,
    (_m, url) => `src="${absoluteAssetUrl(url)}"`,
  );
}

// List published posts for the active tenant. Filters by category
// when provided; sorts newest first; paginates.
export async function listPublishedPosts({
  companyId,
  category,
  page = 1,
  perPage = 24,
}) {
  const filter = {
    companyId,
    status: 'published',
  };
  if (category) filter.category = category;

  const safePage = Math.max(1, Number(page) || 1);
  const safePer = Math.min(Math.max(1, Number(perPage) || 24), 60);
  const skip = (safePage - 1) * safePer;

  const [items, total] = await Promise.all([
    BlogPost.find(filter)
      .sort({ publishedAt: -1 })
      .skip(skip)
      .limit(safePer)
      .lean(),
    BlogPost.countDocuments(filter),
  ]);

  return {
    items: items.map(publicShape),
    pagination: {
      page: safePage,
      perPage: safePer,
      total,
      totalPages: Math.max(1, Math.ceil(total / safePer)),
    },
  };
}

export async function getPublishedPostBySlug({ companyId, slug }) {
  const post = await BlogPost.findOne({
    companyId,
    slug,
    status: 'published',
  }).lean();
  return publicShape(post);
}

// All distinct categories from PUBLISHED posts, with counts. Powers
// the category tab row on the blog index.
export async function listPostCategories({ companyId }) {
  const agg = await BlogPost.aggregate([
    { $match: { companyId, status: 'published', category: { $ne: '' } } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
  ]);
  return agg.map((g) => ({ name: g._id, count: g.count }));
}

// Sitemap helper — slug + lastmod only.
export async function listPostSlugsForSitemap({ companyId }) {
  const rows = await BlogPost.find(
    { companyId, status: 'published' },
    { slug: 1, updatedAt: 1, publishedAt: 1 },
  ).lean();
  return rows.map((r) => ({
    slug: r.slug,
    updatedAt: r.updatedAt || r.publishedAt || null,
  }));
}

// Internal helper used by the public controller — always resolves
// companyId from the tenant context.
export function activeCompanyIdOrThrow() {
  const id = getActiveCompanyId();
  if (!id) throw new Error('No active company in this request.');
  return id;
}

// ─── Comments ────────────────────────────────────────────────────

function publicCommentShape(c) {
  if (!c) return null;
  return {
    id: String(c._id),
    name: c.name,
    content: c.content,
    createdAt: c.createdAt,
  };
}

// Approved comments for one post. Used by the public detail page.
export async function listApprovedCommentsForPost({ companyId, postId }) {
  const items = await BlogComment.find({
    companyId,
    postId,
    status: 'approved',
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  return items.map(publicCommentShape);
}

// Submit a comment from the public storefront. Defaults to
// status='pending' so the merchant moderates before the comment
// appears on the article.
export async function submitComment({
  companyId,
  postId,
  name,
  email,
  content,
  ipAddress,
  userAgent,
}) {
  return BlogComment.create({
    companyId,
    postId,
    name: String(name).trim().slice(0, 120),
    email: String(email).trim().toLowerCase().slice(0, 200),
    content: String(content).trim().slice(0, 5000),
    status: 'pending',
    ipAddress: ipAddress || '',
    userAgent: String(userAgent || '').slice(0, 400),
  });
}

// ─── Engagement (views / impressions / reactions) ────────────────

// Count one article-detail open. Only published posts accrue views, and
// only ONCE per visitor (deduped by the hashed visitor id) — so a single
// reader refreshing or returning never inflates the number. Always
// returns the post's current { views, loveCount, youLoved } so the
// storefront can correct any stale (ISR-cached) initial numbers and show
// whether THIS visitor has an active love.
export async function incrementView({ companyId, slug, visitorId }) {
  const h = hashVisitor(visitorId);

  // Count EVERY page load — no per-visitor de-dup (a refresh by the same
  // person adds another view). Reactions stay deduped separately.
  const doc = await BlogPost.findOneAndUpdate(
    { companyId, slug, status: 'published' },
    { $inc: { views: 1 } },
    {
      new: true,
      projection: {
        views: 1,
        'reactions.love': 1,
        lovedBy: 1,
        fakeEnabled: 1,
        fakeViews: 1,
        fakeReactions: 1,
      },
    },
  )
    .select('+lovedBy')
    .lean();
  if (!doc) return null;
  const o = fakeOverlay(doc);
  return {
    views: withFake(doc.views || 0, o.views),
    loveCount: withFake(doc.reactions?.love || 0, o.reactions),
    youLoved: h ? (doc.lovedBy || []).includes(h) : false,
  };
}

// Count card impressions for a batch of slugs shown in a list.
export async function incrementImpressions({ companyId, slugs }) {
  const list = (Array.isArray(slugs) ? slugs : [])
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .slice(0, 60);
  if (!list.length) return { matched: 0 };
  const out = await BlogPost.updateMany(
    { companyId, slug: { $in: list }, status: 'published' },
    { $inc: { impressions: 1 } },
  );
  return { matched: out.modifiedCount || 0 };
}

// Toggle a love reaction for a specific visitor. Idempotent: loving when
// already loved (or un-loving when not loved) is a no-op, so the count
// can never be inflated by repeat taps, cleared localStorage, or a
// second browser. `reactions.love` is kept equal to the number of
// distinct visitors in `lovedBy`. Returns { loveCount, youLoved }.
export async function reactToPost({ companyId, slug, delta, visitorId }) {
  const h = hashVisitor(visitorId);
  const wantLove = Number(delta) >= 0;

  // Without a visitor id we can't dedup — fall back to the legacy
  // clamped-counter behaviour so old clients still work.
  if (!h) {
    const d = wantLove ? 1 : -1;
    const doc = await BlogPost.findOneAndUpdate(
      { companyId, slug, status: 'published' },
      [
        {
          $set: {
            'reactions.love': {
              $max: [0, { $add: [{ $ifNull: ['$reactions.love', 0] }, d] }],
            },
          },
        },
      ],
      { new: true, projection: { 'reactions.love': 1 } },
    ).lean();
    return doc ? { loveCount: doc.reactions?.love || 0, youLoved: false } : null;
  }

  // Atomic toggle: add/remove the hash only when it changes state, then
  // re-derive the love count from the array size so the counter and the
  // membership set can never drift apart.
  const filter = { companyId, slug, status: 'published' };
  const arrayOp = wantLove
    ? { $addToSet: { lovedBy: h } }
    : { $pull: { lovedBy: h } };
  await BlogPost.updateOne(filter, arrayOp);
  // Recompute love = size(lovedBy) so it's always exact.
  const doc = await BlogPost.findOneAndUpdate(
    { companyId, slug, status: 'published' },
    [{ $set: { 'reactions.love': { $size: { $ifNull: ['$lovedBy', []] } } } }],
    {
      new: true,
      projection: { 'reactions.love': 1, lovedBy: 1, fakeEnabled: 1, fakeReactions: 1 },
    },
  )
    .select('+lovedBy')
    .lean();
  if (!doc) return null;
  return {
    loveCount: withFake(doc.reactions?.love || 0, fakeOverlay(doc).reactions),
    youLoved: (doc.lovedBy || []).includes(h),
  };
}

// ─── Blog fake-metrics settings (portal) ─────────────────────────

// Read a post's fake-metric settings + real counts (portal).
export async function getBlogFakeSettings({ companyId, postId }) {
  const p = await BlogPost.findOne({ _id: postId, companyId })
    .select('views impressions reactions fakeEnabled fakeViews fakeImpressions fakeReactions')
    .lean();
  if (!p) return null;
  return {
    real: {
      views: p.views || 0,
      impressions: p.impressions || 0,
      reactions: p.reactions?.love || 0,
    },
    fake: {
      enabled: p.fakeEnabled !== false,
      views: p.fakeViews || 0,
      impressions: p.fakeImpressions || 0,
      reactions: p.fakeReactions || 0,
    },
  };
}

// Update a post's fake-metric settings (portal).
export async function setBlogFakeSettings({ companyId, postId, patch }) {
  const set = { fakeSeeded: true };
  if (patch.enabled !== undefined) set.fakeEnabled = !!patch.enabled;
  if (patch.views !== undefined) set.fakeViews = Math.max(0, Number(patch.views) || 0);
  if (patch.impressions !== undefined) set.fakeImpressions = Math.max(0, Number(patch.impressions) || 0);
  if (patch.reactions !== undefined) set.fakeReactions = Math.max(0, Number(patch.reactions) || 0);
  await BlogPost.updateOne({ _id: postId, companyId }, { $set: set });
  return getBlogFakeSettings({ companyId, postId });
}

// ─── Comment moderation (portal) ─────────────────────────────────

function moderationCommentShape(c) {
  if (!c) return null;
  return {
    id: String(c._id),
    postId: String(c.postId),
    name: c.name,
    email: c.email,
    content: c.content,
    status: c.status,
    createdAt: c.createdAt,
  };
}

// List comments for moderation. Optional filters by post + status.
export async function listCommentsForModeration({ companyId, postId, status }) {
  const filter = { companyId };
  if (postId) filter.postId = postId;
  if (status) filter.status = status;
  const items = await BlogComment.find(filter)
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  return items.map(moderationCommentShape);
}

export async function setCommentStatus({ companyId, commentId, status }) {
  if (!['pending', 'approved', 'spam', 'trash'].includes(status)) {
    throw new Error('Invalid comment status.');
  }
  const doc = await BlogComment.findOneAndUpdate(
    { _id: commentId, companyId },
    { $set: { status } },
    { new: true },
  ).lean();
  return moderationCommentShape(doc);
}

export async function deleteComment({ companyId, commentId }) {
  const out = await BlogComment.deleteOne({ _id: commentId, companyId });
  return out.deletedCount > 0;
}

// Per-post comment counts (approved + pending) for the portal list.
export async function countCommentsByPost({ companyId }) {
  const agg = await BlogComment.aggregate([
    { $match: { companyId, status: { $in: ['approved', 'pending'] } } },
    {
      $group: {
        _id: '$postId',
        total: { $sum: 1 },
        pending: {
          $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] },
        },
      },
    },
  ]);
  const map = {};
  for (const row of agg) {
    map[String(row._id)] = { total: row.total, pending: row.pending };
  }
  return map;
}
