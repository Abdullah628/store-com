import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import {
  EmailTemplate,
  EMAIL_TEMPLATE_CHANNELS,
} from '../models/emailTemplate.model.js';
import { EmailTemplateKind } from '../models/emailTemplateKind.model.js';
import { EmailLog } from '../models/emailLog.model.js';
import {
  categoryQuery,
  categoryOf,
  categoryLabelOf,
  emailLogCategoryOptions,
} from '../services/emailLogCategory.service.js';
import { EmailSuppression } from '../models/emailSuppression.model.js';
import {
  sendEmail,
  renderTemplate,
  verifySmtp,
  invalidateEmailTransport,
  findEmailSender,
} from '../services/email.service.js';
import { ensureDefaultTemplatesForCompany } from '../services/seedEmailTemplates.js';
import { ensureSystemKindsForCompany } from '../services/seedEmailTemplateKinds.js';
import {
  buildTemplateVars,
  sampleTemplateVars,
} from '../services/templateVars.js';
import { getTopSellingProductsHtml } from '../services/emailTopProducts.service.js';
import { writeDiff } from '../services/activityDiff.js';

// Per-company kind validation. Returns the kind record when the slug
// is registered, null when it isn't.
async function findKind(companyId, slug) {
  if (!slug) return null;
  return EmailTemplateKind.findOne({
    companyId,
    slug: String(slug).toLowerCase().trim(),
  }).lean();
}

// Generate a unique slug for a new kind from a free-form label. We
// pick the first non-conflicting `${base}_${n}` variant so two custom
// kinds with the same label don't collide.
async function uniqueSlugFromLabel(companyId, label) {
  const base = String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50) || 'kind';
  // Slug must start with a letter — prefix when label starts with digits.
  const safeBase = /^[a-z]/.test(base) ? base : `k_${base}`;
  let candidate = safeBase;
  let n = 1;
  // Cap at 20 tries — past that something is very wrong.
  for (let i = 0; i < 20; i++) {
    const exists = await EmailTemplateKind.exists({
      companyId,
      slug: candidate,
    });
    if (!exists) return candidate;
    n += 1;
    candidate = `${safeBase}_${n}`;
  }
  throw new Error('Could not generate a unique slug for kind');
}
const SETTINGS_FIELDS = [
  'emailEnabled',
  'smtpHost',
  'smtpPort',
  'smtpSecure',
  'smtpUser',
  'emailFromName',
  'emailFromAddress',
  'emailReplyTo',
];

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}
// Managers were promoted to owner-equivalent — they can edit SMTP
// settings, send test emails, and otherwise act as owners.
function isOwnerOrMaster(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

// ─── Settings ──────────────────────────────────────────────────────────────
export const getSettings = asyncHandler(async (req, res) => {
  // toJSON already strips encrypted password and exposes `smtpPasswordSet`.
  res.json(req.company.toJSON());
});

// Live HTML for the {{topProducts}} variable so the template editor can
// preview the real product row (actual images / names / prices) instead
// of a static sample. Returns '' when there are no qualifying products.
export const previewTopProducts = asyncHandler(async (req, res) => {
  const html = await getTopSellingProductsHtml(req.company);
  res.json({ html });
});

export const updateSettings = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const updates = {};
  for (const f of SETTINGS_FIELDS) {
    if (req.body[f] !== undefined) updates[f] = req.body[f];
  }
  // Only assign smtpPassword if a non-empty value was sent — empty string =
  // "leave unchanged" so the operator can edit other fields without
  // re-typing the password.
  if (req.body.smtpPassword) {
    updates.smtpPassword = req.body.smtpPassword;
  }
  if (typeof updates.smtpPort === 'string') {
    updates.smtpPort = Number(updates.smtpPort) || 587;
  }
  Object.assign(req.company, updates);
  await req.company.save();
  invalidateEmailTransport(req.company._id);
  res.json(req.company.toJSON());
});

export const testSmtp = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  try {
    await verifySmtp(req.company);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

export const sendTestEmail = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const { to } = req.body || {};
  if (!to) {
    return res.status(400).json({ error: 'Recipient email is required' });
  }
  const log = await sendEmail(req.company, {
    to,
    subject: `Test email from ${req.company.name}`,
    html: `<p>This is a test email from your BrainyBox portal.</p>
           <p>If you received this, SMTP is configured correctly.</p>
           <hr>
           <p style="color:#64748b;font-size:12px">Sent at ${new Date().toISOString()}</p>`,
    triggeredBy: 'manual',
    sentBy: req.user._id,
  });
  res.json({ ok: true, log });
});

