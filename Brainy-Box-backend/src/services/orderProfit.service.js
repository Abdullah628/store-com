// Per-order profit/margin — stamps `_profit` onto each order in a list so
// the portal's Orders table can show Total / Profit / Profit Margin per row.
//
// Reuses the SAME cost cascade the dashboard uses (analytics.service.js):
//   1) FIFO weighted-average cost (buildFifoCostMap) — true cost basis
//   2) Most-recent-lot-at-or-before (legacy resolveLotCost)
//   3) `_wc_cog_cost` product meta — last-resort fallback
// so the numbers on the Orders row match what Finance/Dashboard report for
// the same order, instead of drifting from a second, simpler calculation.
//
// FIFO depletion needs the FULL chronological order history to be accurate
// — a sale in June can only be costed correctly if lots consumed by orders
// back in January were already depleted from the running total. Building
// the map from just the currently-viewed (often date-filtered) page would
// systematically UNDERSTATE cost (overstate profit) for any product whose
// earlier lots fall outside the visible range. So this always walks the
// full order history (cached — see analytics.service.js's identical
// 'analytics:orders-all' pattern) and only stamps `_profit` onto the
// caller-supplied subset actually being rendered.

import { fetchAllProducts, fetchAllOrders, readProductCost } from './woo.service.js';
import { buildLotIndex, resolveLotCost } from './costLot.service.js';
import { buildFifoCostMap, getFifoUnitCost } from './fifoCost.service.js';
import { requireActiveCompanyId } from '../utils/tenantContext.js';
import { cacheable } from '../utils/cache.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { itemsNetTotal } from '../utils/orderMoney.js';
import { logger } from '../utils/logger.js';

const FIFO_MAP_TTL_SECONDS = 300; // matches analytics.service.js's DASHBOARD_HEAVY_TTL

function buildCostMap(products) {
  const map = new Map();
  for (const p of products) map.set(p.id, readProductCost(p));
  return map;
}

// Revenue for the row = line item totals AFTER any coupon (product
// revenue only, excludes the shipping/delivery charge) so "profit" isn't
// diluted by the pass-through delivery fee, and a discounted order doesn't
// look more profitable than it was. Matches how analytics.service.js
// builds productSales revenue.
function lineItemsRevenue(order) {
  return itemsNetTotal(order);
}

/**
 * Stamp `order._profit = { revenue, cost, profit, marginPct }` onto every
 * order in `orders` (mutates in place). Best-effort — on any failure the
 * orders are left without `_profit` and the frontend hides those columns
 * for that row rather than showing wrong numbers.
 */
export async function attachOrderProfit(orders) {
  if (!orders?.length) return;

  let products = [];
  try {
    products = await cacheable('orderProfit:products-all', FIFO_MAP_TTL_SECONDS, () =>
      fetchAllProducts(),
    );
  } catch (e) {
    logger.warn(`[orderProfit] product fetch failed: ${e.message}`);
    return;
  }
  const costMap = buildCostMap(products);

  let lotIndex = null;
  try {
    lotIndex = await buildLotIndex(products.map((p) => p.id));
  } catch (e) {
    logger.warn(`[orderProfit] buildLotIndex failed: ${e.message}`);
  }

  let fifoCostMap = null;
  try {
    const allOrders = await cacheable(
      'orderProfit:orders-all',
      FIFO_MAP_TTL_SECONDS,
      () => fetchAllOrders({}),
    );
    const liveOrders = (allOrders || []).filter((o) => !isArchivedOrder(o));
    fifoCostMap = await buildFifoCostMap({
      companyId: requireActiveCompanyId(),
      orders: liveOrders,
      fallbackCostMap: costMap,
    });
  } catch (e) {
    logger.warn(`[orderProfit] buildFifoCostMap failed: ${e.message}`);
  }

  for (const order of orders) {
    let cost = 0;
    const lineItems = order.line_items || [];
    for (let idx = 0; idx < lineItems.length; idx++) {
      const item = lineItems[idx];
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) continue;
      const fifoUnit = fifoCostMap
        ? getFifoUnitCost(fifoCostMap, order, item, idx)
        : null;
      const lotCost =
        fifoUnit == null && lotIndex
          ? resolveLotCost(
              lotIndex,
              item.product_id,
              item.variation_id || null,
              order.date_created || order.date_created_gmt || new Date(),
            )
          : null;
      const unit =
        fifoUnit != null
          ? fifoUnit
          : lotCost != null
            ? lotCost
            : costMap.get(item.product_id) ?? 0;
      cost += unit * qty;
    }
    const revenue = lineItemsRevenue(order);
    const profit = revenue - cost;
    order._profit = {
      revenue: +revenue.toFixed(2),
      cost: +cost.toFixed(2),
      profit: +profit.toFixed(2),
      marginPct: revenue > 0 ? +((profit / revenue) * 100).toFixed(1) : null,
    };
  }
}
