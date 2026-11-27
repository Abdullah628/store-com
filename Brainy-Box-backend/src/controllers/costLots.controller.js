import { asyncHandler } from '../middleware/asyncHandler.js';
import { invalidate } from '../utils/cache.js';
import { CostLot } from '../models/costLot.model.js';
import { recomputePackagesForComponent } from './../services/productPackage.service.js';
import {
  fetchAllProducts,
  fetchProduct,
  fetchAllOrders,
  fetchProductVariations,
  readProductCost,
} from '../services/woo.service.js';
import { setStockDbFirst } from '../services/writeback/stockWrite.service.js';
import { computeFifoStockByProduct } from '../services/inventoryFifo.service.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { logger } from '../utils/logger.js';

// Only `completed` orders count toward the baseline — these are units that
// truly left inventory and reached the customer.
const CONSUMING_STATUSES = new Set(['completed']);

async function computeConsumedQuantities() {
  const orders = await fetchAllOrders({});
  const consumed = new Map();
  for (const o of orders) {
    if (!CONSUMING_STATUSES.has(o.status)) continue;
    for (const item of o.line_items || []) {
      if (!item.product_id) continue;
      const qty = Number(item.quantity) || 0;
      consumed.set(item.product_id, (consumed.get(item.product_id) || 0) + qty);
    }
  }
  return consumed;
}

const invalidateAnalytics = () =>
  Promise.all([invalidate('dashboard:'), invalidate('orders:')]);

function sanitizeShipping(value) {
  const allowed = ['air', 'ship', 'land', 'other'];
  if (!value) return null;
  return allowed.includes(value) ? value : null;
}

export const listCostLots = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.productId) q.productId = Number(req.query.productId);
  if (req.query.variationId) q.variationId = Number(req.query.variationId);
  const items = await CostLot.find(q).sort({ receivedAt: -1, createdAt: -1 });
  res.json({ count: items.length, items });
});

export const createCostLot = asyncHandler(async (req, res) => {
  const {
    productId,
    variationId,
    cost,
    quantity,
    shippingMethod,
    shippingCost,
    notes,
    receivedAt,
    batchId,
  } = req.body || {};
  if (productId == null || cost == null) {
    return res.status(400).json({ error: 'productId and cost are required' });
  }
  const numCost = Number(cost);
  if (!Number.isFinite(numCost) || numCost < 0) {
    return res.status(400).json({ error: 'cost must be a non-negative number' });
  }
  const lotQty = quantity != null ? Math.max(0, Number(quantity)) : 0;
  // shippingCost is optional. Coerce to a non-negative number; anything
  // else (string, NaN, undefined) → 0 so existing callers keep working
  // unchanged.
  const lotShipping = (() => {
    const n = Number(shippingCost);
    return Number.isFinite(n) && n > 0 ? n : 0;
  })();

  const created = await CostLot.create({
    companyId: req.company._id,
    productId: Number(productId),
    variationId: variationId ? Number(variationId) : null,
    cost: numCost,
    quantity: lotQty,
    shippingMethod: sanitizeShipping(shippingMethod),
    shippingCost: lotShipping,
    notes: notes || '',
    receivedAt: receivedAt ? new Date(receivedAt) : new Date(),
    batchId: batchId ? String(batchId).slice(0, 80) : null,
    createdBy: req.user?._id || null,
  });

  // Auto-bump WordPress stock by the lot's quantity. Only for product-level
  // (variation lots would need the variations API). Failure is non-fatal —
  // the lot is saved either way and we surface a warning.
  let stockUpdate = null;
  let stockUpdateError = null;
  if (lotQty > 0 && !created.variationId) {
    try {
      const product = await fetchProduct(created.productId);
      const previousStock =
        typeof product?.stock_quantity === 'number' ? product.stock_quantity : 0;
      const newStock = previousStock + lotQty;
      await setStockDbFirst(
        created.productId,
        { stock_quantity: newStock, stock_status: newStock > 0 ? 'instock' : 'outofstock' },
        { source: 'cost-lot-receive' },
      );
      stockUpdate = { from: previousStock, to: newStock, added: lotQty };
      // Bust the products cache so the next fetch shows the new stock.
      await invalidate('products:');
      // Any package built on top of this component now has more units
      // available — recompute its MIN-of-components stock + push back
      // to WC so the storefront reflects the new total immediately.
      try {
        await recomputePackagesForComponent(
          req.company._id,
          created.productId,
        );
      } catch (e) {
        logger.warn(
          `[cost-lot] package recompute failed for ${created.productId}: ${e.message}`,
        );
      }
    } catch (e) {
      logger.warn(`[cost-lot] stock auto-bump failed: ${e.message}`);
      stockUpdateError = e.message;
    }
  }

  await invalidateAnalytics();
  const out = created.toJSON();
  out.stockUpdate = stockUpdate;
  out.stockUpdateError = stockUpdateError;
  res.status(201).json(out);
});