// ─── Templates ─────────────────────────────────────────────────────────────
export const listTemplates = asyncHandler(async (req, res) => {
  // Ensure every system kind exists for this company. Idempotent —
  // no-op when seeded already. Lets brand-new companies (and
  // pre-existing ones that haven't visited the page yet) see the full
  // canonical list on first load.
  await ensureSystemKindsForCompany(req.company._id);
  const q = { companyId: req.company._id };
  if (req.query.kind && req.query.kind !== 'all') q.kind = req.query.kind;
  if (req.query.channel && req.query.channel !== 'all') q.channel = req.query.channel;
  const [items, kindRows] = await Promise.all([
    EmailTemplate.find(q).sort({ updatedAt: -1 }),
    EmailTemplateKind.find({ companyId: req.company._id })
      .sort({ isSystem: -1, label: 1 })
      .lean(),
  ]);
  // Per-kind in-use count so the frontend can disable delete on kinds
  // that still have templates. Aggregated in a single query so we
  // don't fan out N queries when the catalog is large.
  const usage = await EmailTemplate.aggregate([
    { $match: { companyId: req.company._id } },
    { $group: { _id: '$kind', count: { $sum: 1 } } },
  ]);
  const usageBySlug = new Map(usage.map((u) => [u._id, u.count]));
  const kinds = kindRows.map((k) => ({
    id: String(k._id),
    slug: k.slug,
    label: k.label,
    isSystem: !!k.isSystem,
    autoTrigger: !!k.autoTrigger,
    inUse: usageBySlug.get(k.slug) || 0,
  }));
  res.json({
    count: items.length,
    items,
    // Backward compat: also return the bare slug list so any caller
    // that still expects strings keeps working until migrated.
    kinds,
    kindSlugs: kinds.map((k) => k.slug),
    channels: EMAIL_TEMPLATE_CHANNELS,
  });
});

// ─── Template kinds CRUD ───────────────────────────────────────────────────

// GET /email/template-kinds — returns the catalog as full objects.
// Mostly redundant with `listTemplates.kinds` but exists so the
// KindPicker can refresh independently after a create / rename /
// delete without refetching every template.
export const listTemplateKinds = asyncHandler(async (req, res) => {
  await ensureSystemKindsForCompany(req.company._id);
  const [kindRows, usage] = await Promise.all([
    EmailTemplateKind.find({ companyId: req.company._id })
      .sort({ isSystem: -1, label: 1 })
      .lean(),
    EmailTemplate.aggregate([
      { $match: { companyId: req.company._id } },
      { $group: { _id: '$kind', count: { $sum: 1 } } },
    ]),
  ]);
  const usageBySlug = new Map(usage.map((u) => [u._id, u.count]));
  res.json({
    items: kindRows.map((k) => ({
      id: String(k._id),
      slug: k.slug,
      label: k.label,
      isSystem: !!k.isSystem,
      autoTrigger: !!k.autoTrigger,
      inUse: usageBySlug.get(k.slug) || 0,
    })),
  });
});

export const createTemplateKind = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { label } = req.body || {};
  const trimmed = String(label || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'Label is required' });
  }
  // Slug is auto-derived from the label so the operator never has to
  // pick a "machine name" — humans label, the system slug-ifies.
  const slug = await uniqueSlugFromLabel(req.company._id, trimmed);
  try {
    const kind = await EmailTemplateKind.create({
      companyId: req.company._id,
      slug,
      label: trimmed,
      isSystem: false,
      autoTrigger: false,
    });
    res.status(201).json(kind);
  } catch (err) {
    if (err.code === 11000) {
      return res
        .status(409)
        .json({ error: 'A kind with this slug already exists.' });
    }
    throw err;
  }
});

export const renameTemplateKind = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { label } = req.body || {};
  const trimmed = String(label || '').trim();
  if (!trimmed) {
    return res.status(400).json({ error: 'Label is required' });
  }
  const kind = await EmailTemplateKind.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!kind) return res.status(404).json({ error: 'Kind not found' });
  // Slug is intentionally NOT editable — backend code paths match on
  // the slug, so renaming it would silently break order-event emails,
  // automations, etc. Only the human-facing label can change.
  kind.label = trimmed;
  await kind.save();
  res.json(kind);
});

