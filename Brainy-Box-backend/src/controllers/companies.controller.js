import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { hashApiKey } from '../utils/crypto.js';
import {
  invalidateWooClient,
} from '../services/woo.service.js';
import { invalidatePathaoTenant } from '../services/pathao.service.js';
import { invalidateSteadfastTenant } from '../services/steadfast.service.js';
import { invalidateEmailTransport } from '../services/email.service.js';
import { ensureDefaultTemplatesForCompany } from '../services/seedEmailTemplates.js';
import {
  ensureStorageFolder,
  renameCompanyFolder,
} from '../services/mirror/imageMirror.service.js';
import { invalidateAll } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import { revalidateStorefront } from '../services/storefrontRevalidate.service.js';
import { generateFaviconIco } from '../services/faviconIco.service.js';
import { generateAppleTouchIcon } from '../services/appleTouchIcon.service.js';

const ENCRYPTED_FIELDS = [
  'wooConsumerKey',
  'wooConsumerSecret',
  'wpAppPassword',
  'pathaoClientId',
  'pathaoClientSecret',
  'pathaoPassword',
  'steadfastApiKey',
  'steadfastSecretKey',
  'smtpPassword',
  'whatsappAccessToken',
  'facebookPageAccessToken',
  'facebookAppSecret',
  // AI providers
  'anthropicApiKey',
  'groqApiKey',
  'pagespeedApiKey',
  // Server-side conversion tracking (GA4 Measurement Protocol / Meta CAPI
  // / TikTok Events API) — write-capable ad-account credentials.
  'ga4ApiSecret',
  'metaCapiAccessToken',
  'tiktokEventsApiAccessToken',
];

const PLAINTEXT_FIELDS = [
  'name',
  'slug',
  'logoUrl',
  'faviconUrl',
  'isActive',
  'storeAddress',
  'storePhone',
  'internalOrderAlertEmail',
  'wooUrl',
  'wooVersion',
  'seoLocation',
  'ga4MeasurementId',
  'aiModel',
  'wpUsername',
  'pathaoBaseUrl',
  'pathaoUsername',
  'pathaoStoreId',
  'steadfastBaseUrl',
  'defaultCourier',
  'costMetaKey',
  'pathaoConsignmentMetaKey',
  'lowStockThreshold',
  // Delivery rates
  'shippingInsideDhaka',
  'shippingOutsideDhaka',
  // Email / SMTP
  'emailEnabled',
  'smtpHost',
  'smtpPort',
  'smtpSecure',
  'smtpUser',
  'emailFromName',
  'emailFromAddress',
  'emailReplyTo',
  // WhatsApp
  'whatsappEnabled',
  'whatsappProvider',
  'whatsappPhoneNumberId',
  'whatsappBusinessAccountId',
  'whatsappFromNumber',
  // Facebook
  'facebookEnabled',
  'facebookPageId',
  'facebookAppId',
  // ── Storefront (customer-facing ecom) ──
  // Plain text + boolean only. Hex colours are stored in the nested
  // storefrontTheme object handled below. Long-form HTML (about
  // content) goes through unchanged — the editor produces sanitised
  // HTML, so we trust it the same way we trust email-template bodies.
  'storefrontEnabled',
  'storefrontTagline',
  'storefrontHeroBannerUrl',
  'storefrontAboutContent',
  'storefrontContactEmail',
  'storefrontContactPhone',
  'storefrontContactAddress',
  'storefrontDefaultLocale',
  // Nested objects accepted as-is — Mongoose validates the inner
  // shape via the sub-schemas declared on the Company model.
  'storefrontSocial',
  'storefrontSeo',
  'storefrontTheme',
  'storefrontTracking',
  'leadCapturePopup',
];

// Tenant-scoped variant — when an owner/manager edits their OWN company,
// they shouldn't be able to flip slug / isActive (those are master-only
// platform-level controls) or rename the company freely. Allow everything
// else through.
const PLAINTEXT_FIELDS_SELF = PLAINTEXT_FIELDS.filter(
  (f) => f !== 'slug' && f !== 'isActive',
);

