// FIFO cost-of-goods computation.
//
// Walks every completed order chronologically and depletes CostLot
// inventory oldest-first. Produces a map keyed by `${orderId}|${lineItemId}`
// whose value is the WEIGHTED-AVERAGE per-unit cost for that line — i.e.
// the true buying cost of the specific units that fulfilled the sale.
//
// Worked example (matches the operator's intuition):
//   Day 1: lot A → 3 units @ ৳60
//   Day 2: lot B → 2 units @ ৳65
//   Day 3: customer orders 5 units
//
//   Current `resolveLotCost` (most-recent-at-or-before): all 5 @ ৳65 = ৳325
//   This FIFO computer:                                 3@৳60 + 2@৳65 = ৳310
//                                                       per-unit weighted = ৳62
//
// Refunds / cancellations: lots are re-depleted from scratch every call,
// so a previously-completed order that flipped to `cancelled` or
// `refunded` is automatically NOT depleted on the next compute pass —
// its units flow to the next completed order naturally. No reservation
// system needed.
//
// Pending / processing orders: peeked (cost computed from currently
// available lots without depleting). Lets the dashboard show a
// reasonable cost-of-goods estimate before fulfilment, while keeping
// the lot state honest for downstream completed orders.

import { CostLot } from '../models/costLot.model.js';
import { logger } from '../utils/logger.js';

// Orders in these statuses are considered "delivered" and consume real
// inventory. Anything else (pending / processing / on-hold / cancelled /
// refunded / failed) does NOT deplete lots.
const CONSUMING_STATUSES = new Set(['completed']);

/**
 * Build the FIFO cost-per-line-item map for an entire order history.
 *
 *   @param companyId        — Mongo ObjectId of the active company
 *   @param orders           — full order history (sorted any order; we sort)
 *   @param fallbackCostMap  — Map<productId, costFromMeta> for products
 *                             with no lot coverage (kept as last-resort
 *                             so analytics never crashes on missing data)
 *
 * Returns:
 *   Map<key, { perUnit, breakdown }>
 *     key       = `${orderId}|${lineItemId}` (or `${orderId}|idx:${index}` if no id)
 *     perUnit   = weighted-average cost per unit for that line
 *     breakdown = [{ lotId, units, cost }, …] for diagnostic / future UI
 */
export async function buildFifoCostMap({
  companyId,
  orders,
  fallbackCostMap = new Map(),
}) {
  if (!companyId) throw new Error('buildFifoCostMap requires companyId');

  // ── Load lots, group by (productId, variationId), sorted oldest-first ──
  let lots;
  try {
    lots = await CostLot.find({ companyId })
      .sort({ receivedAt: 1, createdAt: 1 })
      .lean();
  } catch (err) {
    logger.warn(`[fifo] lot load failed: ${err.message}`);
    return new Map();
  }

  // lotStateByKey: Map<"productId|variationId", [{ lotId, cost, remaining, receivedAt }, ...]>
  // The `remaining` field mutates as we walk orders.
  const lotStateByKey = new Map();
  for (const lot of lots) {
    const key = `${lot.productId}|${lot.variationId ?? ''}`;
    let bucket = lotStateByKey.get(key);
    if (!bucket) {
      bucket = [];
      lotStateByKey.set(key, bucket);
    }
    bucket.push({
      lotId: String(lot._id),
      cost: Number(lot.cost) || 0,
      remaining: Math.max(0, Number(lot.quantity) || 0),
      receivedAt: new Date(lot.receivedAt),
    });
  }

  // ── Sort orders chronologically by creation date ────────────────────
  const sortedOrders = [...(orders || [])].sort(
    (a, b) =>
      new Date(a.date_created || a.date_created_gmt || 0).getTime() -
      new Date(b.date_created || b.date_created_gmt || 0).getTime(),
  );

  // ── Walk + deplete (or peek, for non-completed) ─────────────────────
  const out = new Map();
  for (const order of sortedOrders) {
    const orderDate = new Date(
      order.date_created || order.date_created_gmt || Date.now(),
    );
    const shouldDeplete = CONSUMING_STATUSES.has(order.status);

    for (let i = 0; i < (order.line_items || []).length; i++) {
      const item = order.line_items[i];
      if (!item.product_id) continue;
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) continue;

      // Cascade: variation-specific first, then product-level.
      const keys = [];
      if (item.variation_id) {
        keys.push(`${item.product_id}|${item.variation_id}`);
      }
      keys.push(`${item.product_id}|`);

      let qtyNeeded = qty;
      let totalCost = 0;
      const breakdown = [];

      // Snapshot the relevant lot buckets so we can rewind if we're
      // only peeking (non-completed orders).
      for (const key of keys) {
        const bucket = lotStateByKey.get(key);
        if (!bucket) continue;

        for (const lot of bucket) {
          if (qtyNeeded <= 0) break;
          // Lots are sorted asc by receivedAt — once we hit a future
          // lot we can stop scanning this bucket.
          if (lot.receivedAt > orderDate) break;
          if (lot.remaining <= 0) continue;
          const take = Math.min(qtyNeeded, lot.remaining);
          totalCost += take * lot.cost;
          breakdown.push({ lotId: lot.lotId, units: take, cost: lot.cost });
          if (shouldDeplete) lot.remaining -= take;
          qtyNeeded -= take;
        }
        if (qtyNeeded <= 0) break;
      }

      // Any units we couldn't satisfy from lots: fall back to the
      // product's legacy `_wc_cog_cost` meta so dashboards never crash
      // on missing inventory data.
      if (qtyNeeded > 0) {
        const fallback = Number(fallbackCostMap.get(item.product_id)) || 0;
        totalCost += qtyNeeded * fallback;
        breakdown.push({ lotId: null, units: qtyNeeded, cost: fallback });
      }

      const perUnit = qty > 0 ? totalCost / qty : 0;
      const lineKey = `${order.id}|${item.id ?? `idx:${i}`}`;
      out.set(lineKey, { perUnit, breakdown });
    }
  }

  return out;
}

/**
 * Resolve a previously-computed FIFO cost for a specific line item.
 * Returns null when the line isn't in the map (caller should fall back
 * to the legacy resolveLotCost / cost-meta cascade).
 */
export function getFifoUnitCost(fifoMap, order, item, itemIndex) {
  if (!fifoMap) return null;
  const key = `${order.id}|${item.id ?? `idx:${itemIndex}`}`;
  const entry = fifoMap.get(key);
  return entry ? entry.perUnit : null;
}