export const deleteTemplateKind = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const kind = await EmailTemplateKind.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!kind) return res.status(404).json({ error: 'Kind not found' });
  if (kind.isSystem) {
    return res.status(400).json({
      error:
        'System kinds are referenced by the backend dispatcher and cannot be deleted. You can rename it instead.',
    });
  }
  // Block deletion when any template still uses this kind — otherwise
  // those templates become orphans referencing a kind that no longer
  // exists. The operator gets a clear instruction in the error
  // message.
  const inUse = await EmailTemplate.countDocuments({
    companyId: req.company._id,
    kind: kind.slug,
  });
  if (inUse > 0) {
    return res.status(400).json({
      error: `Can't delete — ${inUse} template${inUse === 1 ? '' : 's'} still use this kind. Re-kind or delete those first.`,
    });
  }
  await kind.deleteOne();
  res.json({ ok: true });
});

export const getTemplate = asyncHandler(async (req, res) => {
  const t = await EmailTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!t) return res.status(404).json({ error: 'Template not found' });
  res.json(t);
});

export const createTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const {
    name,
    kind = 'custom',
    channel = 'email',
    subject = '',
    body,
    isActive = true,
    autoTrigger = false,
  } = req.body || {};
  // Email requires a subject; whatsapp/facebook don't.
  if (!name?.trim() || !body?.trim() || (channel === 'email' && !subject?.trim())) {
    return res
      .status(400)
      .json({ error: 'name, body, and subject (for email) are required' });
  }
  // Ensure system kinds are seeded, THEN check the chosen slug exists.
  await ensureSystemKindsForCompany(req.company._id);
  const kindRow = await findKind(req.company._id, kind);
  if (!kindRow) {
    return res
      .status(400)
      .json({ error: `Unknown template kind: ${kind}` });
  }
  if (!EMAIL_TEMPLATE_CHANNELS.includes(channel)) {
    return res.status(400).json({ error: `Unknown channel: ${channel}` });
  }
  const t = await EmailTemplate.create({
    companyId: req.company._id,
    name: name.trim(),
    kind,
    channel,
    subject: subject.trim(),
    body,
    isActive,
    autoTrigger: !!autoTrigger,
    createdBy: req.user._id,
  });
  res.status(201).json(t);
});

export const updateTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const updates = {};
  for (const f of [
    'name',
    'kind',
    'channel',
    'subject',
    'body',
    'isActive',
    'autoTrigger',
  ]) {
    if (req.body[f] !== undefined) updates[f] = req.body[f];
  }
  if (updates.autoTrigger !== undefined) updates.autoTrigger = !!updates.autoTrigger;
  if (updates.kind) {
    const kindRow = await findKind(req.company._id, updates.kind);
    if (!kindRow) {
      return res
        .status(400)
        .json({ error: `Unknown template kind: ${updates.kind}` });
    }
  }
  if (updates.channel && !EMAIL_TEMPLATE_CHANNELS.includes(updates.channel)) {
    return res.status(400).json({ error: `Unknown channel: ${updates.channel}` });
  }
  // Pre-update snapshot for the audit diff. `findOneAndUpdate` with
  // `new:true` returns the post-edit doc, so we need a separate read
  // to capture the before-state.
  const before = await EmailTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  }).lean();
  const t = await EmailTemplate.findOneAndUpdate(
    { _id: req.params.id, companyId: req.company._id },
    updates,
    { new: true },
  );
  if (!t) return res.status(404).json({ error: 'Template not found' });
  writeDiff({
    req,
    targetType: 'EmailTemplate',
    targetId: t._id,
    before,
    after: t,
    action: 'email.template.update',
  });
  res.json(t);
});

export const deleteTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const out = await EmailTemplate.findOneAndDelete({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!out) return res.status(404).json({ error: 'Template not found' });
  res.json({ ok: true });
});

// ─── Bulk import (CSV + JSON) ────────────────────────────────────
// Tiny RFC-4180-ish CSV parser. Handles quoted fields (with escaped
// "" quotes), commas inside quotes, and CRLF / LF line endings. No
// dependency on a parser package — the format we accept is small
// and we control both the example download and the parse logic.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = String(text).replace(/^﻿/, ''); // strip BOM
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      // Swallow a CRLF as one line break, not two.
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  // Trailing field / row when the file has no terminating newline.
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop trailing empty rows (a final newline produces one).
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) {
    rows.pop();
  }
  return rows;
}

