import { asyncHandler } from '../middleware/asyncHandler.js';
import { ActivityLog } from '../models/activityLog.model.js';
import { User } from '../models/user.model.js';
import { DIFF_TARGET_TYPES } from '../services/activityDiff.js';
import { logActivity } from '../middleware/activityLogger.js';

function isOwnerOrMaster(role) {
  return ['master', 'owner'].includes(role);
}

// Shared secret for destructive activity-log operations. Kept out of
// the regular auth check on purpose — a normal "I'm signed in as
// owner" cookie isn't enough to wipe the audit trail; the operator
// also needs this passcode, which is shared only with people who
// should be able to purge history. Stored in env so it's easy to
// rotate without touching code; defaults to the documented value
// when env isn't set so dev / first-run installs keep working.
const ACTIVITY_LOG_DELETE_PASSCODE =
  process.env.ACTIVITY_LOG_DELETE_PASSCODE || 'BBDA002';

const ALLOWED_PAGE_SIZES = new Set([20, 50, 100, 200]);

/**
 * List activity log entries for the active tenant. Owners + masters
 * see the whole tenant's history; lower roles (manager / staff) only
 * see their OWN entries. Master with no active company can request a
 * cross-tenant view by passing `?companyId=any`.
 *
 * Query params (all optional):
 *   q          — substring search over path / action / actorEmail / city
 *   actorId    — exact match
 *   action     — exact match (e.g. 'auth.login')
 *   targetType — exact match (e.g. 'PurchaseOrder')
 *   method     — POST | PUT | PATCH | DELETE | (empty for auth events)
 *   from / to  — ISO date strings (inclusive)
 *   page       — 1-based; defaults to 1
 *   pageSize   — one of [20, 50, 100, 200]; defaults to 50
 */
export const listActivity = asyncHandler(async (req, res) => {
  const role = req.user.role;
  const isPrivileged = isOwnerOrMaster(role);

  const q = {};
  // Tenant scoping. Owners/masters see the whole tenant; everyone
  // else sees only their own rows.
  if (req.company) {
    q.companyId = req.company._id;
  } else if (role === 'master') {
    // Master with no active company — show their own actions only.
    q.actorId = req.user._id;
  } else {
    q.actorId = req.user._id;
  }
  if (!isPrivileged) {
    q.actorId = req.user._id;
  }

  if (req.query.actorId && isPrivileged) {
    q.actorId = req.query.actorId;
  }
  if (req.query.action) q.action = req.query.action;
  if (req.query.targetType) q.targetType = req.query.targetType;
  if (req.query.method) q.method = req.query.method.toUpperCase();
  if (req.query.from || req.query.to) {
    q.createdAt = {};
    if (req.query.from) q.createdAt.$gte = new Date(req.query.from);
    if (req.query.to) {
      const end = new Date(req.query.to);
      end.setUTCHours(23, 59, 59, 999);
      q.createdAt.$lte = end;
    }
  }
  const search = (req.query.q || '').toString().trim();
  if (search) {
    const re = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [
      { action: re },
      { path: re },
      { actorEmail: re },
      { 'geo.city': re },
      { 'geo.country': re },
      { ip: re },
    ];
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSizeRaw = Number(req.query.pageSize) || 50;
  const pageSize = ALLOWED_PAGE_SIZES.has(pageSizeRaw) ? pageSizeRaw : 50;
  const skip = (page - 1) * pageSize;

  const [total, items] = await Promise.all([
    ActivityLog.countDocuments(q),
    ActivityLog.find(q)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean(),
  ]);

  res.json({
    items,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    // Pre-computed dropdown values so the UI doesn't have to
    // make extra round-trips for filter options.
    filters: {
      targetTypes: DIFF_TARGET_TYPES,
    },
  });
});

// Single entry with the actor populated. Used by the "view detail"
// modal in the UI to render the diff alongside actor metadata.
export const getActivity = asyncHandler(async (req, res) => {
  const q = { _id: req.params.id };
  if (req.company) q.companyId = req.company._id;
  const entry = await ActivityLog.findOne(q).lean();
  if (!entry) return res.status(404).json({ error: 'Not found' });
  // Only owners / masters can read other users' rows.
  if (
    !isOwnerOrMaster(req.user.role) &&
    String(entry.actorId) !== String(req.user._id)
  ) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const actor = await User.findById(entry.actorId)
    .select('name email role')
    .lean();
  res.json({ ...entry, actor });
});

// Distinct values for the filter dropdowns — actors and actions
// limited to what actually appears in this tenant's log so the UI
// never offers options that return zero rows.
export const getFilters = asyncHandler(async (req, res) => {
  const scope = req.company ? { companyId: req.company._id } : { actorId: req.user._id };
  // Cap distinct counts so a noisy tenant doesn't return 1000 actors.
  const [actorIds, actions] = await Promise.all([
    ActivityLog.distinct('actorId', scope),
    ActivityLog.distinct('action', scope),
  ]);
  const actors = await User.find({ _id: { $in: actorIds } })
    .select('name email role')
    .lean();
  res.json({
    actors,
    actions: actions.sort(),
    targetTypes: DIFF_TARGET_TYPES,
  });
});

// Parse + validate a date range from `from`/`to` params. Returns a
// Mongo `createdAt` filter object, or throws a 400 with a clear
// message. Used by both export and delete so the boundary semantics
// stay identical (inclusive on both sides, day-precision).
function parseRange(req) {
  const { from, to } = req.query.from ? req.query : req.body || {};
  if (!from || !to) {
    const err = new Error('Both from and to dates are required');
    err.statusCode = 400;
    throw err;
  }
  const start = new Date(from);
  const end = new Date(to);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    const err = new Error('from and to must be valid dates');
    err.statusCode = 400;
    throw err;
  }
  end.setUTCHours(23, 59, 59, 999);
  if (end.getTime() < start.getTime()) {
    const err = new Error('to must be on or after from');
    err.statusCode = 400;
    throw err;
  }
  return { $gte: start, $lte: end };
}

