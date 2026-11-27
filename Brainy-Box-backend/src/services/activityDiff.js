import { ActivityLog } from '../models/activityLog.model.js';
import { logger } from '../utils/logger.js';
import { getTenantContext } from '../utils/tenantContext.js';
import { parseUserAgent } from './geo.service.js';
import { lookupIp } from './geo.service.js';

// Models we capture field-level diffs for. Adding a new one is
// (a) listing it here so the field-allow-list lives in one place and
// (b) calling `writeDiff()` from its update controller.
//
// `allowedFields` is the whitelist of paths the diff will compare.
// Anything else (timestamps, refs that go in/out by id-only on every
// save) gets ignored so the diff stays signal-only.
const TARGET_TYPES = {
  PurchaseOrder: {
    allowedFields: [
      'poNumber',
      'vendorName',
      'status',
      'items',
      'subtotal',
      'shippingCost',
      'discountAmount',
      'total',
      'paymentStatus',
      'partialPaidAmount',
      'notes',
      'orderDate',
      'expectedArrivalDate',
      'trackingStage',
    ],
  },
  CapitalEntry: {
    allowedFields: ['type', 'amount', 'description', 'notes', 'effectiveAt'],
  },
  EmailTemplate: {
    allowedFields: [
      'name',
      'kind',
      'channel',
      'subject',
      'body',
      'isActive',
      'autoTrigger',
    ],
  },
  Customer: {
    allowedFields: [
      'firstName',
      'lastName',
      'email',
      'phone',
      'segment',
      'starRating',
      'tags',
      'manualTags',
      'isBlocked',
      'isDeleted',
      'notes',
    ],
  },
};

// Stable-stringify so an array re-ordered with the same elements
// doesn't show up as a diff. Falls back to JSON.stringify for
// primitives / null.
function canonical(v) {
  if (v == null) return JSON.stringify(v);
  if (typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return JSON.stringify(v.map(canonical));
  const keys = Object.keys(v).sort();
  return JSON.stringify(
    Object.fromEntries(keys.map((k) => [k, canonical(v[k])])),
  );
}

function eq(a, b) {
  return canonical(a) === canonical(b);
}

// Truncate long strings + huge nested objects so the diff payload
// stays in the kilobyte range. The full doc is in the source
// collection — the activity log is for "what changed", not "full
// copy". A 1KB limit per value is plenty for names / numbers /
// short notes; HTML bodies (email templates) get summarised by
// their length to avoid bloating every audit row.
function clamp(v, fieldName) {
  if (v == null) return v;
  if (typeof v === 'string') {
    if (fieldName === 'body' && v.length > 200) {
      return `${v.slice(0, 200)}… (${v.length} chars total)`;
    }
    return v.length > 1000 ? `${v.slice(0, 1000)}…` : v;
  }
  if (Array.isArray(v) && v.length > 50) {
    return [...v.slice(0, 50), `…and ${v.length - 50} more`];
  }
  return v;
}

function pickAllowed(doc, allowed) {
  if (!doc) return {};
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const out = {};
  for (const f of allowed) {
    if (f in obj) out[f] = clamp(obj[f], f);
  }
  return out;
}

function computeDiff(before, after, allowed) {
  const beforeP = pickAllowed(before, allowed);
  const afterP = pickAllowed(after, allowed);
  const changedFields = [];
  const beforeOut = {};
  const afterOut = {};
  for (const f of allowed) {
    if (!eq(beforeP[f], afterP[f])) {
      changedFields.push(f);
      beforeOut[f] = beforeP[f] ?? null;
      afterOut[f] = afterP[f] ?? null;
    }
  }
  if (changedFields.length === 0) return null;
  // Human-readable summary. Numbers and short strings get inlined;
  // anything bigger collapses to a "(changed)" marker so the list
  // stays readable on the activity log row.
  const summary = changedFields
    .map((f) => {
      const b = beforeOut[f];
      const a = afterOut[f];
      const small = (v) =>
        v == null || typeof v === 'number' || typeof v === 'boolean';
      if (small(b) && small(a)) return `${f}: ${b} → ${a}`;
      if (
        typeof b === 'string' &&
        typeof a === 'string' &&
        b.length < 40 &&
        a.length < 40
      )
        return `${f}: "${b}" → "${a}"`;
      return `${f} (changed)`;
    })
    .join('; ');
  return { changedFields, before: beforeOut, after: afterOut, summary };
}

/**
 * Write an update-with-diff entry to the activity log. Call this from
 * curated controllers AFTER both the pre-update snapshot and the
 * post-update result are available.
 *
 * Safe to call without `req`: utility scripts can pass `actor`
 * explicitly. Failures are swallowed (logged) — the audit log must
 * never block the operation it's auditing.
 */
export async function writeDiff({
  req,
  targetType,
  targetId,
  before,
  after,
  action,
}) {
  const cfg = TARGET_TYPES[targetType];
  if (!cfg) return;
  const diff = computeDiff(before, after, cfg.allowedFields);
  if (!diff) return; // Nothing actually changed — don't pollute the log.
  const ctx = getTenantContext();
  const actor = req?.user || ctx?.user;
  if (!actor?._id) return;
  const ip = req?.ip || req?.headers?.['x-forwarded-for'] || '';
  const userAgent = req?.headers?.['user-agent'] || '';
  try {
    await ActivityLog.create({
      companyId: req?.company?._id || ctx?.companyId || null,
      actorId: actor._id,
      actorRole: actor.role || '',
      actorEmail: actor.email || '',
      impersonatedById: req?.impersonatedBy || null,
      action:
        action ||
        `${targetType.replace(/([A-Z])/g, (m) => m.toLowerCase()).replace(/^\./, '')}.update`,
      method: req?.method || '',
      path: req?.originalUrl?.split('?')[0] || req?.path || '',
      targetType,
      targetId: String(targetId || ''),
      statusCode: 200,
      ip,
      userAgent: userAgent.slice(0, 240),
      device: parseUserAgent(userAgent),
      geo: lookupIp(ip),
      diff,
    });
  } catch (err) {
    logger.warn(`[activityDiff] write failed for ${targetType}: ${err.message}`);
  }
}

// Re-export the targets so the frontend filter dropdown can be kept
// in lockstep without duplicating the list there.
export const DIFF_TARGET_TYPES = Object.keys(TARGET_TYPES);
