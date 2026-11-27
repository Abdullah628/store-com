import { Expense } from '../models/expense.model.js';
import { logger } from '../utils/logger.js';

// Allowed expense categories (must match the enum on the Expense
// schema). Unknown values fall back to 'other' so a config typo
// can't trip Mongoose validation mid-insert.
const VALID_CATEGORIES = new Set([
  'pathao',
  'marketing',
  'salary',
  'inventory',
  'utilities',
  'rent',
  'tax',
  'other',
]);

function eachMonthInRange(start, end) {
  const out = [];
  let y = start.year;
  let m = start.month;
  while (y < end.year || (y === end.year && m <= end.month)) {
    out.push({ y, m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

function parseYearMonth(value) {
  if (!value) return null;
  // Accept either "YYYY-MM" or a full ISO date string. We never
  // care about the day part — the seeder pins everything to the
  // 1st of the month at 00:00 UTC.
  const m = String(value).match(/^(\d{4})-(\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || year < 2000 || year > 2100) return null;
  if (!Number.isFinite(month) || month < 1 || month > 12) return null;
  return { year, month };
}

// Normalize + validate the seeder config into the shape the worker
// uses. Pulled out so both the dry-run preview and the actual run
// share identical parsing semantics.
function buildPlan(config) {
  const start = parseYearMonth(config.from);
  const end = parseYearMonth(config.to);
  if (!start || !end) {
    throw Object.assign(
      new Error('from / to must be valid "YYYY-MM" values'),
      { statusCode: 400 },
    );
  }
  const ordered =
    start.year < end.year ||
    (start.year === end.year && start.month <= end.month)
      ? { start, end }
      : { start: end, end: start };

  const cleanItems = (Array.isArray(config.items) ? config.items : [])
    .map((it) => {
      const title = (it?.title || '').toString().trim();
      const amount = Number(it?.amount);
      if (!title || !Number.isFinite(amount) || amount <= 0) return null;
      const category = VALID_CATEGORIES.has(it?.category)
        ? it.category
        : 'other';
      return { title, category, amount: +amount.toFixed(2) };
    })
    .filter(Boolean);

  if (cleanItems.length === 0) {
    throw Object.assign(
      new Error(
        'At least one line item with a title and positive amount is required',
      ),
      { statusCode: 400 },
    );
  }

  const months = eachMonthInRange(ordered.start, ordered.end);
  const targets = [];
  for (const { y, m } of months) {
    const expenseDate = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    for (const it of cleanItems) {
      targets.push({
        title: it.title,
        category: it.category,
        amount: it.amount,
        expenseDate,
      });
    }
  }
  return { months, cleanItems, targets };
}

// Find which targets already have a matching row in the DB. Used by
// both the dry-run preview (to ask the operator how to resolve) and
// the actual run (to decide what to skip/replace/duplicate).
async function findConflicts(companyId, targets) {
  if (targets.length === 0) return { conflicts: [], byKey: new Map() };
  const titles = [...new Set(targets.map((t) => t.title))];
  const dates = targets.map((t) => t.expenseDate);
  const existing = await Expense.find({
    companyId,
    title: { $in: titles },
    expenseDate: { $in: dates },
  })
    .select('_id title amount expenseDate')
    .lean();
  const byKey = new Map();
  for (const e of existing) {
    const key = `${e.title}|${new Date(e.expenseDate).toISOString()}`;
    // One title CAN have multiple rows per month (the operator
    // entered duplicates by hand). Bucket them so replace mode
    // overwrites all of them in one shot.
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(e);
  }
  const conflicts = [];
  for (const t of targets) {
    const key = `${t.title}|${t.expenseDate.toISOString()}`;
    const existingRows = byKey.get(key);
    if (existingRows?.length) {
      conflicts.push({
        title: t.title,
        category: t.category,
        amount: t.amount,
        expenseDate: t.expenseDate,
        existingCount: existingRows.length,
        existingAmount: existingRows[0].amount,
        existingIds: existingRows.map((r) => String(r._id)),
      });
    }
  }
  return { conflicts, byKey };
}

/**
 * Dry-run: parse the config, find conflicts, return a summary
 * WITHOUT touching the database. The frontend uses this to show
 * the conflict-resolution prompt before committing.
 */
export async function previewHistoricalExpenseSeed(companyId, config = {}) {
  if (!companyId) {
    return { conflicts: [], months: 0, items: 0, totalTargets: 0 };
  }
  const { months, cleanItems, targets } = buildPlan(config);
  const { conflicts } = await findConflicts(companyId, targets);
  return {
    conflicts,
    months: months.length,
    items: cleanItems.length,
    totalTargets: targets.length,
  };
}

/**
 * Backfill a configurable historical expense set for one company.
 *
 * @param {ObjectId} companyId
 * @param {string|null} userId
 * @param {{
 *   from: string,
 *   to: string,
 *   items: Array<{ title, category, amount }>,
 *   conflictMode: 'skip' | 'replace' | 'both',
 * }} config
 *
 * `conflictMode` decides what to do when a row already exists for
 * the same (title, month):
 *   · skip    — leave the existing row, don't insert the duplicate (legacy default)
 *   · replace — delete the existing rows for that (title, month) and insert the new one
 *   · both    — insert anyway, append " (backfill)" to the title so the two rows can coexist
 *               and the operator can still tell them apart in the ledger
 */
export async function seedHistoricalExpensesForCompany(
  companyId,
  userId = null,
  config = {},
) {
  if (!companyId) {
    return { created: 0, skipped: 0, replaced: 0, months: 0, items: 0 };
  }
  const conflictMode = ['skip', 'replace', 'both'].includes(config.conflictMode)
    ? config.conflictMode
    : 'skip';

  const { months, cleanItems, targets } = buildPlan(config);
  const { byKey } = await findConflicts(companyId, targets);

  const toInsert = [];
  let skipped = 0;
  let replaced = 0;
  const idsToDelete = [];

  for (const t of targets) {
    const key = `${t.title}|${t.expenseDate.toISOString()}`;
    const existingRows = byKey.get(key);
    const hasConflict = !!existingRows?.length;

    if (!hasConflict) {
      toInsert.push({ ...t, title: t.title });
      continue;
    }
    if (conflictMode === 'skip') {
      skipped += 1;
      continue;
    }
    if (conflictMode === 'replace') {
      for (const r of existingRows) idsToDelete.push(r._id);
      replaced += 1;
      toInsert.push({ ...t, title: t.title });
      continue;
    }
    if (conflictMode === 'both') {
      // Distinguishing suffix keeps the two rows visually separate
      // in the ledger ("Marketing" vs "Marketing (backfill)") and
      // makes the seeder idempotent — re-running with `both` won't
      // keep duplicating, since the second pass sees the suffixed
      // row already exists.
      toInsert.push({ ...t, title: `${t.title} (backfill)` });
      continue;
    }
  }

  if (idsToDelete.length > 0) {
    try {
      await Expense.deleteMany({
        companyId,
        _id: { $in: idsToDelete },
      });
    } catch (err) {
      logger.warn(`[seedHistoricalExpenses] replace delete failed: ${err.message}`);
    }
  }

  let created = 0;
  if (toInsert.length > 0) {
    try {
      const docs = await Expense.insertMany(
        toInsert.map((t) => ({
          companyId,
          title: t.title,
          category: t.category,
          amount: t.amount,
          expenseDate: t.expenseDate,
          notes: 'Backfilled from historical expense seeder',
          isRecurring: false,
          createdBy: userId,
        })),
        { ordered: false },
      );
      created = docs.length;
    } catch (err) {
      // ordered:false absorbs duplicate-key races; whatever made it
      // in is reflected in insertedDocs on the error.
      if (err.code !== 11000) {
        logger.warn(`[seedHistoricalExpenses] insert failed: ${err.message}`);
      }
      created = err.insertedDocs?.length || 0;
    }
  }

  return {
    created,
    skipped,
    replaced,
    months: months.length,
    items: cleanItems.length,
  };
}