export const updateCostLot = asyncHandler(async (req, res) => {
  const updates = {};
  for (const k of [
    'cost',
    'quantity',
    'shippingMethod',
    'notes',
    'receivedAt',
    'variationId',
  ]) {
    if (req.body[k] !== undefined) updates[k] = req.body[k];
  }
  if (updates.cost != null) {
    const n = Number(updates.cost);
    if (!Number.isFinite(n) || n < 0)
      return res.status(400).json({ error: 'cost must be a non-negative number' });
    updates.cost = n;
  }
  if (updates.quantity != null) updates.quantity = Math.max(0, Number(updates.quantity));
  if (updates.receivedAt) updates.receivedAt = new Date(updates.receivedAt);
  if (updates.shippingMethod !== undefined)
    updates.shippingMethod = sanitizeShipping(updates.shippingMethod);
  if (updates.variationId !== undefined)
    updates.variationId = updates.variationId ? Number(updates.variationId) : null;

  const updated = await CostLot.findOneAndUpdate(
    { _id: req.params.id, companyId: req.company._id },
    updates,
    { new: true },
  );
  if (!updated) return res.status(404).json({ error: 'Not found' });
  await invalidateAnalytics();
  res.json(updated);
});

export const deleteCostLot = asyncHandler(async (req, res) => {
  const lot = await CostLot.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!lot) return res.status(404).json({ error: 'Not found' });
  if (lot.isMigrated) {
    return res.status(400).json({
      error:
        'Baseline lots cannot be deleted — they represent the historical inventory record. You can edit them instead.',
    });
  }
  await lot.deleteOne();
  await invalidateAnalytics();
  res.json({ ok: true });
});

/**
 * Idempotent baseline import. For every product not already covered by an
 * `isMigrated: true` lot, create one CostLot whose quantity reflects the
 * total inventory that ever existed for that product:
 *
 *   baseline_qty = current_stock + units_completed_orders_have_consumed
 *
 * The baseline lot does NOT trigger a stock update (the stock + sold values
 * already represent reality). It is editable but cannot be deleted —
 * deleteCostLot rejects rows with isMigrated: true.
 *
 * Exported so the bootstrap can call it directly at backend boot.
 */
export async function runBaselineMigration({
  companyId,
  createdBy = null,
} = {}) {
  if (!companyId) {
    throw new Error('runBaselineMigration requires companyId');
  }
  const products = await fetchAllProducts();

  const alreadyMigrated = await CostLot.distinct('productId', {
    companyId,
    isMigrated: true,
  });
  const skipSet = new Set(alreadyMigrated.map(Number));

  let consumed = new Map();
  try {
    consumed = await computeConsumedQuantities();
  } catch (e) {
    logger.warn(`[migrate] consumed-qty calc failed: ${e.message}`);
  }

  const ops = [];
  let imported = 0;
  let skipped = 0;
  for (const p of products) {
    if (skipSet.has(p.id)) {
      skipped += 1;
      continue;
    }
    // Cost defaults to whatever's on the product meta (typically 0 since
    // most stores don't have Cost of Goods set). Merchant edits each
    // baseline lot's per-unit cost manually after migration.
    const cost = readProductCost(p) || 0;
    const currentStock =
      typeof p.stock_quantity === 'number' ? p.stock_quantity : 0;
    const sold = consumed.get(p.id) || 0;
    const baselineQty = currentStock + sold;

    ops.push({
      insertOne: {
        document: {
          companyId,
          productId: p.id,
          variationId: null,
          cost,
          quantity: baselineQty,
          shippingMethod: null,
          notes:
            cost > 0
              ? `Baseline · ${currentStock} in stock + ${sold} sold = ${baselineQty} units total`
              : `Baseline · ${currentStock} in stock + ${sold} sold = ${baselineQty} units · edit cost to set per-unit price`,
          receivedAt: p.date_created ? new Date(p.date_created) : new Date(),
          isMigrated: true,
          createdBy,
        },
      },
    });
    imported += 1;
  }

  if (ops.length) {
    await CostLot.bulkWrite(ops, { ordered: false });
    await invalidateAnalytics();
  }
  return { imported, skipped };
}