// Convert a parsed CSV (header row + body rows) into the JSON-style
// objects the rest of the import path expects.
function csvToObjects(rows) {
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim());
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const obj = {};
    for (let j = 0; j < header.length; j++) {
      obj[header[j]] = r[j] != null ? r[j] : '';
    }
    out.push(obj);
  }
  return out;
}

// Single source of truth for the field set + their friendly column
// labels in the CSV / JSON examples. Importer accepts either the
// label or the schema key for flexibility — operators editing the
// CSV in Excel will see the friendly labels and may rename them.
const IMPORT_FIELDS = [
  'name',
  'kind',
  'channel',
  'subject',
  'body',
  'isActive',
  'autoTrigger',
];

function coerceRow(raw) {
  // Read each field with both the snake-case key and a Title-Case
  // variant so a CSV opened in Excel can carry "Subject" or
  // "subject" interchangeably without surprising the operator.
  const pick = (k) => {
    if (raw[k] != null && raw[k] !== '') return raw[k];
    const cap = k[0].toUpperCase() + k.slice(1);
    if (raw[cap] != null && raw[cap] !== '') return raw[cap];
    return '';
  };
  const boolish = (v) => {
    if (typeof v === 'boolean') return v;
    const s = String(v).trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on'].includes(s)) return true;
    if (['false', '0', 'no', 'n', 'off', ''].includes(s)) return false;
    return false;
  };
  return {
    name: String(pick('name') || '').trim(),
    kind: String(pick('kind') || 'custom').toLowerCase().trim(),
    channel: String(pick('channel') || 'email').toLowerCase().trim(),
    subject: String(pick('subject') || '').trim(),
    body: String(pick('body') || ''),
    isActive: raw.isActive === undefined && raw.IsActive === undefined
      ? true
      : boolish(pick('isActive')),
    autoTrigger: boolish(pick('autoTrigger')),
  };
}

export const importTemplates = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  // Two transport options:
  //   1. multipart/form-data file upload (`file` field) — Excel CSVs
  //      drop straight in, no JS-side parsing needed
  //   2. JSON body `{ items: [...] }` — for paste / programmatic use
  let candidates = [];
  if (req.file) {
    const name = (req.file.originalname || '').toLowerCase();
    const text = req.file.buffer.toString('utf8');
    if (name.endsWith('.json') || req.file.mimetype === 'application/json') {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        return res.status(400).json({ error: 'Invalid JSON file' });
      }
      candidates = Array.isArray(parsed) ? parsed : parsed?.items || [];
    } else if (name.endsWith('.csv') || req.file.mimetype === 'text/csv') {
      candidates = csvToObjects(parseCsv(text));
    } else {
      // Fall back to JSON-then-CSV — operators sometimes upload .txt
      // exports without the right extension.
      try {
        const parsed = JSON.parse(text);
        candidates = Array.isArray(parsed) ? parsed : parsed?.items || [];
      } catch {
        candidates = csvToObjects(parseCsv(text));
      }
    }
  } else if (Array.isArray(req.body?.items)) {
    candidates = req.body.items;
  } else if (Array.isArray(req.body)) {
    candidates = req.body;
  }

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return res
      .status(400)
      .json({ error: 'No rows found — upload a CSV/JSON file or POST an items array' });
  }

  await ensureSystemKindsForCompany(req.company._id);

  const created = [];
  const errors = [];
  for (let i = 0; i < candidates.length; i++) {
    const rowNum = i + 2; // header is row 1 for the human-facing error
    const row = coerceRow(candidates[i] || {});
    if (!row.name) {
      errors.push({ row: rowNum, name: row.name || '', error: 'Missing name' });
      continue;
    }
    if (!row.body) {
      errors.push({ row: rowNum, name: row.name, error: 'Missing body' });
      continue;
    }
    if (row.channel === 'email' && !row.subject) {
      errors.push({
        row: rowNum,
        name: row.name,
        error: 'Email templates need a subject',
      });
      continue;
    }
    if (!EMAIL_TEMPLATE_CHANNELS.includes(row.channel)) {
      errors.push({
        row: rowNum,
        name: row.name,
        error: `Unknown channel: ${row.channel}`,
      });
      continue;
    }
    const kindRow = await findKind(req.company._id, row.kind);
    if (!kindRow) {
      errors.push({
        row: rowNum,
        name: row.name,
        error: `Unknown template kind: ${row.kind}`,
      });
      continue;
    }
    try {
      const t = await EmailTemplate.create({
        companyId: req.company._id,
        name: row.name,
        kind: row.kind,
        channel: row.channel,
        subject: row.subject,
        body: row.body,
        isActive: row.isActive,
        autoTrigger: row.autoTrigger,
        createdBy: req.user._id,
      });
      created.push(t);
    } catch (err) {
      errors.push({
        row: rowNum,
        name: row.name,
        error: err.message || 'Insert failed',
      });
    }
  }

  res.status(201).json({
    ok: true,
    total: candidates.length,
    createdCount: created.length,
    errorCount: errors.length,
    created,
    errors,
  });
});

