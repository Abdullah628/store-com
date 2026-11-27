import { asyncHandler } from '../middleware/asyncHandler.js';
import { BlogPost } from '../models/blogPost.model.js';
import { Company } from '../models/company.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import {
  countCommentsByPost,
  listCommentsForModeration,
  setCommentStatus,
  deleteComment,
  getBlogFakeSettings,
  setBlogFakeSettings,
} from '../services/storefrontBlog.service.js';
import { runAi, aiErrorMessage } from '../services/aiAssist.service.js';

// Portal-side CRUD for blog posts. All routes are mounted behind
// requireAuth + the tenant context, so the active company is the
// source of truth for who owns the post.

function activeCompanyId(req) {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return String(company._id || company.id || company);
}

function shape(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    slug: doc.slug,
    title: doc.title,
    excerpt: doc.excerpt || '',
    body: doc.body || '',
    heroImageUrl: doc.heroImageUrl || '',
    heroImageAlt: doc.heroImageAlt || '',
    category: doc.category || '',
    authorName: doc.authorName || '',
    authorAvatarUrl: doc.authorAvatarUrl || '',
    status: doc.status || 'draft',
    publishedAt: doc.publishedAt || null,
    // Engagement metrics for the portal dashboard.
    views: doc.views || 0,
    impressions: doc.impressions || 0,
    loveCount: doc.reactions?.love || 0,
    seo: doc.seo || {
      title: '',
      description: '',
      keywords: '',
      ogImageUrl: '',
    },
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
}

function pickWritable(body) {
  const out = {};
  const fields = [
    'title',
    'excerpt',
    'body',
    'heroImageUrl',
    'heroImageAlt',
    'category',
    'authorName',
    'authorAvatarUrl',
    'status',
  ];
  for (const f of fields) {
    if (body[f] != null) out[f] = body[f];
  }
  if (body.seo && typeof body.seo === 'object') {
    out.seo = {
      title: String(body.seo.title || '').slice(0, 70),
      description: String(body.seo.description || '').slice(0, 180),
      keywords: String(body.seo.keywords || '').slice(0, 400),
      ogImageUrl: String(body.seo.ogImageUrl || ''),
    };
  }
  if (out.status && !['draft', 'published'].includes(out.status)) {
    delete out.status;
  }
  return out;
}

// GET /api/blog-posts?status=&category=&q=
export const listBlogPosts = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const { status, category, q } = req.query;

  const filter = { companyId };
  if (status) filter.status = status;
  if (category) filter.category = category;
  if (q) filter.title = { $regex: String(q), $options: 'i' };

  const items = await BlogPost.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  // Attach per-post comment counts (total + pending) so the list can
  // show a moderation badge without an N+1 query.
  const counts = await countCommentsByPost({ companyId });
  const shaped = items.map((doc) => {
    const c = counts[String(doc._id)] || { total: 0, pending: 0 };
    return { ...shape(doc), commentsCount: c.total, commentsPending: c.pending };
  });
  res.json({ items: shaped });
});

// GET /api/blog-posts/:id
export const getBlogPost = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const doc = await BlogPost.findOne({ _id: req.params.id, companyId });
  if (!doc) return res.status(404).json({ error: 'Blog post not found.' });
  res.json({ item: shape(doc) });
});

