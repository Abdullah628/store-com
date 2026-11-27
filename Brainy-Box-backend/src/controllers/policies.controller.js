import { asyncHandler } from '../middleware/asyncHandler.js';
import { Policy } from '../models/policy.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';

// Portal-side CRUD for policy pages. Mounted behind requireAuth +
// requireCompany. Public read endpoint lives in
// publicStorefront.controller.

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
    intro: doc.intro || '',
    body: doc.body || '',
    status: doc.status,
    publishedAt: doc.publishedAt,
    seo: doc.seo || { title: '', description: '', keywords: '' },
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
    .slice(0, 80);
}

function pickWritable(body) {
  const out = {};
  for (const f of ['title', 'intro', 'body', 'status']) {
    if (body[f] != null) out[f] = body[f];
  }
  if (body.seo && typeof body.seo === 'object') {
    out.seo = {
      title: String(body.seo.title || '').slice(0, 70),
      description: String(body.seo.description || '').slice(0, 180),
      keywords: String(body.seo.keywords || '').slice(0, 400),
    };
  }
  if (out.status && !['draft', 'published'].includes(out.status)) {
    delete out.status;
  }
  return out;
}

export const listPolicies = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const items = await Policy.find({ companyId })
    .sort({ updatedAt: -1 })
    .lean();
  res.json({ items: items.map(shape) });
});

export const getPolicy = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const doc = await Policy.findOne({ _id: req.params.id, companyId });
  if (!doc) return res.status(404).json({ error: 'Policy not found.' });
  res.json({ item: shape(doc) });
});

export const createPolicy = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = pickWritable(req.body || {});
  if (!data.title || !data.title.trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }
  const baseSlug =
    (req.body && typeof req.body.slug === 'string' && req.body.slug.trim()) ||
    data.title;
  let slug = slugify(baseSlug);
  if (!slug) slug = slugify(`policy-${Date.now()}`);

  let i = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const candidate = i === 1 ? slug : `${slug}-${i}`;
    const exists = await Policy.findOne({ companyId, slug: candidate })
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
  const doc = await Policy.create({ companyId, slug, ...data });
  res.status(201).json({ item: shape(doc) });
});

export const updatePolicy = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const data = pickWritable(req.body || {});
  if (req.body?.slug) {
    const newSlug = slugify(req.body.slug);
    if (newSlug) {
      const collision = await Policy.findOne({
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
  const doc = await Policy.findOneAndUpdate(
    { _id: req.params.id, companyId },
    { $set: data },
    { new: true, runValidators: true },
  );
  if (!doc) return res.status(404).json({ error: 'Policy not found.' });
  res.json({ item: shape(doc) });
});

export const deletePolicy = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const out = await Policy.deleteOne({ _id: req.params.id, companyId });
  if (out.deletedCount === 0) {
    return res.status(404).json({ error: 'Policy not found.' });
  }
  res.json({ ok: true });
});