function pickUpdates(body, { allowSlugAndActive = true } = {}) {
  const updates = {};
  const fields = allowSlugAndActive ? PLAINTEXT_FIELDS : PLAINTEXT_FIELDS_SELF;
  for (const f of fields) {
    if (body[f] !== undefined) updates[f] = body[f];
  }
  // Encrypted fields are accepted only when present and non-empty. The
  // model's setter encrypts on assignment. Empty string = "leave unchanged".
  for (const f of ENCRYPTED_FIELDS) {
    if (body[f] !== undefined && body[f] !== '') updates[f] = body[f];
  }
  if (updates.slug) updates.slug = String(updates.slug).toLowerCase().trim();
  if (updates.lowStockThreshold != null) {
    updates.lowStockThreshold = Math.max(0, Number(updates.lowStockThreshold));
  }
  // Delivery rates — non-negative numbers.
  if (updates.shippingInsideDhaka != null) {
    updates.shippingInsideDhaka = Math.max(0, Number(updates.shippingInsideDhaka) || 0);
  }
  if (updates.shippingOutsideDhaka != null) {
    updates.shippingOutsideDhaka = Math.max(0, Number(updates.shippingOutsideDhaka) || 0);
  }
  if (updates.smtpPort != null) {
    updates.smtpPort = Number(updates.smtpPort) || 587;
  }
  return updates;
}

function bustClientCaches(companyId) {
  invalidateWooClient(companyId);
  invalidatePathaoTenant(companyId);
  invalidateSteadfastTenant(companyId);
  invalidateEmailTransport(companyId);
  // Wipe any tenant-scoped dashboard / products / orders cached entries.
  invalidateAll('dashboard:').catch(() => {});
  invalidateAll('products:').catch(() => {});
  invalidateAll('orders:').catch(() => {});
}

export const listCompanies = asyncHandler(async (req, res) => {
  const items = await Company.find().sort({ name: 1 });
  res.json({ count: items.length, items });
});

export const getCompany = asyncHandler(async (req, res) => {
  const c = await Company.findById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Company not found' });
  res.json(c);
});

export const createCompany = asyncHandler(async (req, res) => {
  const updates = pickUpdates(req.body || {});
  if (!updates.name || !updates.slug) {
    return res.status(400).json({ error: 'name and slug are required' });
  }
  const exists = await Company.findOne({ slug: updates.slug });
  if (exists) {
    return res.status(409).json({ error: 'A company with this slug already exists' });
  }
  const created = await Company.create(updates);
  // Auto-create the per-company storage folder tree (products /
  // categories / pages / pathao) + the defensive .gitignore so
  // mirror image downloads have a home from day one.
  try {
    // Folder is keyed by the immutable company _id (not slug).
    ensureStorageFolder(String(created._id));
  } catch (err) {
    logger.warn(`[storage] folder create failed for ${created.slug}: ${err.message}`);
  }
  res.status(201).json(created);

  // Seed the default email / whatsapp / facebook template library so the
  // new tenant has one ready-to-edit template per kind. Fire-and-forget
  // after the response so company creation never blocks on template insert.
  ensureDefaultTemplatesForCompany(created._id)
    .then(({ created: n }) => {
      if (n > 0) {
        logger.info(`[seedTemplates] seeded ${n} templates for ${created.slug}`);
      }
    })
    .catch((err) =>
      logger.warn(`[seedTemplates] failed for ${created.slug}: ${err.message}`),
    );
});

export const updateCompany = asyncHandler(async (req, res) => {
  const updates = pickUpdates(req.body || {});
  const c = await Company.findById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Company not found' });
  Object.assign(c, updates);
  await c.save();
  // NOTE: image folders are keyed by the immutable company _id, so a slug
  // change no longer orphans images — nothing to rename here.
  bustClientCaches(c._id);
  res.json(c);
});

// ─── Branding upload (logo / favicon) ─────────────────────────────────────
const ALLOWED_LOGO_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
  'image/gif',
]);
const ALLOWED_FAVICON_MIME = new Set([
  'image/png',
  'image/webp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
  'image/jpeg',
]);

function brandingDir(companyId) {
  return path.join(process.cwd(), 'uploads', 'branding', String(companyId));
}
function publicBrandingUrl(companyId, filename) {
  return `/api/uploads/branding/${companyId}/${filename}`;
}