// POST /api/blog-posts
// POST /api/blog-posts/generate
// AI-generates a complete draft (title, slug, excerpt, full HTML body,
// category, SEO title/description/keywords) from a topic + optional
// keywords/audience/tone the merchant supplies. Returns the draft for the
// portal to drop into the editor for review — nothing is written to the
// DB here, so slug collisions are resolved later by the normal
// createBlogPost save (which already suffixes -2, -3… on a clash).
export const generateBlogPost = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);

  const topic = String(req.body?.topic || '').trim().slice(0, 300);
  const keywords = String(req.body?.keywords || '').trim().slice(0, 400);
  const audience = String(req.body?.audience || '').trim().slice(0, 200);
  const tone = String(req.body?.tone || '').trim().slice(0, 100);
  const instruction = String(req.body?.instruction || '').trim().slice(0, 500);
  if (!topic) {
    return res.status(400).json({ error: 'A topic is required.' });
  }

  const system =
    'You are a senior SEO content writer for a warm, playful kids & baby ' +
    'toy brand\'s blog. Write a complete, publish-ready article that reads ' +
    'naturally for real parents AND is structured for search engines — ' +
    'natural keyword use, never stuffed.' +
    (company?.seoLocation
      ? ` The store primarily serves ${company.seoLocation} — weave in local intent where natural.`
      : '') +
    '\nStructure rules for the body HTML: use <h2> for each major section ' +
    'and <h3> for subsections — NEVER <h1> (the post title is rendered ' +
    'separately, outside this HTML, so an <h1> inside it would duplicate ' +
    'the page heading). Open with a short intro paragraph before the first ' +
    'heading. Use <ul>/<ol> lists wherever content is naturally a list ' +
    '(steps, tips, checklists, pros/cons) rather than burying it in prose. ' +
    'Use <p> for paragraphs and <strong> for emphasis. At least 3-5 ' +
    'distinct <h2> sections, 600-1100 words total. Only these tags: ' +
    'h2, h3, p, ul, ol, li, strong, em, a.' +
    '\nReturn ONLY valid JSON with this exact shape: ' +
    '{"title": string (compelling, includes the primary keyword, <=70 chars), ' +
    '"slug": string (url-safe, lowercase, hyphenated, no stop-words), ' +
    '"excerpt": string (<=160 chars — card summary AND meta-description ' +
    'fallback if seoDescription is skipped), ' +
    '"body": string (the full article as HTML per the structure rules above), ' +
    '"category": string (ONE short category name, e.g. "Parenting Tips"), ' +
    '"seoTitle": string (<=60 chars, keyword-led), ' +
    '"seoDescription": string (<=160 chars, action-oriented), ' +
    '"seoKeywords": string (8-12 comma-separated head + long-tail + local terms)}.';

  const user =
    `Store/brand: ${company?.name || 'the store'}.\n` +
    `Topic: ${topic}.\n` +
    (keywords ? `Target keywords to weave in naturally: ${keywords}.\n` : '') +
    (audience ? `Target audience: ${audience}.\n` : '') +
    (tone ? `Tone: ${tone}.\n` : '') +
    (instruction ? `Extra instruction from the merchant: ${instruction}.\n` : '') +
    'Write the blog post JSON now.';

  try {
    const { provider, data } = await runAi(company, {
      system,
      user,
      json: true,
      maxTokens: 4000,
    });
    const out = {
      title: String(data?.title || '').slice(0, 200),
      slug: slugify(data?.slug || data?.title || ''),
      excerpt: String(data?.excerpt || '').slice(0, 400),
      body: String(data?.body || ''),
      category: String(data?.category || '').slice(0, 80),
      seo: {
        title: String(data?.seoTitle || '').slice(0, 70),
        description: String(data?.seoDescription || '').slice(0, 180),
        keywords: String(data?.seoKeywords || '').slice(0, 400),
        ogImageUrl: '',
      },
    };
    res.json({ provider, post: out });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

export const createBlogPost = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = pickWritable(req.body || {});
  if (!data.title || !data.title.trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }
  const baseSlug =
    (req.body && typeof req.body.slug === 'string' && req.body.slug.trim()) ||
    data.title;
  let slug = slugify(baseSlug);
  if (!slug) slug = slugify(`post-${Date.now()}`);

  // Resolve collisions by suffixing -2, -3, etc.
  let i = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const candidate = i === 1 ? slug : `${slug}-${i}`;
    const exists = await BlogPost.findOne({ companyId, slug: candidate })
      .select('_id')
      .lean();
    if (!exists) {
      slug = candidate;
      break;
    }
    i++;
    if (i > 50) {
      slug = `${slug}-${Date.now()}`;
      break;
    }
  }

  const doc = await BlogPost.create({ companyId, slug, ...data });
  res.status(201).json({ item: shape(doc) });
});

// PUT /api/blog-posts/:id
export const updateBlogPost = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = pickWritable(req.body || {});
  if (req.body?.slug) {
    const newSlug = slugify(req.body.slug);
    if (newSlug) {
      const collision = await BlogPost.findOne({
        companyId,
        slug: newSlug,
        _id: { $ne: req.params.id },
      })
        .select('_id')
        .lean();
      if (collision) {
        return res.status(409).json({ error: 'Slug already in use.' });
      }
      data.slug = newSlug;
    }
  }
  const doc = await BlogPost.findOneAndUpdate(
    { _id: req.params.id, companyId },
    { $set: data },
    { new: true, runValidators: true },
  );
  if (!doc) return res.status(404).json({ error: 'Blog post not found.' });
  res.json({ item: shape(doc) });
});

// DELETE /api/blog-posts/:id
export const deleteBlogPost = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const out = await BlogPost.deleteOne({ _id: req.params.id, companyId });
  if (out.deletedCount === 0) {
    return res.status(404).json({ error: 'Blog post not found.' });
  }
  res.json({ ok: true });
});

// GET /api/blog-posts/:id/fake — a post's fake-metric settings + real counts.
export const getBlogFake = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = await getBlogFakeSettings({ companyId, postId: req.params.id });
  if (!data) return res.status(404).json({ error: 'Blog post not found.' });
  res.json(data);
});

// PUT /api/blog-posts/:id/fake — update fake numbers { enabled?, views?, impressions?, reactions? }.
export const setBlogFake = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = await setBlogFakeSettings({
    companyId,
    postId: req.params.id,
    patch: req.body || {},
  });
  if (!data) return res.status(404).json({ error: 'Blog post not found.' });
  res.json(data);
});

// GET /api/blog-posts/categories — quick helper for the editor's
// category dropdown so authors can pick from existing categories.
export const listBlogCategories = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const cats = await BlogPost.distinct('category', {
    companyId,
    category: { $ne: '' },
  });
  res.json({ items: cats.sort() });
});

// ─── Comment moderation ──────────────────────────────────────────

// GET /api/blog-posts/comments?postId=&status=
export const listBlogComments = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const { postId, status } = req.query;
  const items = await listCommentsForModeration({
    companyId,
    postId: postId || undefined,
    status: status || undefined,
  });
  res.json({ items });
});

// PUT /api/blog-posts/comments/:id  { status }
export const moderateBlogComment = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const status = String(req.body?.status || '');
  const item = await setCommentStatus({
    companyId,
    commentId: req.params.id,
    status,
  });
  if (!item) return res.status(404).json({ error: 'Comment not found.' });
  res.json({ item });
});

// DELETE /api/blog-posts/comments/:id
export const deleteBlogComment = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const ok = await deleteComment({ companyId, commentId: req.params.id });
  if (!ok) return res.status(404).json({ error: 'Comment not found.' });
  res.json({ ok: true });
});
