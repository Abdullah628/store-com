import path from 'path';
import fs from 'fs';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { CapitalEntry } from '../models/capitalEntry.model.js';
import { PurchaseOrder } from '../models/purchaseOrder.model.js';
import { fetchAllProducts } from '../services/woo.service.js';
import { computeFifoStockByProduct } from '../services/inventoryFifo.service.js';
import { CostLot } from '../models/costLot.model.js';
import { buildDashboard } from '../services/analytics.service.js';
import { fetchInvoiceStats } from '../services/pathao.service.js';
import { Expense } from '../models/expense.model.js';
import { cacheable } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import { writeDiff } from '../services/activityDiff.js';

// Mirror of the PO-attachments allow-list. Receipts / deposit slips
// are almost always one of these; rejecting anything else keeps the
// uploads directory tidy and the surface area small.
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function capitalUploadsRoot() {
  return path.join(process.cwd(), 'uploads', 'capital-entries');
}
function entryDir(entry) {
  return path.join(
    capitalUploadsRoot(),
    String(entry.companyId),
    String(entry._id),
  );
}
function entryFilePath(entry, filename) {
  return path.join(entryDir(entry), filename);
}
function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

const MANUAL_TYPES = new Set([
  'paid_up_capital',
  'investment',
  'adjustment',
  'withdraw',
  // Manual refund — money coming BACK into the business after it had
  // already been paid out (vendor return, PO cancellation refund,
  // customer COD reversal, etc.). Stored as a positive amount, same
  // sign convention as paid-up / investment. The `refund` type was
  // already in the model enum because system flows can create it
  // automatically from PurchaseRefund — we just allow operators to
  // log one manually here too.
  'refund',
  // Direct sale — we handed a product to a customer and they paid us
  // directly (outside the normal order flow). Positive cash inflow.
  'direct_sale',
]);

function parseRange(req) {
  const q = { companyId: req.company._id };
  const { fromDate, toDate, type } = req.query;
  if (fromDate || toDate) {
    q.effectiveAt = {};
    if (fromDate) q.effectiveAt.$gte = new Date(fromDate);
    if (toDate) {
      const end = new Date(toDate);
      end.setUTCHours(23, 59, 59, 999);
      q.effectiveAt.$lte = end;
    }
  }
  if (type && type !== 'all') q.type = type;
  return q;
}

export const listCapital = asyncHandler(async (req, res) => {
  const q = parseRange(req);
  const items = await CapitalEntry.find(q)
    .sort({ effectiveAt: -1, createdAt: -1 })
    .populate('createdBy', 'name email role');
  res.json({ count: items.length, items });
});

export const getBalance = asyncHandler(async (req, res) => {
  const balance = await CapitalEntry.balance(req.company._id);
  // Quick stats for the header card.
  const items = await CapitalEntry.find({ companyId: req.company._id });
  const totals = {
    paidUp: 0,
    investments: 0,
    purchases: 0,
    refunds: 0,
    adjustments: 0,
    directSales: 0,
  };
  for (const e of items) {
    if (e.type === 'paid_up_capital') totals.paidUp += e.amount;
    else if (e.type === 'investment') totals.investments += e.amount;
    else if (e.type === 'purchase') totals.purchases += e.amount;
    else if (e.type === 'refund') totals.refunds += e.amount;
    else if (e.type === 'adjustment') totals.adjustments += e.amount;
    else if (e.type === 'direct_sale') totals.directSales += e.amount;
  }
  res.json({ balance, totals, count: items.length });
});

export const createCapital = asyncHandler(async (req, res) => {
  const { type, amount, description, notes, effectiveAt } = req.body;
  if (!type || !MANUAL_TYPES.has(type)) {
    return res.status(400).json({
      error: `type must be one of: ${[...MANUAL_TYPES].join(', ')}`,
    });
  }
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt === 0) {
    return res.status(400).json({ error: 'amount must be a non-zero number' });
  }
  // Sign convention per type:
  //   adjustment       → caller picks the sign (can be ±)
  //   withdraw         → outflow, force negative (always reduces balance)
  //   everything else  → inflow, force positive (paid-up / investment)
  let signed;
  if (type === 'adjustment') signed = amt;
  else if (type === 'withdraw') signed = -Math.abs(amt);
  else signed = Math.abs(amt);
  const entry = await CapitalEntry.create({
    companyId: req.company._id,
    type,
    amount: signed,
    description: (description || '').trim(),
    notes: (notes || '').trim(),
    effectiveAt: effectiveAt ? new Date(effectiveAt) : new Date(),
    isSystem: false,
    createdBy: req.user?._id || null,
  });
  res.status(201).json(entry);
});

