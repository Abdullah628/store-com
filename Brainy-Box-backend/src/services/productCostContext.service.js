import { fetchAllOrders, fetchAllProducts, readProductCost } from './woo.service.js';
import { buildLotIndex, resolveLotCost } from './costLot.service.js';
import { buildFifoCostMap, getFifoUnitCost } from './fifoCost.service.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { cacheable } from '../utils/cache.js';
import { logger } from '../utils/logger.js';
import { requireActiveCompanyId } from '../utils/tenantContext.js';

/**
 * What a sold unit COST us — the same cascade the dashboard's profit
 * figures use (analytics.service.js), lifted out so the marketing report
 * can price its margins identically. Two pages disagreeing about a
 * product's cost is worse than either being slightly off.
 *
 * Cost cascade, most accurate first:
 *   1. FIFO weighted-average — the real cost basis, oldest lots first
 *   2. Most-recent purchase lot at or before the order date
 *   3. The product's own `_wc_cog_cost` meta
 *
 * Every source degrades on its own: no lots, no Mongo or no products
 * leaves the map empty and unit costs fall through to 0 rather than
 * throwing. A margin of "unknown" is recoverable; a 500 is not.
 */

// Matches analytics.service's own heavy-source TTL: the same order and
// product fetches back both pages, so they share cache slots.
const HEAVY_TTL = 300;

export async function buildProductCostContext() {
  const [products, allOrders] = await Promise.all([
    cacheable('analytics:products-all', HEAVY_TTL, () => fetchAllProducts()).catch((err) => {
      logger.warn(`[costctx] products fetch failed: ${err.message}`);
      return [];
    }),
    cacheable('analytics:orders-all', HEAVY_TTL, () => fetchAllOrders({})).catch((err) => {
      logger.warn(`[costctx] all-orders fetch failed: ${err.message}`);
      return [];
    }),
  ]);

  const costMap = new Map(products.map((p) => [p.id, readProductCost(p)]));

  let lotIndex = null;
  try {
    lotIndex = await buildLotIndex(products.map((p) => p.id));
  } catch (err) {
    logger.warn(`[costctx] buildLotIndex failed: ${err.message}`);
  }

  let fifoCostMap = null;
  try {
    fifoCostMap = await buildFifoCostMap({
      companyId: requireActiveCompanyId(),
      orders: (allOrders || []).filter((o) => !isArchivedOrder(o)),
      fallbackCostMap: costMap,
    });
  } catch (err) {
    logger.warn(`[costctx] buildFifoCostMap failed: ${err.message}`);
  }

  return {
    products,
    allOrders: allOrders || [],
    productById: new Map(products.map((p) => [p.id, p])),
    costMap,
    lotIndex,
    fifoCostMap,
  };
}

/** Per-unit cost for one line item of one order. 0 when nothing knows it. */
export function unitCostFor(ctx, order, item, itemIndex) {
  const fifo = getFifoUnitCost(ctx?.fifoCostMap, order, item, itemIndex);
  if (fifo != null) return fifo;
  if (ctx?.lotIndex) {
    const lot = resolveLotCost(
      ctx.lotIndex,
      item.product_id,
      item.variation_id || null,
      order.date_created || order.date_created_gmt || new Date(),
    );
    if (lot != null) return lot;
  }
  return ctx?.costMap?.get(item.product_id) ?? 0;
}
