import { asyncHandler } from '../middleware/asyncHandler.js';
import { PageContent } from '../models/pageContent.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import {
  PAGE_SCHEMAS,
  getPageSchema,
  buildDefaultSections,
  mergeSectionsWithSchema,
} from '../services/pageSchema.registry.js';
import {
  savePageImageBuffer,
  deletePageImageByUrl,
} from '../services/mirror/imageMirror.service.js';
import { fetchRemoteImage } from '../services/remoteImage.service.js';
import { listAgeParents } from '../services/storefrontProduct.service.js';
import { revalidateStorefront } from '../services/storefrontRevalidate.service.js';

// Portal-side CRUD for storefront page content. The merchant uses
// these endpoints to view the grid of pages, open a page editor,
// and save section / block overrides per tenant.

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
    kind: doc.kind,
    title: doc.title,
    routePath: doc.routePath,
    category: doc.category,
    sections: doc.sections || {},
    sectionsBn: doc.sectionsBn || {},
    blocks: doc.blocks || [],
    seo: doc.seo || { title: '', description: '', keywords: '', ogImageUrl: '' },
    status: doc.status,
    publishedAt: doc.publishedAt,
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

// GET /api/page-content
// Returns the full grid of pages for the portal — KNOWN pages (from
// the schema registry) plus any CUSTOM pages the merchant has added.
// Known pages are surfaced even when the merchant hasn't customised
// them yet so the grid always shows the standard set.
export const listPageContent = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const saved = await PageContent.find({ companyId }).lean();
  const savedBySlug = new Map(saved.map((p) => [p.slug, p]));

  // Known pages first — augment with savedAt / hasOverrides flags.
  const knownItems = PAGE_SCHEMAS.map((schema) => {
    const savedDoc = savedBySlug.get(schema.slug);
    return {
      slug: schema.slug,
      title: savedDoc?.title || schema.title,
      routePath: schema.routePath,
      category: schema.category,
      kind: 'fixed',
      description: schema.description || '',
      status: savedDoc?.status || 'published',
      hasOverrides: !!savedDoc,
      updatedAt: savedDoc?.updatedAt || null,
    };
  });

  // Custom pages — not in the schema registry, only exist in the DB.
  const knownSlugs = new Set(PAGE_SCHEMAS.map((s) => s.slug));
  const customItems = saved
    .filter((p) => p.kind === 'custom' && !knownSlugs.has(p.slug))
    .map((p) => ({
      slug: p.slug,
      title: p.title,
      routePath: p.routePath || `/pages/${p.slug}`,
      category: 'custom',
      kind: 'custom',
      description: '',
      status: p.status,
      hasOverrides: true,
      updatedAt: p.updatedAt,
    }));

  res.json({ items: [...knownItems, ...customItems] });
});

// GET /api/page-content/:slug
// Returns the schema (for the editor to render fields) + the saved
// sections (or schema defaults if not yet customised).
export const getPageContent = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const slug = String(req.params.slug || '').toLowerCase();

  const schema = getPageSchema(slug);
  const saved = await PageContent.findOne({ companyId, slug }).lean();

  if (!schema && !saved) {
    return res.status(404).json({ error: 'Page not found.' });
  }

  // Merge: ensure every schema field has a value (default or saved).
  const sections = schema
    ? mergeSectionsWithSchema(slug, saved?.sections)
    : saved?.sections || {};

  res.json({
    schema: schema || null,
    page: saved
      ? shape(saved)
      : {
          // No saved override yet — return a stub the editor can
          // start from. id stays null so the portal knows to POST
          // (create) instead of PUT (update) on first save.
          id: null,
          slug,
          kind: 'fixed',
          title: schema?.title || slug,
          routePath: schema?.routePath || '',
          category: schema?.category || 'content',
          sections,
          blocks: [],
          seo: { title: '', description: '', keywords: '', ogImageUrl: '' },
          status: 'published',
          publishedAt: null,
          createdAt: null,
          updatedAt: null,
        },
    sections,
  });
});

function pickWritable(body) {
  const out = {};
  for (const f of [
    'title',
    'sections',
    'sectionsBn',
    'blocks',
    'status',
    'routePath',
  ]) {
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

// PUT /api/page-content/:slug
// Upsert. For known pages we trust the slug and create the doc on
// first save. For custom pages the merchant creates via POST first,
// then this updates by slug.
export const upsertPageContent = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const slug = String(req.params.slug || '').toLowerCase();
  const schema = getPageSchema(slug);

  const data = pickWritable(req.body || {});
  const kind = schema ? 'fixed' : 'custom';

  // Defaults inferred from the schema for known pages so first
  // save still has the right title / route / category set.
  const seed = schema
    ? {
        title: data.title || schema.title,
        routePath: data.routePath || schema.routePath,
        category: schema.category,
        kind,
      }
    : { kind: 'custom' };

  const doc = await PageContent.findOneAndUpdate(
    { companyId, slug },
    {
      $set: { ...data, ...seed },
      $setOnInsert: { companyId, slug },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true },
  );

  // Drop the storefront's cached copy so the edit shows immediately.
  // The storefront tags its page-content fetch `page:<slug>`; chrome
  // (header/footer) renders on every page, so revalidate by path too.
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  const routePath = doc.routePath || schema?.routePath || '';
  revalidateStorefront({
    tag: `page:${slug}`,
    path: routePath && routePath !== '__chrome__' ? routePath : '/',
    companySlug: company?.slug,
  });

  res.json({ page: shape(doc) });
});