// Edit an existing ledger entry. Works for both manual entries and the
// system-generated purchase / refund rows so the operator can correct
// amounts or annotations after the fact (e.g. when a PO's actual paid
// amount differed from the approved total). `type` and the source-link
// fields (refModel / refId / isSystem) are intentionally NOT editable —
// changing those would silently re-attribute the row.
export const updateCapital = asyncHandler(async (req, res) => {
  const entry = await CapitalEntry.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!entry) return res.status(404).json({ error: 'Not found' });
  const entryBefore = entry.toObject();

  const { amount, description, notes, effectiveAt } = req.body || {};

  if (amount !== undefined) {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt === 0) {
      return res.status(400).json({ error: 'amount must be a non-zero number' });
    }
    // Preserve the sign convention by entry type:
    //   purchase / withdraw = outflow (negative)
    //   refund / investment / paid_up_capital = inflow (positive)
    //   adjustment = caller picks the sign
    let signed = amt;
    if (entry.type === 'purchase' || entry.type === 'withdraw') {
      signed = -Math.abs(amt);
    } else if (
      entry.type === 'refund' ||
      entry.type === 'investment' ||
      entry.type === 'paid_up_capital' ||
      entry.type === 'direct_sale'
    ) {
      signed = Math.abs(amt);
    }
    entry.amount = signed;
  }
  if (description !== undefined) entry.description = String(description).trim();
  if (notes !== undefined) entry.notes = String(notes).trim();
  if (effectiveAt !== undefined) {
    const d = new Date(effectiveAt);
    if (!Number.isFinite(d.getTime())) {
      return res.status(400).json({ error: 'effectiveAt must be a valid date' });
    }
    entry.effectiveAt = d;
  }
  await entry.save();
  writeDiff({
    req,
    targetType: 'CapitalEntry',
    targetId: entry._id,
    before: entryBefore,
    after: entry,
    action: 'capital.update',
  });
  await entry.populate('createdBy', 'name email role');
  res.json(entry);
});

