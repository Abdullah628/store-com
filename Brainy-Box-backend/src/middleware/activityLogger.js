import { ActivityLog } from '../models/activityLog.model.js';
import { logger } from '../utils/logger.js';
import { lookupIp, parseUserAgent } from '../services/geo.service.js';

// Routes whose verb is mutational (write) but whose body is too noisy / huge
// to log. The path-prefix list is checked against `req.path` (already
// stripped of `/api`).
const SKIP_PATH_PREFIXES = [
  '/auth/me', // me-poll
  '/meta', // ping
  '/notifications', // poll
  '/dashboard', // big payload, GET only
  '/products/media', // multipart upload
  // The activity-log endpoints write their own canonical markers
  // (activity.deleted, activity.delete_failed) — skip the generic
  // middleware row so the operator doesn't see duplicate entries.
  '/activity-log',
];

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function shouldLog(req, res) {
  if (!req.user) return false;
  // Always log mutations from authenticated users.
  if (!MUTATING_METHODS.has(req.method)) return false;
  for (const p of SKIP_PATH_PREFIXES) {
    if (req.path.startsWith(p)) return false;
  }
  // Only log successful or client-error responses (skip 5xx — those are
  // server-side noise, not user actions).
  if (res.statusCode >= 500) return false;
  return true;
}

function deriveAction(req) {
  // E.g. POST /capital → "capital.create", DELETE /products/123 → "products.delete"
  const segments = req.path.split('/').filter(Boolean);
  const resource = segments[0] || 'root';
  const verb =
    req.method === 'POST'
      ? 'create'
      : req.method === 'PUT' || req.method === 'PATCH'
        ? 'update'
        : req.method === 'DELETE'
          ? 'delete'
          : req.method.toLowerCase();
  return `${resource}.${verb}`;
}

function deriveTarget(req) {
  const segments = req.path.split('/').filter(Boolean);
  const resource = segments[0] || '';
  // Heuristic: last segment that looks like an id is the target.
  const last = segments[segments.length - 1];
  const looksLikeId = last && /^[a-f0-9]{12,}$|^[0-9]+$/i.test(last);
  return {
    targetType: resource,
    targetId: looksLikeId ? last : '',
  };
}

// Fields we must never echo into the audit log.
const SENSITIVE_KEY = /pass(word)?|token|secret|cred|signature|apikey|api_key|key$|otp|pin|cvv/i;
const firstString = (...vals) =>
  vals.find((v) => typeof v === 'string' && v.trim()) || '';

// Build a human-friendly `meta` from the request: a best-effort NAME for
// the affected record + the specific FIELDS the user submitted (so the
// log can say "Updated product 'Busy Cube' — price: 120, stock: 50"
// even for resources without a curated before/after diff).
function buildMeta(req) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const meta = {};

  const name = firstString(
    body.name,
    body.title,
    body.poNumber,
    body.fullName,
    body.label,
    body.subject,
    body.sku,
    body.email,
  );
  if (name) meta.name = String(name).slice(0, 120);

  // Capture the touched fields for create/update only (deletes carry no
  // body). Scalars + short strings + array sizes; skip nested objects and
  // anything sensitive so the log stays readable and safe.
  if (req.method !== 'DELETE') {
    const fields = [];
    for (const [k, v] of Object.entries(body)) {
      if (SENSITIVE_KEY.test(k) || v == null) continue;
      let value;
      if (typeof v === 'string') {
        value = v.length > 80 ? `${v.slice(0, 80)}…` : v;
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        value = v;
      } else if (Array.isArray(v)) {
        value = `${v.length} item${v.length === 1 ? '' : 's'}`;
      } else {
        continue; // skip nested objects — too noisy for a readable log
      }
      fields.push({ field: k, value });
      if (fields.length >= 14) break;
    }
    if (fields.length) meta.fields = fields;
  }

  return Object.keys(meta).length ? meta : null;
}

// Express middleware: install once per router after requireAuth so req.user
// and req.company are populated. Hooks `res.on('finish')` so it doesn't
// affect response latency.
export function activityLogger(req, res, next) {
  res.on('finish', () => {
    try {
      if (!shouldLog(req, res)) return;
      const { targetType, targetId } = deriveTarget(req);
      const ip = req.ip || req.headers['x-forwarded-for'] || '';
      const ua = req.headers['user-agent'] || '';
      ActivityLog.create({
        companyId: req.company?._id || null,
        actorId: req.user._id,
        actorRole: req.user.role,
        actorEmail: req.user.email,
        impersonatedById: req.impersonatedBy || null,
        action: deriveAction(req),
        method: req.method,
        path: req.originalUrl?.split('?')[0] || req.path,
        targetType,
        targetId,
        statusCode: res.statusCode,
        ip,
        userAgent: ua.slice(0, 240),
        device: parseUserAgent(ua),
        geo: lookupIp(ip),
        meta: buildMeta(req),
      }).catch((err) => logger.warn(`[activity] log failed: ${err.message}`));
    } catch (err) {
      logger.warn(`[activity] log error: ${err.message}`);
    }
  });
  next();
}

// Manual logger for non-HTTP events (login success/fail, impersonation start/stop).
export async function logActivity({
  companyId = null,
  actorId,
  actorRole = '',
  actorEmail = '',
  impersonatedById = null,
  action,
  meta = null,
  ip = '',
  userAgent = '',
  statusCode = 200,
}) {
  try {
    await ActivityLog.create({
      companyId,
      actorId,
      actorRole,
      actorEmail,
      impersonatedById,
      action,
      meta,
      ip,
      userAgent: (userAgent || '').slice(0, 240),
      device: parseUserAgent(userAgent),
      geo: lookupIp(ip),
      statusCode,
    });
  } catch (err) {
    logger.warn(`[activity] manual log failed: ${err.message}`);
  }
}