// POST /api/page-content
// Create a CUSTOM page. Slug is derived from the title (or supplied
// explicitly) and made unique with a numeric suffix on collision.
export const createCustomPage = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const title = String(req.body?.title || '').trim();
  if (!title) {
    return res.status(400).json({ error: 'Title is required.' });
  }
  const baseSlug = slugify(req.body?.slug || title);
  if (!baseSlug) {
    return res.status(400).json({ error: 'Invalid slug.' });
  }
  // Reserve every known slug so a custom page can't shadow a system
  // page. The merchant has to use a fresh slug.
  if (getPageSchema(baseSlug)) {
    return res
      .status(409)
      .json({ error: 'That slug is reserved for a system page.' });
  }

  let slug = baseSlug;
  let i = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const candidate = i === 1 ? slug : `${slug}-${i}`;
    const exists = await PageContent.findOne({ companyId, slug: candidate })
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

  const doc = await PageContent.create({
    companyId,
    slug,
    kind: 'custom',
    title,
    routePath: `/pages/${slug}`,
    category: 'custom',
    sections: {},
    blocks: [],
  });
  res.status(201).json({ page: shape(doc) });
});

// DELETE /api/page-content/:slug
// Only allowed for custom pages. Known pages can't be deleted —
// they're tied to a code route. Use PUT with empty sections to
// effectively "reset" a known page back to the schema defaults.
export const deletePageContent = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const slug = String(req.params.slug || '').toLowerCase();
  if (getPageSchema(slug)) {
    return res
      .status(400)
      .json({ error: 'System pages cannot be deleted. Reset its sections instead.' });
  }
  const out = await PageContent.deleteOne({ companyId, slug, kind: 'custom' });
  if (out.deletedCount === 0) {
    return res.status(404).json({ error: 'Page not found.' });
  }
  res.json({ ok: true });
});

// GET /api/page-content/_schemas
// Convenience: returns the entire schema registry. The portal
// editor reads this once to know which field types to render.
export const listPageSchemas = asyncHandler(async (req, res) => {
  res.json({ items: PAGE_SCHEMAS });
});

// POST /api/page-content/_upload-image  (multipart, field "file")
// Stores a page image directly on our server under the company's
// uploads/<slug>/pages folder and returns its public URL so the
// editor can set it on an image field. No remote URLs needed.
export const uploadPageImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  // Image folder is keyed by the immutable company _id (not slug).
  const key = company?._id ? String(company._id) : '';
  if (!key) {
    return res.status(400).json({ error: 'No active company.' });
  }
  const url = savePageImageBuffer(key, req.file.buffer, req.file.originalname);
  res.json({ url });
});

// GET /api/page-content/_age-pages
// The merchant's age "pages" (the /shop-by-age/<slug> parent
// categories), so the editor can offer a clean per-age banner picker.
export const listAgePages = asyncHandler(async (req, res) => {
  try {
    const items = await listAgeParents();
    res.json({ items });
  } catch {
    res.json({ items: [] });
  }
});

// POST /api/page-content/_import-image  { url, token?, fileId? }
// Downloads an image from a remote link — a direct URL or a Google
// Drive / Dropbox / OneDrive share link — and re-hosts it on our server
// so it loads on the storefront like any other upload. `token` + `fileId`
// come from the Google Drive picker (OAuth) for private files.
export const importPageImage = asyncHandler(async (req, res) => {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  // Image folder is keyed by the immutable company _id (not slug).
  const key = company?._id ? String(company._id) : '';
  if (!key) {
    return res.status(400).json({ error: 'No active company.' });
  }
  const url = String(req.body?.url || '').trim();
  const token = req.body?.token ? String(req.body.token) : undefined;
  const fileId = req.body?.fileId ? String(req.body.fileId) : undefined;
  if (!url && !(token && fileId)) {
    return res.status(400).json({ error: 'Provide an image link.' });
  }
  try {
    const { buffer, name } = await fetchRemoteImage(url, {
      bearerToken: token,
      driveFileId: fileId,
    });
    const stored = savePageImageBuffer(key, buffer, name);
    res.json({ url: stored });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not import that image.' });
  }
});

// DELETE /api/page-content/_image?url=...
// Removes a page image we stored from disk. No-op for external URLs.
export const deletePageImage = asyncHandler(async (req, res) => {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  // Image folder is keyed by the immutable company _id (not slug).
  const key = company?._id ? String(company._id) : '';
  if (!key) {
    return res.status(400).json({ error: 'No active company.' });
  }
  const url = String(req.query.url || req.body?.url || '');
  const deleted = deletePageImageByUrl(key, url);
  res.json({ deleted });
});