// Serves the example file the import UI offers as a download. Two
// formats, same column set — operators pick whichever feels more
// natural. The body field contains an HTML snippet so the example
// also doubles as a copy-paste starter.
export const downloadImportTemplate = asyncHandler(async (req, res) => {
  const format = (req.params.format || 'csv').toLowerCase();
  const sample = [
    {
      name: 'Welcome message',
      kind: 'custom',
      channel: 'email',
      subject: 'Welcome to {{company.name}}!',
      body: '<p>Hi {{customer.firstName}}, thanks for joining us.</p>',
      isActive: true,
      autoTrigger: false,
    },
    {
      name: 'Order confirmation',
      kind: 'order_placed',
      channel: 'email',
      subject: 'Order #{{order.number}} received',
      body: '<p>We got your order — total ৳{{order.total}}.</p>',
      isActive: true,
      autoTrigger: true,
    },
  ];

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="email-templates-example.json"',
    );
    return res.send(JSON.stringify({ items: sample }, null, 2));
  }
  // CSV — quote every field so embedded commas / newlines in body
  // can never break the row layout. Excel-friendly.
  const escape = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [IMPORT_FIELDS.map(escape).join(',')];
  for (const row of sample) {
    lines.push(IMPORT_FIELDS.map((f) => escape(row[f])).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="email-templates-example.csv"',
  );
  // Prepend BOM so Excel auto-detects UTF-8.
  res.send('﻿' + lines.join('\n'));
});

// Send a one-off test of a specific template to a chosen recipient.
// Merges company branding + dummy customer/order data into the template
// so the operator sees a representative render in their inbox.
export const testSendTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { to } = req.body || {};
  if (!to || typeof to !== 'string' || !/.+@.+\..+/.test(to.trim())) {
    return res.status(400).json({ error: 'A valid recipient email is required' });
  }
  const template = await EmailTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!template) return res.status(404).json({ error: 'Template not found' });
  if (!template.isActive) {
    // Strict rule: a disabled template must not send ANY email — including
    // a manual test from the Templates UI. Operator must re-enable it first.
    return res.status(400).json({
      error:
        'This template is disabled. Enable it before sending a test — disabled templates never send any email.',
    });
  }
  if (template.channel && template.channel !== 'email') {
    return res
      .status(400)
      .json({ error: `Test send only supports email templates (this one is "${template.channel}")` });
  }

  // Single source of truth for the test render — `sampleTemplateVars`
  // returns every variable buildTemplateVars supports, filled with
  // realistic stub data. Keeping this in one helper means a new
  // template variable shows up in test sends automatically.
  const vars = {
    ...sampleTemplateVars(req.company),
    customerEmail: to.trim(),
    // Real top-sellers so the test send previews actual products.
    topProducts: await getTopSellingProductsHtml(req.company),
  };
  const rendered = renderTemplate(template, vars);
  const log = await sendEmail(req.company, {
    to: [to.trim()],
    subject: `[TEST] ${rendered.subject || template.name}`,
    html: rendered.html,
    template,
    triggeredBy: 'test',
    sentBy: req.user._id,
  });
  res.json({ ok: true, log });
});

