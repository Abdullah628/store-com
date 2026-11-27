import ExcelJS from 'exceljs';
import { randomUUID } from 'node:crypto';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { runWithTenant } from '../utils/tenantContext.js';
import {
  EXPORT_FIELDS,
  DEFAULT_FIELD_KEYS,
  CHILD_COLUMNS,
  ORDER_COLUMNS,
  buildExportData,
  countExportRows,
} from '../services/customerExport.service.js';

/**
 * Customer export as a tracked job.
 *
 * The portal needs a real progress bar, and a single blocking request
 * can't report progress — so a POST starts the job, the client polls
 * for percent, and a final GET streams the finished workbook.
 *
 * The job registry is in-process on purpose. The API runs as ONE PM2
 * process in fork mode (13 node-cron jobs make clustering unsafe), so a
 * Map is sufficient and correct. If the API is ever clustered, this must
 * move to Redis or Mongo first — a polled job would otherwise land on a
 * worker that has never heard of it.
 */

const JOBS = new Map();

// How long a finished workbook stays available for download. Long enough
// for a slow click, short enough that a few large exports can't pin
// hundreds of MB in memory.
const JOB_TTL_MS = 10 * 60 * 1000;
const MAX_LIVE_JOBS = 8;

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

function sweepExpiredJobs() {
  const now = Date.now();
  for (const [id, job] of JOBS) {
    if (now - job.touchedAt > JOB_TTL_MS) JOBS.delete(id);
  }
}

/**
 * Percent for the bar. The three stages are weighted by how long they
 * actually take, so the bar advances at a roughly even rate instead of
 * sitting at 0 through the order fetch and then snapping to 100.
 */
function computePercent(job) {
  if (job.status === 'done') return 100;
  if (job.status === 'error') return 100;
  switch (job.stage) {
    case 'customers':
      return 4;
    case 'orders':
      return 12;
    case 'building': {
      if (!job.total) return 15;
      return 15 + Math.round((job.processed / job.total) * 70);
    }
    case 'writing':
      return 92;
    default:
      return 0;
  }
}

/** Human label shown under the bar. */
function stageLabel(job) {
  switch (job.stage) {
    case 'customers':
      return 'Finding matching customers';
    case 'orders':
      return 'Loading order history';
    case 'building':
      return job.total
        ? `Building rows (${job.processed.toLocaleString()} of ${job.total.toLocaleString()})`
        : 'Building rows';
    case 'writing':
      return 'Writing the spreadsheet';
    case 'done':
      return 'Ready to download';
    case 'error':
      return 'Export failed';
    default:
      return 'Starting';
  }
}

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
const HEADER_FONT = { color: { argb: 'FFF8FAFC' }, bold: true, size: 11 };

/**
 * Add a sheet with a styled header, sensible column widths, a frozen
 * header row and an autofilter — so the file is usable the moment it
 * opens rather than a raw grid the operator has to format by hand.
 */
function addSheet(workbook, name, headers, rows) {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.addRow(headers);
  const headerRow = sheet.getRow(1);
  headerRow.font = HEADER_FONT;
  headerRow.height = 22;
  headerRow.alignment = { vertical: 'middle' };
  headerRow.eachCell((cell) => {
    cell.fill = HEADER_FILL;
  });

  for (const row of rows) sheet.addRow(row);

  // Width from the header plus a sample of the data. Sampling rather than
  // scanning every row keeps this O(1) on a 50k-row sheet.
  sheet.columns.forEach((col, i) => {
    let width = String(headers[i] ?? '').length + 4;
    const sampleSize = Math.min(rows.length, 200);
    for (let r = 0; r < sampleSize; r += 1) {
      const v = rows[r][i];
      if (v == null) continue;
      const len = v instanceof Date ? 12 : String(v).length;
      if (len + 3 > width) width = len + 3;
    }
    col.width = Math.min(Math.max(width, 10), 46);
  });

  // Date columns need an explicit format or Excel shows a serial number.
  sheet.eachRow((row, idx) => {
    if (idx === 1) return;
    row.eachCell((cell) => {
      if (cell.value instanceof Date) cell.numFmt = 'yyyy-mm-dd hh:mm';
    });
  });

  if (rows.length) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: headers.length },
    };
  }
  return sheet;
}

/** Field registry + defaults, so the dialog renders from the server's truth. */
export const getExportFields = asyncHandler(async (req, res) => {
  res.json({
    fields: EXPORT_FIELDS.map(({ key, label, group }) => ({ key, label, group })),
    defaultFieldKeys: DEFAULT_FIELD_KEYS,
    childColumns: CHILD_COLUMNS,
    orderColumns: ORDER_COLUMNS,
  });
});

