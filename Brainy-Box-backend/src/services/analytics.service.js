import { config } from '../config/env.js';
import {
  fetchAllOrders,
  fetchAllProducts,
  readProductCost,
  readPathaoConsignmentId,
} from './woo.service.js';
import {
  fetchConsignmentsByIds,
  fetchStores,
  fetchAllMerchantOrders,
  fetchInvoiceStats,
} from './pathao.service.js';
import { buildLotIndex, resolveLotCost } from './costLot.service.js';
import { buildFifoCostMap, getFifoUnitCost } from './fifoCost.service.js';
import { getAdSpend } from './adSpend.service.js';
import { allocateDeliveryCost } from './deliveryAllocation.js';
import { Expense } from '../models/expense.model.js';
import { logger } from '../utils/logger.js';
import { cacheable } from '../utils/cache.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { itemRevenueFactor } from '../utils/orderMoney.js';
import {
  getActiveCompany,
  requireActiveCompanyId,
  wooDisconnected,
} from '../utils/tenantContext.js';

function buildCostMap(products) {
  const map = new Map();
  for (const p of products) map.set(p.id, readProductCost(p));
  return map;
}

function buildDeliveryMap(consignments) {
  const map = new Map();
  for (const c of consignments) {
    const key = String(c.merchant_order_id ?? c.merchant_invoice_no ?? '');
    if (!key) continue;
    map.set(key, c);
  }
  return map;
}

const DELIVERED_STATUSES = new Set(['Delivered', 'Partial_Delivery', 'Partial Delivery']);
const FAILED_STATUSES = new Set(['Cancelled', 'Returned', 'Return', 'Delivery_Failed', 'Hold']);