// POST /api/email/validate-markup  { body, subject? }
// Renders the template with a realistic sample order (so {{orderSchema}}
// / {{promoSchema}} / {{orderTimeline}} are the REAL generated output),
// then extracts + validates the embedded schema.org JSON-LD so the
// merchant can confirm Gmail's order/promo cards will work — right in
// the portal. Also returns the rendered HTML for the "open in Google's
// validator" fallback.
export const validateMarkup = asyncHandler(async (req, res) => {
  const body = String(req.body?.body || '');
  const subject = String(req.body?.subject || '');
  if (!body.trim()) return res.status(400).json({ error: 'No template body.' });

  // Sample order so the structured-data variables actually populate.
  const sampleOrder = {
    number: '12345',
    id: '12345',
    total: '3010',
    subtotal: '2950',
    shipping_total: '60',
    status: 'processing',
    date_created: new Date().toISOString(),
    line_items: [
      { name: 'Sample Toy', quantity: 1, total: '2950', image: {} },
    ],
    shipping: {
      first_name: 'Sample',
      last_name: 'Customer',
      address_1: 'House 1, Road 2',
      city: 'Dhaka',
      postcode: '1212',
    },
    billing: { phone: '+8801XXXXXXXXX' },
  };
  const vars = {
    ...sampleTemplateVars(req.company),
    ...buildTemplateVars({
      company: req.company,
      order: sampleOrder,
      customer: { firstName: 'Sample', lastName: 'Customer', phone: '+8801XXXXXXXXX' },
      // Demo a promo card so {{promoSchema}} validates fully.
      extra: { promoHeadline: '20% off everything', promoDiscount: '20% off' },
    }),
    topProducts: '',
  };
  const rendered = renderTemplate({ subject, body }, vars);
  const html = rendered.html || '';

  // Extract every <script type="application/ld+json">…</script> block.
  const blocks = [];
  const re =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1].trim();
    const issues = [];
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      issues.push(`Invalid JSON: ${e.message}`);
    }
    const nodes = parsed ? (Array.isArray(parsed) ? parsed : [parsed]) : [];
    const types = nodes.map((n) => n?.['@type']).filter(Boolean);
    // Per-type required-field checks.
    for (const n of nodes) {
      const t = n?.['@type'];
      if (t === 'Order') {
        if (!n.orderNumber) issues.push('Order: missing orderNumber');
        if (!n.merchant?.name) issues.push('Order: missing merchant.name');
        if (!n.url && !n.potentialAction?.url)
          issues.push('Order: missing url / track action');
        if (!n.orderStatus) issues.push('Order: missing orderStatus');
      }
      if (t === 'PromotionCard' && !n.headline) {
        issues.push('PromotionCard: missing headline');
      }
    }
    blocks.push({
      types: types.length ? types : ['(unknown)'],
      valid: issues.length === 0 && nodes.length > 0,
      issues,
    });
  }

  res.json({
    found: blocks.length,
    blocks,
    ok: blocks.length > 0 && blocks.every((b) => b.valid),
    html,
  });
});

// Backfill the default template library for the active company. Idempotent —
// only inserts templates for (kind × channel) combos that don't exist yet,
// so it's safe to click multiple times and won't overwrite edits.
export const generateDefaultTemplates = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const out = await ensureDefaultTemplatesForCompany(req.company._id);
  res.json({ ok: true, ...out });
});

// ─── Compose & send (manual) ───────────────────────────────────────────────
export const composeAndSend = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const {
    to,
    cc = [],
    bcc = [],
    subject,
    body,
    templateId,
    variables,
  } = req.body || {};

  let resolvedSubject = subject;
  let resolvedBody = body;
  let template = null;

  if (templateId) {
    template = await EmailTemplate.findOne({
      _id: templateId,
      companyId: req.company._id,
    });
    if (!template) return res.status(404).json({ error: 'Template not found' });
    // A disabled template should never go out, not even via manual compose.
    // Automations already short-circuit on disabled templates.
    if (!template.isActive) {
      return res
        .status(400)
        .json({ error: 'Template is disabled — turn it on first or pick another' });
    }
    // If the recipient address resolves to a known customer, surface
    // their full record so customer-prefixed variables render (the
    // operator picking "Use template" doesn't expect to have to paste
    // first-name / segment manually).
    let customer = null;
    const recipient = Array.isArray(to) ? to[0] : to;
    if (recipient) {
      try {
        const { Customer } = await import('../models/customer.model.js');
        customer = await Customer.findOne({
          companyId: req.company._id,
          email: String(recipient).trim().toLowerCase(),
        }).lean();
      } catch {
        /* ignore — branding-only render still works */
      }
    }
    const mergedVars = {
      ...buildTemplateVars({ company: req.company, customer }),
      topProducts: await getTopSellingProductsHtml(req.company),
      ...(variables || {}),
    };
    const rendered = renderTemplate(template, mergedVars);
    resolvedSubject = subject || rendered.subject;
    resolvedBody = body || rendered.html;
  }

  if (!resolvedSubject?.trim() || !resolvedBody?.trim()) {
    return res.status(400).json({ error: 'subject and body are required' });
  }

  const log = await sendEmail(req.company, {
    to: Array.isArray(to) ? to : [to],
    cc,
    bcc,
    subject: resolvedSubject,
    html: resolvedBody,
    template,
    triggeredBy: 'manual',
    sentBy: req.user._id,
  });
  res.json({ ok: true, log });
});

