import { asyncHandler } from '../middleware/asyncHandler.js';
import { invalidate } from '../utils/cache.js';
import {
  StockAdjustment,
  STOCK_ADJUSTMENT_REASONS,
} from '../models/stockAdjustment.model.js';
import { CostLot } from '../models/costLot.model.js';
import { fetchProduct } from '../services/woo.service.js';
import { setStockDbFirst } from '../services/writeback/stockWrite.service.js';
import { logger } from '../utils/logger.js';

const invalidateAll = () =>
  Promise.all([invalidate('products:'), invalidate('dashboard:')]);

// System-generated reasons — logged automatically by an order status
// transition (see stockManagement.service.js#applyStockForOrderStatusChange),
// never typed in by an operator. Excluded from the manual "record an
// adjustment" dropdown (listReasons) and protected from direct deletion
// (deleteStockAdjustment); still rendered in the movement timeline with
// their own icon/label (getProductMovements).
const ORDER_STOCK_REASONS = new Set(['order_processing', 'order_restocked']);

// ─── CRUD ─────────────────────────────────────────────────────────────────

export const listStockAdjustments = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.productId) q.productId = Number(req.query.productId);
  const items = await StockAdjustment.find(q)
    .sort({ adjustedAt: -1, createdAt: -1 })
    .populate('createdBy', 'name email');
  res.json({ count: items.length, items });
});