/** Live row estimate for the dialog's footer as filters change. */
export const getExportCount = asyncHandler(async (req, res) => {
  const count = await countExportRows(req.company._id, {
    joinedFrom: req.query.joinedFrom,
    joinedTo: req.query.joinedTo,
    segment: req.query.segment,
    tag: req.query.tag,
    ordered: req.query.ordered,
    q: req.query.q,
    includeArchived: req.query.includeArchived === 'true',
    onlyArchived: req.query.onlyArchived === 'true',
  });
  res.json({ count });
});

/** Kick off an export. Returns immediately with a job id to poll. */
export const startExport = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res
      .status(403)
      .json({ error: 'Manager role required to export customer data' });
  }

  sweepExpiredJobs();
  if (JOBS.size >= MAX_LIVE_JOBS) {
    return res
      .status(429)
      .json({ error: 'Too many exports running. Try again in a moment.' });
  }

  const body = req.body || {};
  const fieldKeys =
    Array.isArray(body.fieldKeys) && body.fieldKeys.length
      ? body.fieldKeys
      : DEFAULT_FIELD_KEYS;

  const jobId = randomUUID();
  const job = {
    id: jobId,
    status: 'running',
    stage: 'customers',
    processed: 0,
    total: 0,
    counts: null,
    error: null,
    buffer: null,
    filename: '',
    ownerId: String(req.user._id),
    createdAt: Date.now(),
    touchedAt: Date.now(),
  };
  JOBS.set(jobId, job);

  // Snapshot the tenant context. The work continues after this handler
  // returns, and AsyncLocalStorage does NOT survive that — without
  // re-binding, fetchAllOrders() would find no active company and the
  // mirror/live decision would throw.
  const tenantCtx = {
    user: req.user,
    company: req.company,
    companyId: req.company._id,
  };

  runWithTenant(tenantCtx, () => {
    (async () => {
      try {
        const data = await buildExportData({
          companyId: req.company._id,
          filters: {
            joinedFrom: body.joinedFrom,
            joinedTo: body.joinedTo,
            segment: body.segment,
            tag: body.tag,
            ordered: body.ordered,
            q: body.q,
            includeArchived: body.includeArchived === true,
            onlyArchived: body.onlyArchived === true,
          },
          fieldKeys,
          includeChildrenSheet: body.includeChildrenSheet !== false,
          includeOrdersSheet: body.includeOrdersSheet !== false,
          onProgress: ({ stage, processed, total }) => {
            job.stage = stage;
            job.processed = processed;
            job.total = total;
            job.touchedAt = Date.now();
          },
        });

        job.stage = 'writing';
        job.touchedAt = Date.now();

        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'BrainyBox Portal';
        workbook.created = new Date();

        addSheet(
          workbook,
          'Customers',
          data.fields.map((f) => f.label),
          data.customerRows,
        );
        if (body.includeChildrenSheet !== false) {
          addSheet(
            workbook,
            'Children',
            CHILD_COLUMNS.map((c) => c.label),
            data.childRows,
          );
        }
        if (body.includeOrdersSheet !== false) {
          addSheet(
            workbook,
            'Orders',
            ORDER_COLUMNS.map((c) => c.label),
            data.orderRows,
          );
        }

        job.buffer = Buffer.from(await workbook.xlsx.writeBuffer());
        job.filename = `customers-${new Date().toISOString().slice(0, 10)}.xlsx`;
        job.counts = data.counts;
        job.ordersAvailable = data.ordersAvailable;
        job.status = 'done';
        job.stage = 'done';
        job.touchedAt = Date.now();
      } catch (err) {
        job.status = 'error';
        job.stage = 'error';
        job.error = err?.message || 'Export failed';
        job.touchedAt = Date.now();
        console.error('[customerExport] job failed:', err);
      }
    })();
  });

  res.status(202).json({ jobId });
});

/** Poll a job's progress. */
export const getExportStatus = asyncHandler(async (req, res) => {
  const job = JOBS.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Export not found or expired' });
  if (job.ownerId !== String(req.user._id) && req.user.role !== 'master') {
    return res.status(403).json({ error: 'Not your export' });
  }
  job.touchedAt = Date.now();
  res.json({
    status: job.status,
    stage: job.stage,
    label: stageLabel(job),
    percent: computePercent(job),
    processed: job.processed,
    total: job.total,
    counts: job.counts,
    ordersAvailable: job.ordersAvailable,
    error: job.error,
  });
});

/** Stream the finished workbook, then drop it from memory. */
export const downloadExport = asyncHandler(async (req, res) => {
  const job = JOBS.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Export not found or expired' });
  if (job.ownerId !== String(req.user._id) && req.user.role !== 'master') {
    return res.status(403).json({ error: 'Not your export' });
  }
  if (job.status !== 'done' || !job.buffer) {
    return res.status(409).json({ error: 'Export is not ready yet' });
  }

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="${job.filename}"`);
  res.setHeader('Content-Length', job.buffer.length);
  res.send(job.buffer);

  // One download per job — the client saves the file, and holding a
  // multi-MB buffer past that is pure waste.
  JOBS.delete(req.params.jobId);
});