// ─── Sent log ──────────────────────────────────────────────────────────────
export const listLog = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.status && req.query.status !== 'all') q.status = req.query.status;
  if (req.query.triggeredBy && req.query.triggeredBy !== 'all') {
    q.triggeredBy = req.query.triggeredBy;
  }
  // Filter by templateKind slug. Each log row stores its own
  // templateKind so we don't have to join through templateId — a
  // template that was later renamed / re-kinded won't retroactively
  // shift its historical rows in the log.
  if (req.query.kind && req.query.kind !== 'all') {
    q.templateKind = String(req.query.kind);
  }
  // Filter by what SENT it — automation / cart / order / … — which is a
  // group of raw triggeredBy values rather than a single one. See
  // emailLogCategory.service.js.
  const catQuery = categoryQuery(req.query.category);
  if (catQuery) Object.assign(q, catQuery);
  // Date window on when it went out (the log is append-only, so createdAt
  // IS the send time). `to` is inclusive of the whole day.
  const from = req.query.from ? new Date(`${req.query.from}T00:00:00`) : null;
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : null;
  if ((from && !Number.isNaN(from.getTime())) || (to && !Number.isNaN(to.getTime()))) {
    q.createdAt = {
      ...(from && !Number.isNaN(from.getTime()) ? { $gte: from } : {}),
      ...(to && !Number.isNaN(to.getTime()) ? { $lte: to } : {}),
    };
  }
  // Server-side pagination — 50 rows per page by default. The portal's
  // Sent-log tab pages through the full history rather than capping at a
  // fixed window, so older logs stay reachable.
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const skip = (page - 1) * limit;

  // Exclude bodyHtml from the list response — it's heavy. Clients fetch
  // the full body via GET /email/log/:id when they actually need to view.
  const [items, total] = await Promise.all([
    EmailLog.find(q)
      .select('-bodyHtml')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('sentBy', 'name email')
      .populate('templateId', 'name kind'),
    EmailLog.countDocuments(q),
  ]);
  res.json({
    count: items.length,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    // Each row carries its bucket so the list can show it without the
    // client having to know the triggeredBy → category rules.
    items: items.map((row) => ({
      ...row.toJSON(),
      category: categoryOf(row.triggeredBy),
      categoryLabel: categoryLabelOf(row.triggeredBy),
    })),
  });
});

// The category catalog behind the Sent-log filter, so the dropdown can
// never drift from what the query actually matches.
export const listLogCategories = asyncHandler(async (req, res) => {
  res.json({ items: emailLogCategoryOptions() });
});