export const uploadBranding = asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  if (!['logo', 'favicon'].includes(kind)) {
    return res.status(400).json({ error: 'kind must be "logo" or "favicon"' });
  }
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const allowed = kind === 'favicon' ? ALLOWED_FAVICON_MIME : ALLOWED_LOGO_MIME;
  if (!allowed.has(req.file.mimetype)) {
    return res
      .status(400)
      .json({ error: `Unsupported file type for ${kind}: ${req.file.mimetype}` });
  }

  const company = await Company.findById(req.params.id);
  if (!company) return res.status(404).json({ error: 'Company not found' });

  const dir = brandingDir(company._id);
  fs.mkdirSync(dir, { recursive: true });

  // Use stable filenames per kind so repeated uploads overwrite the prior
  // file (no orphaned junk on disk). Keep extension from original name.
  const ext = path.extname(req.file.originalname || '').toLowerCase() || '.png';
  const filename = `${kind}${ext}`;
  // Clean any prior files for this kind with a different extension.
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith(`${kind}.`))) {
    if (f !== filename) {
      try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ }
    }
  }
  fs.writeFileSync(path.join(dir, filename), req.file.buffer);

  const baseUrl = publicBrandingUrl(company._id, filename);
  if (kind === 'logo') {
    // Cache-bust by appending a timestamp query — same URL string each
    // upload would otherwise be cached by the browser. Logo is only ever
    // shown inside our own portal/storefront UI, so a changing URL has
    // no downstream cost.
    company.logoUrl = `${baseUrl}?v=${Date.now()}`;
  } else {
    // Favicon gets NO cache-busting query — Google explicitly documents
    // that a favicon URL should stay stable across re-uploads, or its
    // crawler/cache can lag or fail to pick up changes at all. The
    // filename itself is already stable (overwritten in place above), so
    // the bare path never needs to change. Browsers may hold a stale
    // favicon in cache for a bit after a re-upload — an acceptable
    // tradeoff since favicon changes are rare, unlike logo edits.
    company.faviconUrl = baseUrl;
    // Also generate a favicon.ico alongside it — a classic multi-
    // resolution fallback for maximum legacy/edge-case compatibility
    // (old browser tab restores hitting a bare /favicon.ico, etc).
    // Best-effort: the SVG/PNG the merchant uploaded is already usable
    // on its own, so a failure here never blocks the upload.
    await generateFaviconIco(path.join(dir, filename), dir);
    // And a raster apple-touch-icon FROM THE FAVICON. Without this the
    // storefront had to fall back to the company logo for that rel,
    // which is why Chrome showed the logo as the site icon.
    await generateAppleTouchIcon(path.join(dir, filename), dir);
  }
  await company.save();
  res.json(company);
});

export const deleteCompany = asyncHandler(async (req, res) => {
  const c = await Company.findById(req.params.id);
  if (!c) return res.status(404).json({ error: 'Company not found' });
  // Soft-delete by deactivating. A hard delete would orphan users +
  // expenses + cost lots, which we don't want by accident.
  c.isActive = false;
  await c.save();
  bustClientCaches(c._id);
  res.json({ ok: true, deactivated: true, id: String(c._id) });
});

// ─── Tenant-scoped (current company, accessed from the profile dropdown) ──