export const migrateCostLots = asyncHandler(async (req, res) => {
  const result = await runBaselineMigration({
    companyId: req.company._id,
    createdBy: req.user?._id || null,
  });
  res.json(result);
});

/**
 * Lightweight passthrough so the frontend can populate the Variation picker
 * without going through the products controller (which is cached).
 */
export const listVariations = asyncHandler(async (req, res) => {
  const data = await fetchProductVariations(req.params.productId);
  res.json(data);
});

/**
 * Per-product FIFO stock valuation. For every product that has at least
 * one CostLot, walks its lots oldest-first, depletes (lotSum − currentStock)
 * units from the front of the queue, and sums (remaining × cost) across
 * the leftovers to produce `stockValue`.
 *
 * Example from operator:
 *   Lot 1: 5 @ ৳10  (received first)
 *   Lot 2: 5 @ ৳12  (received later)
 *   Sell 2 units. currentStock = 8.
 *   lifetimeSold = (5+5) − 8 = 2  → deplete from Lot 1.
 *   Lot 1 remaining: 5 − 2 = 3 → 3 × ৳10 = ৳30
 *   Lot 2 remaining: 5         → 5 × ৳12 = ৳60
 *   stockValue = ৳90
 *
 * Uses Woo's live `stock_quantity` as ground truth for "what's on the
 * shelf right now" — the lots provide the cost basis for the remaining
 * units, not the units themselves.
 */
export const getCurrentStock = asyncHandler(async (req, res) => {
  const companyId = req.company._id;
  const [products, allOrders] = await Promise.all([
    fetchAllProducts(),
    fetchAllOrders({}).catch(() => []),
  ]);
  const stockMap = await computeFifoStockByProduct({ companyId, products });
  const productById = new Map(products.map((p) => [p.id, p]));

  // ── Sales velocity (last 30 days) ──────────────────────────────────
  // Matches the dashboard's stockForecast logic: count units sold of
  // each product across COMPLETED non-archived orders in the last 30
  // days, derive a daily rate, project the next 30 days' need, and
  // flag products as "low stock" when their on-hand quantity won't
  // cover that projected demand. This is what powers the Low Stock
  // tab on the Lots page.
  const LOOKBACK_DAYS = 30;
  const HORIZON_DAYS = 30;
  const lookbackCutoff =
    Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const salesByProductId = new Map();
  for (const o of allOrders) {
    if (isArchivedOrder(o)) continue;
    if (o.status !== 'completed') continue;
    const createdMs = new Date(
      o.date_created || o.date_completed || 0,
    ).getTime();
    if (!Number.isFinite(createdMs) || createdMs < lookbackCutoff) continue;
    for (const item of o.line_items || []) {
      const pid = Number(item.product_id);
      if (!pid) continue;
      const qty = Number(item.quantity) || 0;
      salesByProductId.set(pid, (salesByProductId.get(pid) || 0) + qty);
    }
  }

  const items = [];
  for (const [productId, fifo] of stockMap.entries()) {
    const product = productById.get(productId);
    if (!product) continue;

    const sold = salesByProductId.get(productId) || 0;
    const dailyRate = sold / LOOKBACK_DAYS;
    const daysLeft =
      dailyRate > 0 ? +(fifo.currentStock / dailyRate).toFixed(1) : null;
    const projectedNeed = Math.ceil(dailyRate * HORIZON_DAYS);
    // Low stock = the operator HAS some stock today, but not enough to
    // cover what the velocity says they'll sell in the next horizon.
    const isLowStock =
      fifo.currentStock > 0 && projectedNeed > fifo.currentStock;

    items.push({
      productName: product.name,
      productSku: product.sku || '',
      productImage: product.images?.[0]?.src || null,
      ...fifo,
      salesVelocity: {
        sold30: sold,
        dailyRate: +dailyRate.toFixed(3),
        daysLeft,
        projectedNeed,
        isLowStock,
      },
    });
  }

  // Highest-value first so the operator sees their biggest inventory
  // exposure at the top.
  items.sort((a, b) => b.stockValue - a.stockValue);

  res.json({
    count: items.length,
    items,
    forecast: { lookbackDays: LOOKBACK_DAYS, horizonDays: HORIZON_DAYS },
  });
});
