import { asyncHandler } from '../middleware/asyncHandler.js';
import { Expense } from '../models/expense.model.js';
import { fetchInvoiceStats } from '../services/pathao.service.js';
import { cacheable } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import {
  seedHistoricalExpensesForCompany,
  previewHistoricalExpenseSeed,
} from '../services/seedHistoricalExpenses.js';

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

function parseDateRange(req) {
  const q = { companyId: req.company._id };
  const { fromDate, toDate } = req.query;
  if (fromDate || toDate) {
    q.expenseDate = {};
    if (fromDate) q.expenseDate.$gte = new Date(fromDate);
    if (toDate) {
      const end = new Date(toDate);
      end.setUTCHours(23, 59, 59, 999);
      q.expenseDate.$lte = end;
    }
  }
  if (req.query.category && req.query.category !== 'all') {
    q.category = req.query.category;
  }
  return q;
}

export const listExpenses = asyncHandler(async (req, res) => {
  const q = parseDateRange(req);
  const items = await Expense.find(q).sort({ expenseDate: -1, createdAt: -1 });
  res.json({ count: items.length, items });
});

export const getSummary = asyncHandler(async (req, res) => {
  const q = parseDateRange(req);
  const items = await Expense.find(q);

  // Fetch live Pathao delivery fee for the same date range. We always treat
  // this as the authoritative Pathao expense — any stored 'pathao' rows are
  // record-keeping artifacts from the cron import and would double-count.
  // Pathao's API expects YYYY-MM-DD dates, NOT ISO timestamps. The
  // Expenses page started sending UTC-converted ISO strings
  // ("2026-05-31T18:00:00.000Z") for the Mongo Expense query — that's
  // fine for Mongoose but breaks Pathao's date parsing, so the API
  // silently returned 0 and the "Pathao Delivery Fees" card went
  // blank. Slicing the first 10 chars converts either format back to
  // a plain calendar date Pathao understands.
  const sliceDate = (s) => (s ? String(s).slice(0, 10) : undefined);
  let pathaoLiveFee = null;
  try {
    // Cache the live Pathao invoice fetch — same cache key the dashboard
    // analytics service uses, so the Dashboard page and the Expenses
    // page hit ONE shared cached value instead of firing two parallel
    // Pathao API calls (which were a big chunk of the 10s+ dashboard
    // load time the operator reported).
    const fromKey = sliceDate(req.query.fromDate) || 'all';
    const toKey = sliceDate(req.query.toDate) || 'all';
    const invoice = await cacheable(
      `analytics:pathao-invoice:${fromKey}:${toKey}`,
      300,
      () =>
        fetchInvoiceStats({
          type: 'all',
          fromDate: sliceDate(req.query.fromDate),
          toDate: sliceDate(req.query.toDate),
        }),
    );
    pathaoLiveFee =
      invoice && typeof invoice.total_fee === 'number'
        ? +invoice.total_fee.toFixed(2)
        : 0;
  } catch (e) {
    logger.warn(`[expenses] live pathao fee fetch failed: ${e.message}`);
  }

  const byCategory = {};
  let nonPathaoTotal = 0;
  let storedPathao = 0;
  for (const e of items) {
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
    if (e.category === 'pathao') storedPathao += e.amount;
    else nonPathaoTotal += e.amount;
  }

  // If live fetch worked, override; otherwise fall back to stored entries.
  const pathaoFee = pathaoLiveFee != null ? pathaoLiveFee : storedPathao;
  byCategory.pathao = pathaoFee;
  const total = +(nonPathaoTotal + pathaoFee).toFixed(2);

  res.json({
    total,
    count: items.length,
    byCategory,
    pathaoLiveFee, // null if Pathao unreachable; client uses this to decide UX
    pathaoStoredFee: storedPathao,
    range: { fromDate: req.query.fromDate || null, toDate: req.query.toDate || null },
  });
});

export const createExpense = asyncHandler(async (req, res) => {
  const { title, amount, category, notes, expenseDate, isRecurring } = req.body;
  if (!title || amount == null) {
    return res.status(400).json({ error: 'title and amount are required' });
  }
  const created = await Expense.create({
    companyId: req.company._id,
    title: title.trim(),
    amount: Number(amount),
    category: category || 'other',
    notes: notes || '',
    expenseDate: expenseDate ? new Date(expenseDate) : new Date(),
    isRecurring: !!isRecurring,
    createdBy: req.user?._id || null,
  });
  res.status(201).json(created);
});

export const updateExpense = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const updates = {};
  for (const k of [
    'title',
    'amount',
    'category',
    'notes',
    'expenseDate',
    'isRecurring',
  ]) {
    if (req.body[k] !== undefined) updates[k] = req.body[k];
  }
  if (updates.expenseDate) updates.expenseDate = new Date(updates.expenseDate);
  if (updates.amount != null) updates.amount = Number(updates.amount);
  const updated = await Expense.findOneAndUpdate(
    { _id: id, companyId: req.company._id },
    updates,
    { new: true },
  );
  if (!updated) return res.status(404).json({ error: 'Not found' });
  res.json(updated);
});

export const deleteExpense = asyncHandler(async (req, res) => {
  const out = await Expense.findOneAndDelete({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!out) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

// One-shot backfill — fills May 2025 → March 2026 (11 months) with
// the operator's pre-BrainyBox expense set (Marketing 30000, Salary
// Configurable backfill. Caller picks the inclusive YYYY-MM range
// and supplies the line items to duplicate on the 1st of every
// month in that range. Idempotent — re-running after the operator
// already entered any of those rows by hand will skip the duplicates.
export const seedHistorical = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { from, to, items, conflictMode } = req.body || {};
  try {
    const out = await seedHistoricalExpensesForCompany(
      req.company._id,
      req.user?._id || null,
      { from, to, items, conflictMode },
    );
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Dry-run — returns the list of (title, month) pairs already in the
// ledger so the UI can prompt for skip / replace / both before any
// rows are written.
export const previewSeedHistorical = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { from, to, items } = req.body || {};
  try {
    const out = await previewHistoricalExpenseSeed(
      req.company._id,
      { from, to, items },
    );
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

export const getCategories = asyncHandler(async (req, res) => {
  res.json([
    { id: 'pathao', label: 'Pathao Delivery', auto: true },
    { id: 'marketing', label: 'Marketing & Ads' },
    { id: 'salary', label: 'Salaries' },
    { id: 'inventory', label: 'Inventory / COGS' },
    { id: 'utilities', label: 'Utilities' },
    { id: 'rent', label: 'Rent' },
    { id: 'tax', label: 'Tax' },
    { id: 'other', label: 'Other' },
  ]);
});