function canEditOwnCompany(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

export const getMyCompany = asyncHandler(async (req, res) => {
  res.json(req.company.toJSON());
});

// Theme / appearance is stored on the company so every user in the
// tenant sees the same look. Anyone in the company can READ it (so the
// theme applies the moment they switch in); only owner / manager can
// SAVE changes.
export const getMyAppearance = asyncHandler(async (req, res) => {
  res.json(req.company.appearance || {});
});

export const updateMyAppearance = asyncHandler(async (req, res) => {
  if (!canEditOwnCompany(req.user.role)) {
    return res
      .status(403)
      .json({ error: 'Owner or manager role required to change appearance' });
  }
  // Whitelist + light validation. Anything else is dropped silently so a
  // misbehaving client can't store arbitrary data on the company doc.
  const incoming = req.body || {};
  const next = { ...(req.company.appearance || {}) };
  if (incoming.theme === 'light' || incoming.theme === 'dark') {
    next.theme = incoming.theme;
  }
  if (typeof incoming.presetId === 'string' && incoming.presetId.length < 40) {
    next.presetId = incoming.presetId;
  }
  if (incoming.overrides && typeof incoming.overrides === 'object') {
    const sanitiseMap = (m) => {
      if (!m || typeof m !== 'object') return {};
      const out = {};
      for (const [k, v] of Object.entries(m)) {
        if (
          typeof k === 'string' &&
          k.length < 40 &&
          typeof v === 'string' &&
          /^#[0-9a-fA-F]{6}$/.test(v)
        ) {
          out[k] = v;
        }
      }
      return out;
    };
    next.overrides = {
      light: sanitiseMap(incoming.overrides.light),
      dark: sanitiseMap(incoming.overrides.dark),
    };
  }
  if (
    incoming.componentDesigns &&
    typeof incoming.componentDesigns === 'object'
  ) {
    const out = {};
    for (const [k, v] of Object.entries(incoming.componentDesigns)) {
      if (
        typeof k === 'string' &&
        k.length < 40 &&
        typeof v === 'string' &&
        v.length < 40
      ) {
        out[k] = v;
      }
    }
    next.componentDesigns = out;
  }
  if (
    typeof incoming.toastPosition === 'string' &&
    incoming.toastPosition.length < 40
  ) {
    next.toastPosition = incoming.toastPosition;
  }
  req.company.appearance = next;
  // Mongoose Mixed fields don't auto-detect mutations.
  req.company.markModified('appearance');
  await req.company.save();
  res.json(next);
});

export const updateMyCompany = asyncHandler(async (req, res) => {
  if (!canEditOwnCompany(req.user.role)) {
    return res
      .status(403)
      .json({ error: 'Owner or manager role required to edit company settings' });
  }
  const updates = pickUpdates(req.body || {}, { allowSlugAndActive: false });
  Object.assign(req.company, updates);
  await req.company.save();
  bustClientCaches(req.company._id);
  // Drop the storefront's cached tenant info so social links, contact,
  // logo, SEO defaults, theme etc. reflect immediately instead of after
  // the 5-minute ISR window.
  revalidateStorefront({ tag: 'tenant-info', companySlug: req.company.slug });
  res.json(req.company.toJSON());
});

export const uploadMyCompanyBranding = asyncHandler(async (req, res) => {
  if (!canEditOwnCompany(req.user.role)) {
    return res
      .status(403)
      .json({ error: 'Owner or manager role required to edit company branding' });
  }
  const kind = req.params.kind;
  if (!['logo', 'favicon'].includes(kind)) {
    return res.status(400).json({ error: 'kind must be "logo" or "favicon"' });
  }
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const allowed = kind === 'favicon' ? ALLOWED_FAVICON_MIME : ALLOWED_LOGO_MIME;
  if (!allowed.has(req.file.mimetype)) {
    return res
      .status(400)
      .json({ error: `Unsupported file type for ${kind}: ${req.file.mimetype}` });
  }

  const dir = brandingDir(req.company._id);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(req.file.originalname || '').toLowerCase() || '.png';
  const filename = `${kind}${ext}`;
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith(`${kind}.`))) {
    if (f !== filename) {
      try { fs.unlinkSync(path.join(dir, f)); } catch { /* ignore */ }
    }
  }
  fs.writeFileSync(path.join(dir, filename), req.file.buffer);

  const baseUrl = publicBrandingUrl(req.company._id, filename);
  if (kind === 'logo') {
    // Cache-bust: the logo is only ever shown inside our own portal/
    // storefront UI, so a changing URL has no downstream cost.
    req.company.logoUrl = `${baseUrl}?v=${Date.now()}`;
  } else {
    // No cache-busting for favicon — see uploadBranding() above for why
    // (Google requires a stable favicon URL across re-uploads).
    req.company.faviconUrl = baseUrl;
    // Also generate a favicon.ico alongside it — see uploadBranding().
    await generateFaviconIco(path.join(dir, filename), dir);
  }
  await req.company.save();
  // New logo/favicon → refresh the storefront's cached tenant info.
  revalidateStorefront({ tag: 'tenant-info', companySlug: req.company.slug });
  res.json(req.company.toJSON());
});

function generateAgentApiKey() {
  return `bbagent_${crypto.randomBytes(24).toString('base64url')}`;
}

// GET /api/my-company/agent-key — status only. `agentApiKeyHash` has
// `select: false` on the schema and `req.company` (loaded by requireAuth)
// never opts into it, so this re-fetches just that one field rather than
// widening what every staff request pulls back. Never returns the key or
// its hash — just whether one is set, same "xxxSet" convention as every
// other secret on this model.
export const getMyAgentApiKeyStatus = asyncHandler(async (req, res) => {
  const doc = await Company.findById(req.company._id).select('+agentApiKeyHash');
  res.json({ configured: !!doc?.agentApiKeyHash });
});

// POST /api/my-company/agent-key — self-service equivalent of
// `npm run agent:key -- <slug> [--rotate]` (scripts/agentApiKey.js), so an
// owner/manager doesn't need server access to get or rotate the Agent API
// key for their own company. Always overwrites — there's no separate
// "first time" vs "rotate" mode since the old plaintext is never
// recoverable either way, so the portal shows one button and a warning
// when a key already exists. Only the SHA-256 hash is ever stored; the
// plaintext is returned exactly once, here.
export const regenerateMyAgentApiKey = asyncHandler(async (req, res) => {
  if (!canEditOwnCompany(req.user.role)) {
    return res
      .status(403)
      .json({ error: 'Owner or manager role required to manage the Agent API key' });
  }
  const key = generateAgentApiKey();
  await Company.updateOne(
    { _id: req.company._id },
    { $set: { agentApiKeyHash: hashApiKey(key) } },
  );
  res.json({ key });
});