// Total Business Value = the operator's company net worth at this moment.
//
//   Total = Capital Balance     (available bank cash)
//         + Inventory at Cost   (Σ FIFO stockValue per product)
//         + In-transit Stock    (approved POs not yet received)
//
// Where Capital Balance now means "current available bank balance":
//
//   Capital Balance = Capital Ledger        (paid-up + invest + refunds − purchases ± adj)
//                   + Pathao Total Received  (cash Pathao has actually paid out)
//                   − Lifetime Stock Value   (every taka ever spent on stock)
//                   − In-transit Stock       (money committed to POs, not cash)
//                   − Manual Expenses        (rent / salaries / marketing — real cash out)
//
// The Pathao Total Received component replaces the previous Lifetime
// Net Profit — profit is an accrual figure (revenue − COGS − fees),
// while the operator's capital balance is supposed to track actual
// cash inflows. `invoice.total_received` from the Pathao billing API
// is exactly that: money Pathao has paid the merchant in the period.
//
// Component definitions:
//   · capitalLedgerBalance — paid-up + investments + refunds − purchases ± adjustments
//   · pathaoTotalReceived — invoice.total_received from Pathao merchant API
//   · lifetimeStockValue  — Σ every CostLot's (quantity × cost)
//   · manualExpenseTotal  — Σ Expense.amount where category != 'pathao'
//                           (Pathao expenses are already netted out of
//                           total_received so excluded here)
//   · inventoryAtCost     — same FIFO service that powers Lots → Current Stock
//   · inTransitStock      — Σ PO.total where status ∈ {approved, receiving};
//                           `closed` excluded (already in Inventory),
//                           draft/pending/rejected excluded (not yet committed)
//   · capitalBalance      — ledger + pathaoReceived − stockValue − inTransit − manualExpenses
export const getBusinessValue = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const { startDate, endDate } = req.query;

  // ── Capital ledger entries within the requested range ────────────
  // Filtered by `effectiveAt` so the headline reflects what the operator
  // selected at the top of the page (date filter "All time" → empty
  // range → no filter, full history). Inventory + In-transit are
  // current snapshots (the goods are either on the shelf or not, today)
  // and Net Profit uses the same range via buildDashboard below — so
  // every number on this page tracks the same date window.
  const ledgerQuery = { companyId };
  if (startDate || endDate) {
    ledgerQuery.effectiveAt = {};
    if (startDate) ledgerQuery.effectiveAt.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setUTCHours(23, 59, 59, 999);
      ledgerQuery.effectiveAt.$lte = end;
    }
  }
  const ledgerEntries = await CapitalEntry.find(ledgerQuery);
  const ledgerTotals = {
    paidUp: 0,
    investments: 0,
    purchases: 0,
    refunds: 0,
    adjustments: 0,
    withdraws: 0,
    directSales: 0,
  };
  let capitalLedgerBalance = 0;
  for (const e of ledgerEntries) {
    capitalLedgerBalance += e.amount;
    if (e.type === 'paid_up_capital') ledgerTotals.paidUp += e.amount;
    else if (e.type === 'investment') ledgerTotals.investments += e.amount;
    else if (e.type === 'purchase') ledgerTotals.purchases += e.amount;
    else if (e.type === 'refund') ledgerTotals.refunds += e.amount;
    else if (e.type === 'adjustment') ledgerTotals.adjustments += e.amount;
    else if (e.type === 'withdraw') ledgerTotals.withdraws += e.amount;
    else if (e.type === 'direct_sale') ledgerTotals.directSales += e.amount;
  }
  // Refunds intentionally excluded from Total Investment per operator
  // request — formula is now Paid-up + Investments + Adjustments only.
  const totalInvestment =
    ledgerTotals.paidUp +
    ledgerTotals.investments +
    ledgerTotals.adjustments;

  // ── Inventory at cost (FIFO snapshot — for the display card) ─────
  // Σ remaining_units × lot_cost across every product. Same number
  // shown on Lots → Current Stock view.
  const products = await fetchAllProducts();
  const stockMap = await computeFifoStockByProduct({ companyId, products });
  let inventoryAtCost = 0;
  let productsWithStock = 0;
  for (const fifo of stockMap.values()) {
    inventoryAtCost += fifo.stockValue;
    if (fifo.currentStock > 0) productsWithStock += 1;
  }

  // ── Lifetime Stock Value (Σ of every CostLot's quantity × cost) ──
  // Used in the Capital Balance formula below per operator request.
  // This is the total money that has ever been spent on stock,
  // regardless of whether those units are still on the shelf, sold,
  // or written off. Matches the "Lifetime Lot Value" aggregate on
  // the Lots → Lifetime Stock History view.
  const allLots = await CostLot.find({ companyId })
    .select('quantity cost')
    .lean();
  let lifetimeStockValue = 0;
  for (const lot of allLots) {
    lifetimeStockValue +=
      (Number(lot.quantity) || 0) * (Number(lot.cost) || 0);
  }

  // ── In-transit stock (approved + receiving POs) ──────────────────
  // Tracked per-status so the card can show a "Approved ৳X + Receiving
  // ৳Y" breakdown.
  //
  // The amount each PO contributes depends on its `paymentStatus`:
  //   · full_paid    → po.total (the full PO is locked up in transit)
  //   · partial_paid → po.partialPaidAmount only (rest is still cash
  //                     in the operator's bank, not committed)
  //   · not_paid     → 0 (nothing has left the bank yet)
  // This way the Capital Balance card reflects what cash has ACTUALLY
  // moved out — a PO awaiting payment doesn't pretend to reduce the
  // operator's bank balance.
  const inTransitPOs = await PurchaseOrder.find({
    companyId,
    status: { $in: ['approved', 'receiving'] },
  }).select(
    'total status poNumber vendorName approvedAt paymentStatus partialPaidAmount',
  );
  // Resolves the in-transit contribution of a single PO based on its
  // payment status. Clamped to [0, total] just in case stored data is
  // out of sync with the schema clamp.
  const paidPortion = (po) => {
    const total = Number(po.total) || 0;
    if (po.paymentStatus === 'not_paid') return 0;
    if (po.paymentStatus === 'partial_paid') {
      const amt = Number(po.partialPaidAmount) || 0;
      return Math.max(0, Math.min(total, amt));
    }
    // full_paid (default for any legacy rows missing the field)
    return total;
  };
  let inTransitStock = 0;
  let inTransitApproved = 0;
  let inTransitReceiving = 0;
  let inTransitApprovedCount = 0;
  let inTransitReceivingCount = 0;
  // Also track how much COMMITTED-BUT-UNPAID value is sitting on
  // unpaid / partially-paid POs — exposed under `details` so the
  // finance page can surface a "৳N committed but not yet paid"
  // breakdown when we want to.
  let inTransitCommittedUnpaid = 0;
  for (const po of inTransitPOs) {
    const total = Number(po.total) || 0;
    const v = paidPortion(po);
    inTransitStock += v;
    inTransitCommittedUnpaid += Math.max(0, total - v);
    if (po.status === 'approved') {
      inTransitApproved += v;
      inTransitApprovedCount += 1;
    } else if (po.status === 'receiving') {
      inTransitReceiving += v;
      inTransitReceivingCount += 1;
    }
  }

  // ── Total Received from Pathao for the same date range ─────────
  // What Pathao has actually paid out to the merchant (invoice
  // `total_received` field — distinct from `total_collected` which
  // includes amounts still pending settlement). Replaces the
  // previous "Lifetime Net Profit" component in the capital balance
  // formula per operator request — the operator's view: profit is
  // an accrual figure, but capital balance should reflect actual
  // cash inflows, and Pathao's `total_received` IS the cash that
  // landed in the bank.
  let pathaoTotalReceived = 0;
  try {
    const sliceDate = (s) => (s ? String(s).slice(0, 10) : undefined);
    const invoice = await cacheable(
      `pathao:invoice:${sliceDate(startDate) || 'all'}:${sliceDate(endDate) || 'all'}`,
      300, // 5 min — same TTL the analytics service uses for this call
      () =>
        fetchInvoiceStats({
          type: 'all',
          fromDate: sliceDate(startDate),
          toDate: sliceDate(endDate),
        }),
    );
    pathaoTotalReceived = Number(invoice?.total_received) || 0;
  } catch (e) {
    logger.warn(
      `[business-value] pathao total_received fetch failed: ${e.message}`,
    );
  }

  // ── Manual operating expenses for the same date range ──────────
  // Everything in the Expense table EXCEPT the cron-imported Pathao
  // rows (Pathao expenses come out of the merchant invoice balance
  // before total_received lands, so subtracting them here would
  // double-count). Mirrors the analytics service's manual-expense
  // query so the two surfaces stay in lock-step.
  let manualExpenseTotal = 0;
  try {
    const eq = {
      companyId,
      category: { $ne: 'pathao' },
    };
    if (startDate || endDate) {
      eq.expenseDate = {};
      if (startDate) eq.expenseDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setUTCHours(23, 59, 59, 999);
        eq.expenseDate.$lte = end;
      }
    }
    const expenses = await Expense.find(eq).lean();
    for (const e of expenses) {
      manualExpenseTotal += Number(e.amount) || 0;
    }
  } catch (e) {
    logger.warn(`[business-value] manual expense calc failed: ${e.message}`);
  }

  // ── Capital Balance = available bank cash (operator-defined) ──
  // Capital Ledger + Pathao Total Received − Lifetime Stock Value
  //   − In-transit Stock − Manual Expenses.
  // Manual expenses are real cash that left the bank (rent, salaries,
  // marketing, etc.) — they must be subtracted alongside stock to get
  // an accurate cash-on-hand figure. Pathao-category expenses are
  // excluded from this set (they're already netted out of Pathao's
  // total_received).
  const capitalBalance =
    capitalLedgerBalance +
    pathaoTotalReceived -
    lifetimeStockValue -
    inTransitStock -
    manualExpenseTotal;
  const total = capitalBalance + inventoryAtCost + inTransitStock;

  res.json({
    totalBusinessValue: +total.toFixed(2),
    breakdown: {
      capitalBalance: +capitalBalance.toFixed(2),
      inventoryAtCost: +inventoryAtCost.toFixed(2),
      inTransitStock: +inTransitStock.toFixed(2),
      totalInvestment: +totalInvestment.toFixed(2),
    },
    // Components powering Capital Balance above — not summed into the
    // total, exposed for transparency / future audit views.
    components: {
      capitalLedgerBalance: +capitalLedgerBalance.toFixed(2),
      // What Pathao has actually paid to the merchant in the period
      // (was previously `lifetimeNetProfit`; the formula now uses
      // realized Pathao cash instead of accrual profit).
      pathaoTotalReceived: +pathaoTotalReceived.toFixed(2),
      lifetimeStockValue: +lifetimeStockValue.toFixed(2),
      // Manual operating expenses (rent / salaries / marketing /
      // anything in Expense EXCEPT cron-imported Pathao bills).
      manualExpenseTotal: +manualExpenseTotal.toFixed(2),
      ledgerTotals,
    },
    details: {
      inTransitPOCount: inTransitPOs.length,
      inTransitApproved: +inTransitApproved.toFixed(2),
      inTransitReceiving: +inTransitReceiving.toFixed(2),
      inTransitApprovedCount,
      inTransitReceivingCount,
      // Σ (PO.total − paidPortion) across all in-transit POs. Surfaces
      // how much vendor commitment is still pending payment — money
      // the operator OWES but hasn't yet paid out. Not netted into
      // Capital Balance; just shown for transparency.
      inTransitCommittedUnpaid: +inTransitCommittedUnpaid.toFixed(2),
      productsWithStock,
    },
  });
});