// Single log entry with the full rendered HTML body — used by the
// "View email" modal in the sent-log UI.
export const getLog = asyncHandler(async (req, res) => {
  const log = await EmailLog.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  })
    .populate('sentBy', 'name email')
    .populate('templateId', 'name kind');
  if (!log) return res.status(404).json({ error: 'Log entry not found' });
  // Rewrite any `/api/uploads/...` asset URLs in the stored body so the
  // preview iframe can fetch them regardless of where `PUBLIC_URL` was
  // pointing at send-time. The current request always reaches the
  // backend at `req.protocol`/`req.get('host')` so substituting those in
  // makes the preview Just Work in dev, prod, and tunneled environments.
  const out = log.toJSON();
  if (out.bodyHtml) {
    const currentOrigin = `${req.protocol}://${req.get('host')}`;
    // Replace any absolute http(s) origin that ends with our uploads path
    // — keeps relative paths untouched, then prefixes them too.
    out.bodyHtml = out.bodyHtml
      .replace(
        /https?:\/\/[^\s"'<>]+(\/api\/uploads\/[^\s"'<>]+)/g,
        `${currentOrigin}$1`,
      )
      .replace(
        /(["'])(\/api\/uploads\/[^"']+)\1/g,
        (_, q, p) => `${q}${currentOrigin}${p}${q}`,
      );
  }
  res.json(out);
});

// Resend a previously logged email. Re-uses the stored HTML body (no
// re-render — the recipient sees exactly what was sent before). Creates a
// fresh log entry tagged as a resend.
export const resendLog = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const original = await EmailLog.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!original) return res.status(404).json({ error: 'Log entry not found' });
  if (!original.bodyHtml) {
    return res.status(400).json({
      error: 'This log entry has no stored body (older entry) — cannot resend.',
    });
  }
  // Strict rule: if the original send came from a template that has since
  // been disabled, refuse the resend. The operator turned the template
  // off intentionally — re-sending the body anyway would defeat the
  // toggle. Logs not tied to a template (ad-hoc compose, system alerts
  // with no template) are unaffected.
  if (original.templateId) {
    const sourceTemplate = await EmailTemplate.findOne({
      _id: original.templateId,
      companyId: req.company._id,
    }).select('isActive name');
    if (sourceTemplate && !sourceTemplate.isActive) {
      return res.status(400).json({
        error: `Template "${sourceTemplate.name}" is disabled. Enable it before resending — disabled templates never send any email.`,
      });
    }
  }
  // Allow operator overrides for the resend — recipients, subject, and
  // body. Used by the "Edit & resend" flow in the log preview. Each falls
  // back to the original value when not supplied so a vanilla resend
  // (no edits) still works.
  const overrideTo =
    Array.isArray(req.body?.to) && req.body.to.length
      ? req.body.to
      : typeof req.body?.to === 'string' && req.body.to.trim()
        ? [req.body.to.trim()]
        : original.to;
  const subject =
    typeof req.body?.subject === 'string' && req.body.subject.trim()
      ? req.body.subject
      : original.subject;
  const html =
    typeof req.body?.html === 'string' && req.body.html.trim()
      ? req.body.html
      : original.bodyHtml;
  const log = await sendEmail(req.company, {
    to: overrideTo,
    cc: Array.isArray(req.body?.cc) ? req.body.cc : original.cc || [],
    bcc: Array.isArray(req.body?.bcc) ? req.body.bcc : original.bcc || [],
    subject,
    html,
    triggeredBy: `resend:${original.triggeredBy || 'manual'}`,
    triggeredById: String(original._id),
    sentBy: req.user._id,
    // Same From as the original; falls back to the main email if that
    // sender was deleted.
    sender: await findEmailSender(req.company._id, original.senderId),
  });
  res.json({ ok: true, log });
});

// ─── Suppression list (blacklist / whitelist) ───────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /email/suppressions?list=blacklist|whitelist|all&search=&page=&limit=
export const listSuppressions = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.list && req.query.list !== 'all') q.list = req.query.list;
  if (req.query.search) {
    q.email = { $regex: String(req.query.search).trim().toLowerCase(), $options: 'i' };
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const [items, total, blacklistCount, whitelistCount] = await Promise.all([
    EmailSuppression.find(q)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('addedBy', 'name email'),
    EmailSuppression.countDocuments(q),
    EmailSuppression.countDocuments({ companyId: req.company._id, list: 'blacklist' }),
    EmailSuppression.countDocuments({ companyId: req.company._id, list: 'whitelist' }),
  ]);
  res.json({
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    counts: { blacklist: blacklistCount, whitelist: whitelistCount },
  });
});

// POST /email/suppressions  { email, list, reason }
// Admin add (or move) an address to the blacklist or whitelist. Idempotent
// upsert keyed on (company, email) so re-adding just updates the list.
export const addSuppression = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const email = String(req.body?.email || '').trim().toLowerCase();
  const list = req.body?.list === 'whitelist' ? 'whitelist' : 'blacklist';
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'A valid email address is required.' });
  }
  const doc = await EmailSuppression.findOneAndUpdate(
    { companyId: req.company._id, email },
    {
      $set: {
        list,
        source: 'manual',
        reason: String(req.body?.reason || '').slice(0, 300),
        addedBy: req.user._id,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).populate('addedBy', 'name email');
  res.status(201).json(doc);
});

// PATCH /email/suppressions/:id  { list }  — move between lists.
export const updateSuppression = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const list = req.body?.list === 'whitelist' ? 'whitelist' : 'blacklist';
  const doc = await EmailSuppression.findOneAndUpdate(
    { _id: req.params.id, companyId: req.company._id },
    { $set: { list, addedBy: req.user._id } },
    { new: true },
  ).populate('addedBy', 'name email');
  if (!doc) return res.status(404).json({ error: 'Entry not found.' });
  res.json(doc);
});

// DELETE /email/suppressions/:id — remove an address from either list.
export const deleteSuppression = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const doc = await EmailSuppression.findOneAndDelete({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!doc) return res.status(404).json({ error: 'Entry not found.' });
  res.json({ ok: true });
});