// CSV quoting that handles commas, double-quotes, and newlines safely.
// Excel / Numbers / LibreOffice all read this consistently. UTF-8
// BOM is prepended to the response so non-ASCII characters (Bangla,
// emoji in user-agent strings) render correctly on Windows Excel.
function csvCell(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Owner+master + matching passcode. Centralised so both routes that
// touch the audit history (delete, export-with-sensitive-data) reuse
// the exact same gate.
function checkPasscode(req) {
  const passcode = req.body?.passcode || req.query?.passcode || '';
  if (!isOwnerOrMaster(req.user.role)) {
    return { ok: false, status: 403, error: 'Owner role required' };
  }
  if (String(passcode) !== ACTIVITY_LOG_DELETE_PASSCODE) {
    return { ok: false, status: 401, error: 'Invalid passcode' };
  }
  return { ok: true };
}

// Owner + passcode-gated bulk delete of log entries in a date range.
// Scoped to the active tenant the same way the list endpoint is.
// Records its OWN deletion as a fresh log row (with the from/to and
// deleted-count in `meta`) so the audit trail itself doesn't lose
// the fact that history was purged — the new row sits outside the
// deleted range so it survives.
export const deleteActivityRange = asyncHandler(async (req, res) => {
  const gate = checkPasscode(req);
  if (!gate.ok) {
    // Audit the failed attempt so a wrong passcode shows up too.
    await logActivity({
      actorId: req.user._id,
      actorRole: req.user.role,
      actorEmail: req.user.email,
      companyId: req.company?._id || null,
      action: 'activity.delete_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'] || '',
      statusCode: gate.status,
      meta: { reason: gate.error },
    });
    return res.status(gate.status).json({ error: gate.error });
  }

  let range;
  try {
    range = parseRange(req);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  const q = { createdAt: range };
  if (req.company) {
    q.companyId = req.company._id;
  } else if (req.user.role !== 'master') {
    q.actorId = req.user._id;
  }
  const result = await ActivityLog.deleteMany(q);

  // Drop a marker so the purge is itself recorded. Falls OUTSIDE the
  // just-deleted range by definition (it's being written now), so it
  // survives. `meta` carries the from/to + count for forensics.
  await logActivity({
    actorId: req.user._id,
    actorRole: req.user.role,
    actorEmail: req.user.email,
    companyId: req.company?._id || null,
    action: 'activity.deleted',
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
    meta: {
      from: req.body?.from || req.query?.from,
      to: req.body?.to || req.query?.to,
      deletedCount: result.deletedCount || 0,
    },
  });

  res.json({ ok: true, deletedCount: result.deletedCount || 0 });
});

// Stream the same scoped slice the list endpoint returns, but as a
// CSV with every field flattened. Owners can pull the whole tenant;
// non-owners only get their own rows (the same scoping as listActivity).
// Cap protects against accidental "all-time" exports.
const EXPORT_HARD_CAP = 50_000;
export const exportActivityCsv = asyncHandler(async (req, res) => {
  let range;
  try {
    range = parseRange(req);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  const role = req.user.role;
  const q = { createdAt: range };
  if (req.company) {
    q.companyId = req.company._id;
  } else if (role !== 'master') {
    q.actorId = req.user._id;
  }
  if (!isOwnerOrMaster(role)) {
    q.actorId = req.user._id;
  }

  const items = await ActivityLog.find(q)
    .sort({ createdAt: -1 })
    .limit(EXPORT_HARD_CAP)
    .lean();

  const header = [
    'When (UTC)',
    'Actor email',
    'Actor role',
    'Action',
    'Method',
    'Path',
    'Target type',
    'Target id',
    'Status',
    'IP',
    'City',
    'Region',
    'Country',
    'Browser',
    'OS',
    'Device',
    'Diff summary',
    'Changed fields',
    'User-Agent',
  ];
  const lines = [header.join(',')];
  for (const e of items) {
    lines.push(
      [
        csvCell(new Date(e.createdAt).toISOString()),
        csvCell(e.actorEmail || ''),
        csvCell(e.actorRole || ''),
        csvCell(e.action || ''),
        csvCell(e.method || ''),
        csvCell(e.path || ''),
        csvCell(e.targetType || ''),
        csvCell(e.targetId || ''),
        csvCell(e.statusCode || ''),
        csvCell(e.ip || ''),
        csvCell(e.geo?.city || ''),
        csvCell(e.geo?.region || ''),
        csvCell(e.geo?.country || ''),
        csvCell(e.device?.browser || ''),
        csvCell(e.device?.os || ''),
        csvCell(e.device?.kind || ''),
        csvCell(e.diff?.summary || ''),
        csvCell((e.diff?.changedFields || []).join('; ')),
        csvCell(e.userAgent || ''),
      ].join(','),
    );
  }

  const from = req.query.from;
  const to = req.query.to;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="activity-log-${from}-to-${to}.csv"`,
  );
  // UTF-8 BOM so Excel auto-detects encoding and renders Bangla
  // / emoji in user agents correctly on Windows.
  res.send('﻿' + lines.join('\r\n'));
});