export const deleteCapital = asyncHandler(async (req, res) => {
  const entry = await CapitalEntry.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!entry) return res.status(404).json({ error: 'Not found' });
  if (entry.isSystem) {
    return res.status(400).json({
      error:
        'System-generated entries are linked to purchases/refunds and cannot be deleted directly.',
    });
  }
  // Wipe the attachment folder before deleting the row so we don't
  // leave orphaned blobs on disk. Failure is non-fatal — the entry
  // delete is what the operator asked for.
  try {
    fs.rmSync(entryDir(entry), { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  await entry.deleteOne();
  res.json({ ok: true });
});

// ─── Capital entry attachments ─────────────────────────────────────
// Same disk layout / metadata as PO documents so the storage policy
// stays consistent. Uploaded files are stored on disk under
// `uploads/capital-entries/<companyId>/<entryId>/<filename>` and
// served back via the GET endpoint with the original content-type.
export const uploadCapitalDocument = asyncHandler(async (req, res) => {
  const entry = await CapitalEntry.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!entry) return res.status(404).json({ error: 'Capital entry not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  if (!ALLOWED_MIME.has(req.file.mimetype)) {
    return res.status(400).json({
      error: 'Only images (jpg/png/webp/gif) and PDFs are supported',
    });
  }
  ensureDir(entryDir(entry));
  const safeOriginal = (req.file.originalname || 'file').replace(
    /[^\w.\-]+/g,
    '_',
  );
  const filename = `${Date.now()}-${safeOriginal}`;
  fs.writeFileSync(entryFilePath(entry, filename), req.file.buffer);

  entry.documents.push({
    filename,
    originalName: req.file.originalname,
    mime: req.file.mimetype,
    size: req.file.size,
    uploadedBy: req.user?._id || null,
  });
  await entry.save();
  res.status(201).json(entry);
});

export const deleteCapitalDocument = asyncHandler(async (req, res) => {
  const entry = await CapitalEntry.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!entry) return res.status(404).json({ error: 'Capital entry not found' });
  const doc = entry.documents.id(req.params.docId);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  try {
    fs.unlinkSync(entryFilePath(entry, doc.filename));
  } catch {
    /* ignore */
  }
  doc.deleteOne();
  await entry.save();
  res.json(entry);
});

export const serveCapitalDocument = asyncHandler(async (req, res) => {
  const entry = await CapitalEntry.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!entry) return res.status(404).end();
  const doc = entry.documents.id(req.params.docId);
  if (!doc) return res.status(404).end();
  const fp = entryFilePath(entry, doc.filename);
  if (!fs.existsSync(fp)) return res.status(404).end();
  res.setHeader('Content-Type', doc.mime || 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${encodeURIComponent(doc.originalName || doc.filename)}"`,
  );
  fs.createReadStream(fp).pipe(res);
});
