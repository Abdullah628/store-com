import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import { EmailLog } from '../models/emailLog.model.js';
import { EmailSender } from '../models/emailSender.model.js';
import { logger } from '../utils/logger.js';
import {
  filterSuppressed,
  recordSendFailure,
} from './emailSuppression.service.js';

// Cheap HTML → plain-text fallback. Spam filters score HTML-only emails
// MUCH higher than messages with a text/plain alternative — including a
// reasonable text version is one of the highest-ROI code-level deliverability
// fixes. Handles links, block tags, common entities, and whitespace collapse.
// Not perfect, but good enough that SpamAssassin et al. stop flagging
// "MIME_HTML_ONLY".
function htmlToPlainText(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    // Surface link targets so unsubscribe / verification links stay reachable
    // in the plain-text version too.
    .replace(
      /<a\s+[^>]*href=(["'])([^"']+)\1[^>]*>([\s\S]*?)<\/a>/gi,
      (_m, _q, href, txt) => {
        const clean = txt.replace(/<[^>]+>/g, '').trim();
        if (!clean || clean === href) return href;
        return `${clean} (${href})`;
      },
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Convert a stored logoUrl ("/api/uploads/branding/<companyId>/logo.png")
// to an absolute filesystem path so we can attach the file inline.
// Returns null if the file doesn't exist (e.g. no logo uploaded yet).
function resolveLocalBrandingPath(urlPath) {
  if (!urlPath || typeof urlPath !== 'string') return null;
  // Only handle our own upload paths — anything else (external URL, CDN)
  // we leave alone and let the email client fetch as a normal http img.
  const prefix = '/api/uploads/branding/';
  if (!urlPath.startsWith(prefix)) return null;
  const rel = urlPath.slice(prefix.length); // "<companyId>/logo.png"
  const abs = path.join(process.cwd(), 'uploads', 'branding', rel);
  try {
    return fs.existsSync(abs) ? abs : null;
  } catch {
    return null;
  }
}

// Builds inline-attachment + html-rewrite plumbing so the company logo
// renders in every inbox (Gmail, Outlook etc.) without depending on the
// recipient being able to fetch arbitrary external URLs. Returns the
// (possibly-rewritten) html plus an attachments array suitable for
// nodemailer.sendMail.
function inlineCompanyLogo(html, company) {
  let nextHtml = html || '';
  const attachments = [];
  const logoPath = resolveLocalBrandingPath(company?.logoUrl);
  if (!logoPath) return { html: nextHtml, attachments };
  const cid = `company-logo-${Date.now()}@brainybox`;
  // Replace any reference to the rendered logo URL (templates run through
  // renderTemplate first, so the URL is already inlined). Multiple cases:
  // 1. The stored relative path
  // 2. An absolute publicUrl + stored path
  const stored = company.logoUrl;
  const escapedStored = stored.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match `src="..."` ending in the stored path, with optional protocol + host
  const re = new RegExp(
    `src\\s*=\\s*(["'])([^"']*)${escapedStored}\\1`,
    'gi',
  );
  let didReplace = false;
  nextHtml = nextHtml.replace(re, (_, q) => {
    didReplace = true;
    return `src=${q}cid:${cid}${q}`;
  });
  // Also catch the raw token in case rendering missed it.
  if (nextHtml.includes('{{companyLogo}}')) {
    nextHtml = nextHtml.split('{{companyLogo}}').join(`cid:${cid}`);
    didReplace = true;
  }
  if (!didReplace) return { html: nextHtml, attachments };
  attachments.push({
    filename: path.basename(logoPath),
    path: logoPath,
    cid,
  });
  return { html: nextHtml, attachments };
}

// Inline any <img> whose src points at our OWN /api/uploads/... assets
// (product images, mirrored media, branding) as CID attachments — the same
// technique as the company logo. Product-image URLs are built by prefixing
// config.publicUrl to a relative /api/uploads path; when PUBLIC_URL isn't a
// publicly-reachable host (e.g. the localhost:4000 dev default) those images
// 404 in the recipient's inbox. Attaching the file bytes sidesteps the public
// URL entirely, so images render in every inbox — and, as a bonus, show
// without the recipient having to click "load remote images". Applies to
// every email because sendEmail() is the single funnel for all sends.
const UPLOADS_ROOT = path.join(process.cwd(), 'uploads');

// Map the path AFTER "/api/uploads/" to a file on disk, guarding against
// path traversal. Returns null when it's not a real local file.
function resolveLocalUploadPath(relFromUploads) {
  const clean = String(relFromUploads).split(/[?#]/)[0]; // drop query / hash
  let decoded = clean;
  try {
    decoded = decodeURIComponent(clean);
  } catch {
    /* keep raw on malformed escape */
  }
  const abs = path.normalize(path.join(UPLOADS_ROOT, decoded));
  // Must stay within the uploads root — never let "../" escape it.
  if (abs !== UPLOADS_ROOT && !abs.startsWith(UPLOADS_ROOT + path.sep)) {
    return null;
  }
  try {
    return fs.existsSync(abs) && fs.statSync(abs).isFile() ? abs : null;
  } catch {
    return null;
  }
}

function inlineLocalImages(html) {
  let nextHtml = html || '';
  const attachments = [];
  const byUrl = new Map(); // original src -> cid (dedupe repeated images)
  const marker = '/api/uploads/';
  // Match src="…/api/uploads/…" — absolute (any host) or bare relative.
  const re = /src\s*=\s*(["'])([^"']*\/api\/uploads\/[^"']+)\1/gi;
  nextHtml = nextHtml.replace(re, (whole, q, url) => {
    let cid = byUrl.get(url);
    if (!cid) {
      const rel = url.slice(url.indexOf(marker) + marker.length);
      const abs = resolveLocalUploadPath(rel);
      if (!abs) return whole; // not a file we can attach — leave the src as-is
      cid = `asset-${attachments.length}@brainybox`;
      byUrl.set(url, cid);
      attachments.push({ filename: path.basename(abs), path: abs, cid });
    }
    return `src=${q}cid:${cid}${q}`;
  });
  return { html: nextHtml, attachments };
}

// One nodemailer transport per company (keyed by company id) and one per
// extra sender with its own login (keyed `sender:<id>`), memoized.
// Invalidated when the SMTP fields change.
const transportCache = new Map();

export function invalidateEmailTransport(companyId) {
  if (!companyId) return;
  transportCache.delete(String(companyId));
}

export function invalidateSenderTransport(senderId) {
  if (!senderId) return;
  transportCache.delete(`sender:${senderId}`);
}

// The company's extra sender with this id, or null when none is set, the
// id is malformed, or it was deleted — callers then send from the main email.
export async function findEmailSender(companyId, senderId) {
  if (!senderId || !mongoose.isValidObjectId(senderId)) return null;
  return EmailSender.findOne({ _id: senderId, companyId });
}

function buildTransport(creds) {
  return nodemailer.createTransport({
    host: creds.smtpHost,
    port: creds.smtpPort || 587,
    secure: !!creds.smtpSecure, // true → TLS on 465; false → STARTTLS on 587
    auth:
      creds.smtpUser && creds.smtpPassword
        ? { user: creds.smtpUser, pass: creds.smtpPassword }
        : undefined,
    tls: { rejectUnauthorized: false },
  });
}

function getTransport(company) {
  const id = String(company._id);
  if (transportCache.has(id)) return transportCache.get(id);
  const creds = company.decryptCreds();
  if (!creds.smtpHost) {
    throw Object.assign(
      new Error('SMTP host not configured for this company'),
      { statusCode: 400 },
    );
  }
  const transport = buildTransport(creds);
  transportCache.set(id, transport);
  return transport;
}

// Transport + envelope-from for a send. A sender in 'main' mode only
// changes the From header, so it rides on the company's own login.
function resolveTransport(company, sender, fromAddress) {
  if (sender && sender.smtpMode !== 'main') {
    const key = `sender:${sender._id}`;
    const creds = sender.decryptCreds();
    if (!creds.smtpHost) {
      throw Object.assign(
        new Error(`SMTP host not configured for sender ${sender.fromAddress}`),
        { statusCode: 400 },
      );
    }
    if (!transportCache.has(key)) transportCache.set(key, buildTransport(creds));
    return { transport: transportCache.get(key), envelopeFrom: creds.smtpUser || fromAddress };
  }
  return {
    transport: getTransport(company),
    envelopeFrom: company.decryptCreds().smtpUser || fromAddress,
  };
}

// Verifies SMTP credentials by attempting a handshake. Doesn't send
// anything. Pass a sender to check that sender's login instead.
export async function verifySmtp(company, sender = null) {
  if (sender && sender.smtpMode !== 'main') invalidateSenderTransport(sender._id);
  else invalidateEmailTransport(company._id);
  const { transport } = resolveTransport(company, sender, '');
  await transport.verify();
  return true;
}

// Sends an email and logs the result (regardless of success). Returns the
// EmailLog document.
export async function sendEmail(
  company,
  {
    to,
    cc = [],
    bcc = [],
    subject,
    html,
    template = null,
    triggeredBy = 'manual',
    triggeredById = '',
    sentBy = null,
    // Caller-supplied attachments (e.g. an invoice PDF). Auto-generated
    // inline logo attachments are merged in below.
    extraAttachments = [],
    // An EmailSender document to send from. null = the main email settings.
    sender = null,
  },
) {
  if (company.emailEnabled === false) {
    throw Object.assign(
      new Error('Email is disabled for this company. Toggle it on in Settings.'),
      { statusCode: 400 },
    );
  }
  const requestedRecipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (requestedRecipients.length === 0) {
    throw Object.assign(new Error('At least one recipient is required'), {
      statusCode: 400,
    });
  }

  // Suppression gate — drop blacklisted recipients before sending
  // (whitelist overrides). Applies to every path: automation, manual,
  // test, resend — they all funnel through here.
  const { allowed: recipients, suppressed } = await filterSuppressed(
    company._id,
    requestedRecipients,
  );
  if (suppressed.length) {
    logger.info(
      `[email] suppressed ${suppressed.length} blacklisted recipient(s): ${suppressed
        .map((s) => s.email)
        .join(', ')}`,
    );
  }

  const fromAddress = sender
    ? sender.fromAddress
    : company.emailFromAddress || company.smtpUser || '';
  const fromName =
    (sender && sender.fromName) || company.emailFromName || company.name || '';
  // Object form lets nodemailer quote/encode the name (quotes, Bangla, …).
  const from = fromName ? { name: fromName, address: fromAddress } : fromAddress;
  const replyTo = (sender && sender.replyTo) || company.emailReplyTo || undefined;

  const bodyPreview = String(html || '')
    .replace(/<[^>]+>/g, '')
    .trim()
    .slice(0, 240);
  // Store the full HTML so the operator can re-view / resend it later.
  // Cap at 256KB so a huge template doesn't blow up the logs collection.
  const bodyHtml = String(html || '').slice(0, 262144);

  const baseLog = {
    companyId: company._id,
    to: recipients,
    cc: Array.isArray(cc) ? cc : [],
    bcc: Array.isArray(bcc) ? bcc : [],
    fromAddress,
    fromName,
    senderId: sender?._id || null,
    subject,
    bodyPreview,
    bodyHtml,
    templateId: template?._id || null,
    templateKind: template?.kind || 'custom',
    triggeredBy,
    triggeredById: triggeredById || '',
    sentBy,
  };

  // Every intended recipient is blacklisted — skip the SMTP round-trip
  // entirely and record a visible 'suppressed' log row instead of failing.
  if (recipients.length === 0) {
    const log = await EmailLog.create({
      ...baseLog,
      to: requestedRecipients,
      status: 'suppressed',
      error: `All recipient(s) on blacklist: ${suppressed
        .map((s) => s.email)
        .join(', ')}`,
    });
    return log;
  }

  try {
    // Pull the SMTP-authenticated user so we can align the envelope-from
    // (Return-Path) with the address that actually authenticated. Many
    // shared hosting mail servers reject or spam-flag mail where the
    // envelope-from doesn't match the auth user, and aligning it gives
    // SPF a clean pass against the SMTP relay's domain.
    const { transport, envelopeFrom } = resolveTransport(company, sender, fromAddress);
    // Inline the company logo as a CID attachment so it renders in Gmail
    // / Outlook / etc. — recipients no longer depend on being able to
    // fetch our backend URL (firewalls, "load external images" blocks,
    // dev hosts unreachable from outside, etc).
    const { html: htmlWithLogo, attachments: logoAttachments } = inlineCompanyLogo(html, company);
    // Inline our own /api/uploads assets (product images, media) as CID
    // attachments too, so they render even when PUBLIC_URL isn't a
    // publicly-reachable host (localhost dev default → broken remote images).
    const { html: htmlForSend, attachments: assetAttachments } = inlineLocalImages(htmlWithLogo);
    const attachments = [...logoAttachments, ...assetAttachments, ...(extraAttachments || [])];
    const info = await transport.sendMail({
      from,
      to: recipients,
      cc: baseLog.cc,
      bcc: baseLog.bcc,
      replyTo,
      subject,
      html: htmlForSend,
      // Plain-text alternative — drops the "HTML-only" spam signal that
      // SpamAssassin and similar filters score heavily.
      text: htmlToPlainText(htmlForSend),
      // Explicit envelope so Return-Path stays aligned with auth and SPF
      // can pass cleanly.
      envelope: {
        from: envelopeFrom,
        to: [...recipients, ...baseLog.cc, ...baseLog.bcc],
      },
      ...(attachments.length > 0 ? { attachments } : {}),
    });
    const log = await EmailLog.create({
      ...baseLog,
      status: 'sent',
      messageId: info?.messageId || '',
    });
    return log;
  } catch (err) {
    logger.warn(`[email] send failed: ${err.message}`);
    await EmailLog.create({
      ...baseLog,
      status: 'failed',
      error: String(err.message || err).slice(0, 500),
    });
    // Auto-blacklist on a HARD, recipient-fault bounce (550/553/554,
    // rejected mailbox…). No-ops for our-side errors (auth, connection,
    // rate-limit) so we never suppress a good address over a temporary
    // or config problem.
    try {
      await recordSendFailure({
        companyId: company._id,
        recipients,
        err,
      });
    } catch (e) {
      logger.warn(`[email] suppression update failed: ${e.message}`);
    }
    throw err;
  }
}

// Render a template's subject + body with a simple `{{variable}}` substitution
// over a flat key/value map. Missing variables stay as the original token so
// the operator can see what wasn't filled.
export function renderTemplate(template, vars = {}) {
  const replace = (str) =>
    str.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) =>
      key in vars ? String(vars[key]) : m,
    );
  return {
    subject: replace(template.subject || ''),
    html: replace(template.body || ''),
  };
}