export const createStockAdjustment = asyncHandler(async (req, res) => {
  const { productId, variationId, quantityDelta, reason, notes, adjustedAt } =
    req.body || {};
  if (productId == null || quantityDelta == null || !reason) {
    return res
      .status(400)
      .json({ error: 'productId, quantityDelta and reason are required' });
  }
  const delta = Number(quantityDelta);
  if (!Number.isFinite(delta) || delta === 0) {
    return res
      .status(400)
      .json({ error: 'quantityDelta must be a non-zero number' });
  }
  if (!STOCK_ADJUSTMENT_REASONS.includes(reason)) {
    return res.status(400).json({
      error: `Invalid reason. Must be one of: ${STOCK_ADJUSTMENT_REASONS.join(', ')}`,
    });
  }

  const created = await StockAdjustment.create({
    companyId: req.company._id,
    productId: Number(productId),
    variationId: variationId ? Number(variationId) : null,
    quantityDelta: delta,
    reason,
    notes: notes || '',
    adjustedAt: adjustedAt ? new Date(adjustedAt) : new Date(),
    createdBy: req.user?._id || null,
  });

  // Apply the delta to Woo's stock_quantity so the live count stays in
  // sync. Failure is non-fatal — the adjustment is on the books either
  // way; the operator can re-sync stock manually if Woo was down.
  let stockUpdate = null;
  let stockUpdateError = null;
  if (!created.variationId) {
    try {
      const product = await fetchProduct(created.productId);
      const previous =
        typeof product?.stock_quantity === 'number' ? product.stock_quantity : 0;
      const next = Math.max(0, previous + delta);
      await setStockDbFirst(
        created.productId,
        { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
        { source: 'stock-adjustment' },
      );
      stockUpdate = { from: previous, to: next, delta };
      await invalidate('products:');
    } catch (e) {
      logger.warn(`[stock-adjustment] stock sync failed: ${e.message}`);
      stockUpdateError = e.message;
    }
  }

  await invalidateAll();
  const out = created.toJSON();
  out.stockUpdate = stockUpdate;
  out.stockUpdateError = stockUpdateError;
  res.status(201).json(out);
});

export const deleteStockAdjustment = asyncHandler(async (req, res) => {
  const adj = await StockAdjustment.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!adj) return res.status(404).json({ error: 'Not found' });
  // System-generated rows (order status transitions) aren't a manual
  // mistake to undo — they're the historical record of a real stock move
  // tied to an order. Reversing one here would desync it from the
  // order's own decrement marker. Change the order's status instead if
  // the stock effect needs to be reversed.
  if (ORDER_STOCK_REASONS.has(adj.reason)) {
    return res.status(400).json({
      error:
        'This entry was generated automatically by an order status change and cannot be deleted directly — change the order status instead.',
    });
  }

  // Reverse the stock effect when removing the adjustment so the audit
  // trail stays consistent with Woo's live count.
  if (!adj.variationId) {
    try {
      const product = await fetchProduct(adj.productId);
      const previous =
        typeof product?.stock_quantity === 'number' ? product.stock_quantity : 0;
      const next = Math.max(0, previous - adj.quantityDelta);
      await setStockDbFirst(
        adj.productId,
        { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
        { source: 'stock-adjustment-reverse' },
      );
      await invalidate('products:');
    } catch (e) {
      logger.warn(`[stock-adjustment] reverse sync failed: ${e.message}`);
    }
  }

  await adj.deleteOne();
  await invalidateAll();
  res.json({ ok: true });
});

// ─── Movement timeline ────────────────────────────────────────────────────
//
// Per-product unified ledger combining:
//   · `lot_received`     — every CostLot for the product (+qty, with cost)
//   · `order_consumed`   — StockAdjustment rows with reason=order_processing
//                          (order entered processing/completed — stock taken)
//   · `order_restocked`  — StockAdjustment rows with reason=order_restocked
//                          (order moved back to pending, or cancelled/
//                          refunded/failed — stock returned)
//   · `adjustment`       — every other StockAdjustment row (operator-entered,
//                          signed qty, with reason)
//
// The order-driven rows are themselves StockAdjustment documents (written
// by stockManagement.service.js#applyStockForOrderStatusChange whenever an
// order's status transition actually moves stock) — split out into their
// own movement types here purely for the frontend's icon/label, not a
// separate query. Sorted newest-first so the operator sees the most recent
// activity at the top.

export const getProductMovements = asyncHandler(async (req, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isFinite(productId)) {
    return res.status(400).json({ error: 'Invalid productId' });
  }
  const companyId = req.company._id;

  const [lots, adjustments] = await Promise.all([
    CostLot.find({ companyId, productId }).sort({ receivedAt: -1 }),
    StockAdjustment.find({ companyId, productId })
      .sort({ adjustedAt: -1 })
      .populate('createdBy', 'name email'),
  ]);

  const movements = [];

  for (const lot of lots) {
    movements.push({
      type: 'lot_received',
      timestamp: lot.receivedAt,
      delta: Number(lot.quantity) || 0,
      cost: Number(lot.cost) || 0,
      note:
        lot.notes ||
        (lot.isMigrated ? 'Baseline import' : 'Stock received'),
      refId: String(lot._id),
      refLabel: lot.sourcePoNumber
        ? `From PO ${lot.sourcePoNumber}`
        : lot.batchId
          ? `Batch ${lot.batchId.slice(0, 8)}`
          : null,
      isMigrated: lot.isMigrated,
    });
  }

  for (const adj of adjustments) {
    movements.push({
      type: ORDER_STOCK_REASONS.has(adj.reason) ? adj.reason : 'adjustment',
      timestamp: adj.adjustedAt,
      delta: adj.quantityDelta,
      reason: adj.reason,
      note: adj.notes || '',
      refId: String(adj._id),
      createdBy: adj.createdBy?.name || adj.createdBy?.email || null,
    });
  }

  movements.sort(
    (a, b) =>
      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );

  // ── Optional date-range filter (inclusive) ──────────────────────────
  const { fromDate, toDate } = req.query;
  let filtered = movements;
  if (fromDate || toDate) {
    const fromMs = fromDate ? new Date(fromDate).getTime() : -Infinity;
    // Include the whole "to" day.
    let toMs = Infinity;
    if (toDate) {
      const end = new Date(toDate);
      end.setHours(23, 59, 59, 999);
      toMs = end.getTime();
    }
    filtered = movements.filter((m) => {
      const t = new Date(m.timestamp).getTime();
      return t >= fromMs && t <= toMs;
    });
  }

  // ── Pagination (default 25/page) ────────────────────────────────────
  const total = filtered.length;
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const start = (page - 1) * limit;
  const items = filtered.slice(start, start + limit);

  res.json({
    count: items.length,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    items,
    productId,
  });
});

// Tiny endpoint so the frontend can populate the reason dropdown without
// hard-coding the enum. Also returns operator-friendly labels.
export const listReasons = asyncHandler(async (req, res) => {
  const labels = {
    damaged: 'Damaged',
    lost: 'Lost',
    theft: 'Theft',
    found: 'Found',
    count_correction: 'Count correction',
    return_to_supplier: 'Returned to supplier',
    customer_return: 'Customer return',
    transfer_in: 'Transfer in',
    transfer_out: 'Transfer out',
    other: 'Other',
  };
  res.json({
    items: STOCK_ADJUSTMENT_REASONS.filter(
      (id) => !ORDER_STOCK_REASONS.has(id),
    ).map((id) => ({ id, label: labels[id] })),
  });
});