function monthKey(date) {
  const d = new Date(date);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function dayKey(date) {
  return new Date(date).toISOString().slice(0, 10);
}
// A range boundary as a plain 'YYYY-MM-DD' — the callers pass either that or
// a full ISO timestamp.
const isoDate = (s) => String(s).slice(0, 10);

// Number of days in `date`'s UTC calendar month (28-31).
function daysInMonthUTC(date) {
  const d = new Date(date);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
}

// Every day-key ('YYYY-MM-DD') in `date`'s UTC calendar month, clipped to
// [rangeStart, rangeEnd] when given — used to spread a manual expense's
// amount evenly across its month instead of dumping it all on one day.
function dayKeysOfMonthInRange(date, rangeStart, rangeEnd) {
  const d = new Date(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const monthStart = new Date(Date.UTC(year, month, 1));
  const monthEnd = new Date(Date.UTC(year, month + 1, 0));
  const from = rangeStart && new Date(rangeStart) > monthStart ? new Date(rangeStart) : monthStart;
  const to = rangeEnd && new Date(rangeEnd) < monthEnd ? new Date(rangeEnd) : monthEnd;
  const keys = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  while (cursor <= to) {
    keys.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
}

function pickGranularity(startDate, endDate) {
  if (!startDate && !endDate) return 'month';
  const s = startDate ? new Date(startDate) : new Date(0);
  const e = endDate ? new Date(endDate) : new Date();
  const days = Math.max(1, Math.ceil((e - s) / 86400000));
  return days <= 90 ? 'day' : 'month';
}

function shiftRange(startDate, endDate) {
  if (!startDate || !endDate) return null;
  const s = new Date(startDate).getTime();
  const e = new Date(endDate).getTime();
  const span = e - s;
  return {
    startDate: new Date(s - span - 86400000).toISOString().slice(0, 10),
    endDate: new Date(s - 86400000).toISOString().slice(0, 10),
  };
}

function pctChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : 100;
  return +(((current - previous) / previous) * 100).toFixed(1);
}

async function trySource(name, fn) {
  try {
    const data = await fn();
    return { status: config.mock[name.split(':')[0]] ? 'mock' : 'live', data };
  } catch (err) {
    logger.error(`[${name}] failed: ${err.message}`);
    return { status: 'down', data: null, error: err.message };
  }
}

async function buildPeriod({ startDate, endDate }, productCtx, sourceCtx) {
  // Per-period cache key includes the date range so different ranges
  // get different cache slots (yet repeated calls for the same range
  // share data). 5-min TTL matches the all-orders cache above.
  const periodKey = `${startDate || 'all'}:${endDate || 'all'}`;

  // Fetch Woo orders for THIS period AND Pathao consignments for the
  // same range in PARALLEL. Previously sequential — meant the dashboard
  // waited for Woo, THEN waited for Pathao, THEN started processing.
  // Now we wait once for both. Pathao is also wrapped so a slow/down
  // Pathao API doesn't block Woo's data path. Meta ad spend rides along in
  // the same wait — getAdSpend never throws, it reports why it's missing.
  const [ordersRes, consignmentsRes, ads] = await Promise.all([
    trySource('woo:orders', () =>
      cacheable(`analytics:orders:${periodKey}`, DASHBOARD_HEAVY_TTL, () =>
        fetchAllOrders({ startDate, endDate }),
      ),
    ),
    sourceCtx.pathao !== 'down'
      ? trySource('pathao:consignments', () =>
          cacheable(
            `analytics:pathao-consignments:${periodKey}`,
            DASHBOARD_HEAVY_TTL,
            async () => {
              const out = await fetchAllMerchantOrders({
                fromDate: startDate,
                toDate: endDate,
              });
              return out?.data || [];
            },
          ),
        )
      : Promise.resolve({ status: 'down', data: [] }),
    getAdSpend({ startDate, endDate }),
  ]);

  // Archived orders are excluded from every dashboard stat — revenue,
  // profit, top products, status counts, series, recent orders.
  const orders = (ordersRes.data || []).filter((o) => !isArchivedOrder(o));
  sourceCtx.woo = sourceCtx.woo === 'down' ? ordersRes.status : sourceCtx.woo;

  let consignments = consignmentsRes.data || [];
  if (consignmentsRes.status === 'down') sourceCtx.pathao = 'down';
  // Fallback: if /orders/all returned nothing, try the legacy meta-key
  // path (covers stores that do save _pathao_consignment_id).
  if (
    sourceCtx.pathao !== 'down' &&
    consignments.length === 0 &&
    orders.length
  ) {
    const ids = orders.map(readPathaoConsignmentId).filter(Boolean);
    if (ids.length) {
      const fallback = await trySource('pathao:consignments-by-id', () =>
        fetchConsignmentsByIds(ids),
      );
      consignments = fallback.data || [];
    }
  }

  const deliveryMap = buildDeliveryMap(consignments);
  const granularity = pickGranularity(startDate, endDate);
  const bucketFn = granularity === 'day' ? dayKey : monthKey;

  let revenue = 0,
    productCost = 0,
    deliveryCost = 0,
    deliveredOrders = 0,
    failedOrders = 0,
    matchedOrders = 0;
  const series = new Map();
  const statusCounts = {};
  const productSales = new Map();
  // One chart point per day (or month). Every cost source below drops its
  // amount into the bucket for its own date through this.
  const bucketFor = (key) => {
    let b = series.get(key);
    if (!b) {
      b = {
        period: key,
        revenue: 0,
        orders: 0,
        productCost: 0,
        deliveryCost: 0,
        manualExpense: 0,
        adSpend: 0,
        expense: 0,
        profit: 0,
      };
      series.set(key, b);
    }
    return b;
  };

  for (const o of orders) {
    const total = parseFloat(o.total) || 0;
    const isCompleted = o.status === 'completed';
    // Only count revenue from orders that actually closed. Pending /
    // processing / on-hold orders aren't real money yet — counting
    // them would inflate the headline and make Net Profit look better
    // than it is. The same gate applied to productCost below keeps
    // the equation symmetric: cost ↓ already when an order is open,
    // revenue ↓ should follow.
    const realizedRevenue = isCompleted ? total : 0;
    revenue += realizedRevenue;

    let orderCost = 0;
    const lineItems = o.line_items || [];
    // Spread any coupon discount across this order's lines, so per-product
    // revenue / margin match the money actually taken (the headline
    // `revenue` above already uses the discounted order total).
    const itemFactor = itemRevenueFactor(o);
    for (let itemIdx = 0; itemIdx < lineItems.length; itemIdx++) {
      const item = lineItems[itemIdx];
      // Cost cascade (in order of accuracy):
      //   1) FIFO weighted-average — true cost basis from oldest lots
      //   2) Most-recent-lot-at-or-before (legacy)
      //   3) _wc_cog_cost meta — last-resort fallback
      const fifoUnit = getFifoUnitCost(
        productCtx.fifoCostMap,
        o,
        item,
        itemIdx,
      );
      const lotCost =
        fifoUnit == null && productCtx.lotIndex
          ? resolveLotCost(
              productCtx.lotIndex,
              item.product_id,
              item.variation_id || null,
              o.date_created || o.date_created_gmt || new Date(),
            )
          : null;
      const unit =
        fifoUnit != null
          ? fifoUnit
          : lotCost != null
            ? lotCost
            : productCtx.costMap.get(item.product_id) ?? 0;
      const qty = item.quantity || 0;
      orderCost += unit * qty;
      // Top-selling products tracks REAL sales only. A product sitting
      // in a pending / processing / cancelled order hasn't actually
      // moved — counting it would inflate "best seller" with stuff the
      // customer might never receive. Same gate as revenue: only
      // completed orders contribute.
      //
      // We also track `cost` (FIFO weighted) per product so the Product
      // Cost card can break down the headline number by product, and
      // the Top Products list can show "sells for X · costs Y" in
      // small text. `lineCount` lets us spot edge cases where one
      // product spans many line items (multiple lots, bundles).
      if (isCompleted) {
        const ps = productSales.get(item.product_id) || {
          productId: item.product_id,
          name: item.name,
          quantity: 0,
          revenue: 0,
          cost: 0,
          lineCount: 0,
        };
        ps.quantity += qty;
        ps.revenue += (parseFloat(item.total) || unit * qty) * itemFactor;
        ps.cost += unit * qty;
        ps.lineCount += 1;
        productSales.set(item.product_id, ps);
      }
    }
    // Product cost only counts for orders that actually went out (completed).
    // Pending/processing/cancelled orders don't consume real inventory in
    // accounting terms.
    const realizedCost = isCompleted ? orderCost : 0;
    productCost += realizedCost;

    // Consignments are still walked to track delivery success rate
    // (matched / delivered / failed) — but the COST number now comes
    // from the cron-imported Pathao expense entries instead of the
    // live consignment.delivery_fee. That's a deliberate switch: the
    // imported Pathao bill reflects the full invoice (delivery fee +
    // COD fee + return fee + adjustments) and is what the merchant
    // actually paid. Consignment.delivery_fee was only the per-order
    // delivery slice and undercounted true Pathao spend.
    const consignment = deliveryMap.get(String(o.id));
    if (consignment) {
      matchedOrders += 1;
      const status = consignment.order_status || consignment.status;
      if (DELIVERED_STATUSES.has(status)) deliveredOrders += 1;
      else if (FAILED_STATUSES.has(status)) failedOrders += 1;
    }

    statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;

    const bucket = bucketFor(bucketFn(o.date_created || o.date_created_gmt || Date.now()));
    // Graph view mirrors the headline: revenue + product cost only
    // tick up for completed orders. Order count keeps tracking every
    // order so the operator can still see traffic.
    bucket.revenue += realizedRevenue;
    bucket.productCost += realizedCost;
    bucket.orders += 1;
  }

  // Pathao delivery cost — LIVE from Pathao's INVOICE endpoint
  // (`fetchInvoiceStats().total_fee`). This is the SAME number the
  // Expenses page shows as `byCategory.pathao` and the same one the
  // operator sees on the Pathao Invoices section of the dashboard.
  // It's the total fee Pathao billed for the period — full invoice
  // including delivery, COD, and adjustments — not the per-order
  // delivery_fee that `computeOrderStatsByDate.total_pathao_fee`
  // returns (which is a smaller number because it's order-level only,
  // not invoice-level).
  if (sourceCtx.pathao !== 'down') {
    try {
      // Pathao's API rejects ISO timestamps — needs YYYY-MM-DD. Slice
      // defensively so callers that send UTC ISO strings (e.g. the
      // Expenses page after the timezone refactor) still get the
      // right window.
      const sliceDate = (s) => (s ? String(s).slice(0, 10) : undefined);
      const invoice = await cacheable(
        `analytics:pathao-invoice:${sliceDate(startDate) || 'all'}:${sliceDate(endDate) || 'all'}`,
        DASHBOARD_HEAVY_TTL,
        () =>
          fetchInvoiceStats({
            type: 'all',
            fromDate: sliceDate(startDate),
            toDate: sliceDate(endDate),
          }),
      );
      deliveryCost =
        invoice && typeof invoice.total_fee === 'number'
          ? +invoice.total_fee.toFixed(2)
          : 0;
    } catch (err) {
      logger.warn(
        `[analytics] live Pathao invoice fetch failed: ${err.message}`,
      );
      // Fallback to the cron-imported Expense rows so we still report
      // something rather than ৳0 when Pathao is down.
      try {
        const pq = {
          companyId: requireActiveCompanyId(),
          category: 'pathao',
        };
        if (startDate || endDate) {
          pq.expenseDate = {};
          if (startDate) pq.expenseDate.$gte = new Date(startDate);
          if (endDate) {
            const end = new Date(endDate);
            end.setUTCHours(23, 59, 59, 999);
            pq.expenseDate.$lte = end;
          }
        }
        const rows = await Expense.find(pq).lean();
        for (const r of rows) deliveryCost += Number(r.amount) || 0;
      } catch (e2) {
        logger.warn(`[analytics] pathao fallback failed: ${e2.message}`);
      }
    }
  }

  // Manual operating expenses — everything in the Expense table EXCEPT
  // the cron-imported Pathao rows (already counted via the live
  // invoice call above; including them here would double-count).
  let manualExpense = 0;
  // The slice of that which was logged under "Marketing" — surfaced so the
  // dashboard can flag it when Meta ad spend is ALSO being added (the same
  // money entered twice).
  let manualMarketing = 0;
  try {
    const q = {
      companyId: requireActiveCompanyId(),
      category: { $ne: 'pathao' },
    };
    if (startDate || endDate) {
      q.expenseDate = {};
      if (startDate) q.expenseDate.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setUTCHours(23, 59, 59, 999);
        q.expenseDate.$lte = end;
      }
    }
    const expenses = await Expense.find(q).lean();
    for (const e of expenses) {
      const amt = Number(e.amount) || 0;
      manualExpense += amt;
      if (e.category === 'marketing') manualMarketing += amt;

      // On the daily chart, a recurring monthly expense (rent, salaries,
      // marketing) is usually entered with expenseDate = the 1st of the
      // month — bucketing it whole onto that single day made the chart
      // show one giant spike on day 1 and nothing for the rest of the
      // month. Spread it evenly across every day of ITS month instead
      // (clipped to the requested range), so each day carries its fair
      // daily share. Month-granularity charts don't need this — the
      // whole expense already lands in its one correct month bucket.
      // Doesn't touch `manualExpense` above: the period TOTAL still
      // reflects exactly what's on the Expenses page.
      if (granularity === 'day') {
        const perDay = amt / daysInMonthUTC(e.expenseDate);
        const keys = dayKeysOfMonthInRange(e.expenseDate, startDate, endDate);
        for (const key of keys) bucketFor(key).manualExpense += perDay;
      } else {
        bucketFor(bucketFn(e.expenseDate)).manualExpense += amt;
      }
    }
  } catch (e) {
    logger.warn(`[analytics] expense bucketing failed: ${e.message}`);
  }

  // Meta ad spend. getAdSpend already converted it to ৳ and split it per
  // day; `counted` is false when it shouldn't be added (not connected, turned
  // off, no exchange rate yet, Facebook down) — then it stays at 0 everywhere.
  const adSpend = ads.counted ? ads.total : 0;
  for (const [date, amount] of Object.entries(ads.byDay)) {
    bucketFor(bucketFn(date)).adSpend += amount;
  }

  // Every day of a daily range gets a point, even a quiet one: a day with
  // no sales otherwise just vanishes from the axis and the chart reads as a
  // shorter period than the one selected.
  if (granularity === 'day' && startDate && endDate) {
    const from = Date.parse(`${isoDate(startDate)}T00:00:00Z`);
    const to = Date.parse(`${isoDate(endDate)}T00:00:00Z`);
    for (let t = from, n = 0; t <= to && n < 400; t += 86400000, n += 1) {
      bucketFor(new Date(t).toISOString().slice(0, 10));
    }
  }

  // Pathao bills delivery as ONE invoice total for the period, so there is no
  // per-day figure to read. Spread that total over the days by parcels sent
  // that day (each weighted by its own fee) — the daily bars then add up to
  // exactly the Delivery number on the card, and a busy dispatch day carries
  // more of it than a quiet one. When there are no parcel dates to go by
  // (Pathao unreachable, or nothing dispatched) fall back to order volume.
  const orderVolume = new Map();
  for (const b of series.values()) if (b.orders > 0) orderVolume.set(b.period, b.orders);
  const deliveryShares = allocateDeliveryCost({
    total: deliveryCost,
    consignments,
    fallbackWeights: orderVolume,
    bucketFn,
    startKey: startDate ? bucketFn(startDate) : null,
    endKey: endDate ? bucketFn(endDate) : null,
  });
  for (const [key, amount] of deliveryShares) bucketFor(key).deliveryCost += amount;

  // Final per-bucket totals: Expense = cost + delivery + manual + ads;
  // Profit = rev - exp. Components are rounded to 2dp so the payload is tidy.
  for (const b of series.values()) {
    for (const k of ['revenue', 'productCost', 'deliveryCost', 'manualExpense', 'adSpend']) {
      b[k] = +b[k].toFixed(2);
    }
    b.expense = +(b.productCost + b.deliveryCost + b.manualExpense + b.adSpend).toFixed(2);
    b.profit = +(b.revenue - b.expense).toFixed(2);
  }

  return {
    orders,
    consignments,
    revenue,
    productCost,
    deliveryCost,
    manualExpense,
    manualMarketing,
    adSpend,
    ads: {
      status: ads.status,
      counted: ads.counted,
      currency: ads.currency,
      rate: ads.rate,
      error: ads.error || null,
    },
    deliveredOrders,
    failedOrders,
    matchedOrders,
    series: Array.from(series.values()).sort((a, b) => a.period.localeCompare(b.period)),
    statusCounts,
    productSales,
    granularity,
  };
}

// Shared TTL for the "expensive, doesn't change second-to-second" caches.
// 5 minutes is short enough that newly placed orders show up on the
// next dashboard refresh, long enough that flipping the date filter
// 10 times in 5 minutes doesn't re-hit Woo + recompute FIFO 10 times.
const DASHBOARD_HEAVY_TTL = 300;

export async function buildDashboard({ startDate, endDate } = {}) {
  const sources = { woo: 'unknown', pathao: 'unknown' };

  // Probe Pathao for connectivity and fetch products + the full order
  // history IN PARALLEL. These three are independent and were
  // previously sequential — each Woo call alone can take a few
  // seconds, so running them serially was a meaningful chunk of the
  // 10s+ dashboard build time. Each call is also tenant-scoped-
  // cached for 5 minutes via `cacheable` so flipping the date filter
  // doesn't re-hit Woo.
  const [storeRes, productsRes, allOrders] = await Promise.all([
    trySource('pathao:store', () =>
      cacheable('analytics:stores', DASHBOARD_HEAVY_TTL, fetchStores),
    ),
    trySource('woo:products', () =>
      cacheable('analytics:products-all', DASHBOARD_HEAVY_TTL, () =>
        fetchAllProducts(),
      ),
    ),
    cacheable('analytics:orders-all', DASHBOARD_HEAVY_TTL, () =>
      fetchAllOrders({}),
    ).catch((err) => {
      logger.warn(`[analytics] all-orders fetch failed: ${err.message}`);
      return [];
    }),
  ]);
  sources.pathao = storeRes.status;
  // When Woo is intentionally disconnected (standalone mode), it's not an
  // error that live Woo is unreachable — report it as 'disconnected' so the
  // portal doesn't show the "WooCommerce unreachable" warning.
  sources.woo = wooDisconnected() ? 'disconnected' : productsRes.status;
  const stores = storeRes.data || [];
  const products = productsRes.data || [];

  // Build the CostLot index once and thread it through both periods. Failures
  // (e.g. Mongo unreachable) just leave lotIndex empty so we fall back to the
  // legacy `_wc_cog_cost` meta and analytics keep working.
  let lotIndex = null;
  try {
    lotIndex = await buildLotIndex(products.map((p) => p.id));
  } catch (e) {
    logger.warn(`[analytics] buildLotIndex failed: ${e.message}`);
  }

  const costMap = buildCostMap(products);

  // FIFO cost-of-goods map. Built ONCE per dashboard build by walking
  // every completed order chronologically and depleting CostLot
  // inventory oldest-first. Caches a per-line-item per-unit cost we can
  // look up while iterating the period orders.
  //
  // The expensive `fetchAllOrders({})` call above is already cached;
  // building the FIFO map from that data is in-memory and fast, so we
  // don't need to cache the map itself separately.
  let fifoCostMap = null;
  try {
    const liveOrders = (allOrders || []).filter((o) => !isArchivedOrder(o));
    fifoCostMap = await buildFifoCostMap({
      companyId: requireActiveCompanyId(),
      orders: liveOrders,
      fallbackCostMap: costMap,
    });
  } catch (e) {
    logger.warn(`[analytics] buildFifoCostMap failed: ${e.message}`);
  }

  const productCtx = {
    productById: new Map(products.map((p) => [p.id, p])),
    costMap,
    lotIndex,
    fifoCostMap,
  };

  // Run the current and previous periods in parallel. Each buildPeriod
  // fires its own Woo orders fetch + Pathao consignment fetch + Pathao
  // invoice fetch + Expense query, so doing them serially doubled the
  // wall-clock time. They're fully independent — share no state.
  const prevRange = shiftRange(startDate, endDate);
  const [current, previous] = await Promise.all([
    buildPeriod({ startDate, endDate }, productCtx, sources),
    prevRange && sources.woo !== 'down'
      ? buildPeriod(prevRange, productCtx, { ...sources })
      : Promise.resolve(null),
  ]);

  // True net profit = revenue minus every cost bucket: product cost
  // (FIFO), delivery (Pathao consignment fees), manual operating
  // expenses (rent, salaries, marketing, etc.) and Meta ad spend (0 unless
  // an ad account is connected and counted). The old formula left
  // manualExpense out, which gave a misleadingly high "profit" — and
  // disagreed with the dashboard's own front-end Net Profit card,
  // which subtracted manualExpense but NOT deliveryCost. One formula
  // here, the entire app consumes it.
  const profit =
    current.revenue -
    current.productCost -
    current.deliveryCost -
    current.manualExpense -
    current.adSpend;
  const prevProfit = previous
    ? previous.revenue -
      previous.productCost -
      previous.deliveryCost -
      previous.manualExpense -
      previous.adSpend
    : 0;

  const successRate =
    current.matchedOrders > 0
      ? +((current.deliveredOrders / current.matchedOrders) * 100).toFixed(2)
      : 0;
  const prevSuccessRate =
    previous && previous.matchedOrders > 0
      ? +((previous.deliveredOrders / previous.matchedOrders) * 100).toFixed(2)
      : 0;

  const activeCompany = getActiveCompany();
  const lowThreshold =
    activeCompany?.lowStockThreshold ?? config.inventory.lowStockThreshold;
  const lowStockProducts = products
    .filter(
      (p) =>
        p.manage_stock &&
        typeof p.stock_quantity === 'number' &&
        p.stock_quantity <= lowThreshold,
    )
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      stock: p.stock_quantity,
      price: parseFloat(p.price) || 0,
      image: p.images?.[0]?.src || null,
    }))
    .sort((a, b) => a.stock - b.stock);

  // Inventory aggregates surfaced on the dashboard so the merchant sees
  // stock health at a glance without leaving the home screen.
  let totalStock = 0;
  let outOfStock = 0;
  let lowStock = 0;
  for (const p of products) {
    if (p.manage_stock && typeof p.stock_quantity === 'number') {
      totalStock += p.stock_quantity;
      if (p.stock_quantity === 0 || p.stock_status === 'outofstock') {
        outOfStock += 1;
      } else if (p.stock_quantity <= lowThreshold) {
        lowStock += 1;
      }
    } else if (p.stock_status === 'outofstock') {
      outOfStock += 1;
    }
  }
  const inventory = {
    totalProducts: products.length,
    totalStock,
    outOfStock,
    lowStock,
    threshold: lowThreshold,
  };

  // Common shape builder so topProducts and productCostBreakdown stay
  // in lock-step — frontend can rely on the same fields in both lists.
  // `avgSellingPrice` = revenue / qty (what each unit actually sold for,
  // including discounts / shipping uplifts). `avgBuyingPrice` = FIFO
  // cost / qty (what each unit actually cost us). `margin` rolled in
  // so the top-products list can show "Profit: ৳N" without the
  // frontend having to do the subtraction.
  const shapeProductRow = (p) => {
    const meta = productCtx.productById.get(p.productId);
    const revenue = +p.revenue.toFixed(2);
    const cost = +(p.cost || 0).toFixed(2);
    const qty = Number(p.quantity) || 0;
    return {
      productId: p.productId,
      // Line items sometimes carry a blank name (e.g. Woo-disconnected
      // orders whose product wasn't found in the mirror at write time) —
      // fall back to the current product record so the row doesn't render
      // a bare id/number instead of a name.
      name: p.name || meta?.name || `Product #${p.productId}`,
      sku: meta?.sku || null,
      image: meta?.images?.[0]?.src || null,
      quantity: qty,
      lineCount: p.lineCount || 0,
      revenue,
      cost,
      avgSellingPrice: qty > 0 ? +(revenue / qty).toFixed(2) : 0,
      avgBuyingPrice: qty > 0 ? +(cost / qty).toFixed(2) : 0,
      margin: +(revenue - cost).toFixed(2),
    };
  };

  const topProducts = Array.from(current.productSales.values())
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5)
    .map(shapeProductRow);

  // Full per-product FIFO cost breakdown for the period — drives the
  // "View" modal on the Product Cost card. Sorted by cost contribution
  // so the products that dominate the headline number are at the top.
  // Includes every product sold in the period (not just the top 5).
  const productCostBreakdown = Array.from(current.productSales.values())
    .filter((p) => Number(p.quantity) > 0)
    .map(shapeProductRow)
    .sort((a, b) => b.cost - a.cost);

  const ordersByStatus = Object.entries(current.statusCounts)
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => b.count - a.count);

  // Stock forecast: project run-out date and reorder qty per product.
  // Velocity = units sold in the selected range / days in that range.
  // If no range is given, default to a 30-day window for the math (the
  // dashboard's default filter is also "last 30 days", so this lines up).
  const FORECAST_HORIZON_DAYS = 30;
  const rangeDays = (() => {
    if (startDate && endDate) {
      const s = new Date(startDate).getTime();
      const e = new Date(endDate).getTime();
      return Math.max(1, Math.ceil((e - s) / 86400000) + 1);
    }
    return 30;
  })();
  const now = Date.now();
  const stockForecast = products
    .filter((p) => typeof p.stock_quantity === 'number')
    .map((p) => {
      const sold = current.productSales.get(p.id)?.quantity || 0;
      const dailyRate = sold / rangeDays;
      const stock = p.stock_quantity;
      const daysLeft = dailyRate > 0 ? stock / dailyRate : null;
      const stockoutDate =
        daysLeft != null
          ? new Date(now + daysLeft * 86400000).toISOString().slice(0, 10)
          : null;
      const projectedNeed = Math.ceil(dailyRate * FORECAST_HORIZON_DAYS);
      const reorderQty = Math.max(0, projectedNeed - stock);
      return {
        id: p.id,
        name: p.name,
        sku: p.sku || null,
        image: p.images?.[0]?.src || null,
        stock,
        sold,
        dailyRate: +dailyRate.toFixed(2),
        daysLeft: daysLeft != null ? +daysLeft.toFixed(1) : null,
        stockoutDate,
        projectedNeed,
        reorderQty,
      };
    })
    // Urgent first (lowest daysLeft); products with no sales sink to bottom.
    .sort((a, b) => {
      if (a.daysLeft == null && b.daysLeft == null) return b.stock - a.stock;
      if (a.daysLeft == null) return 1;
      if (b.daysLeft == null) return -1;
      return a.daysLeft - b.daysLeft;
    });

  const recentOrders = current.orders.slice(0, 10).map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status,
    total: parseFloat(o.total) || 0,
    customer: `${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`.trim(),
    city: o.billing?.city || null,
    date: o.date_created,
  }));

  return {
    range: { startDate: startDate || null, endDate: endDate || null },
    granularity: current.granularity,
    sources,
    ads: current.ads,
    store: stores[0] || null,
    totals: {
      orders: current.orders.length,
      revenue: +current.revenue.toFixed(2),
      productCost: +current.productCost.toFixed(2),
      deliveryCost: +current.deliveryCost.toFixed(2),
      // Manual operating expenses (rent / salaries / marketing) summed
      // over the period. Exposed so the dashboard card can show the
      // exact same number we subtracted, and so any future surface
      // doesn't have to fetch /expenses/summary just to redo the math.
      manualExpense: +current.manualExpense.toFixed(2),
      // The part of manualExpense filed under "Marketing" (already inside
      // manualExpense — NOT an extra cost), for the double-count warning.
      manualMarketing: +current.manualMarketing.toFixed(2),
      // Meta ad spend in ৳ — 0 when it isn't being counted; `ads` below says
      // whether that's because it's off, unconfigured, or unreachable.
      adSpend: +current.adSpend.toFixed(2),
      profit: +profit.toFixed(2),
      successRate,
      matchedOrders: current.matchedOrders,
      deliveredOrders: current.deliveredOrders,
      failedOrders: current.failedOrders,
    },
    deltas: previous
      ? {
          orders: pctChange(current.orders.length, previous.orders.length),
          revenue: pctChange(current.revenue, previous.revenue),
          profit: pctChange(profit, prevProfit),
          successRate: +(successRate - prevSuccessRate).toFixed(1),
        }
      : null,
    series: current.series,
    ordersByStatus,
    topProducts,
    productCostBreakdown,
    lowStockProducts,
    inventory,
    stockForecast,
    forecast: {
      lookbackDays: rangeDays,
      horizonDays: FORECAST_HORIZON_DAYS,
    },
    recentOrders,
    generatedAt: new Date().toISOString(),
  };
}
