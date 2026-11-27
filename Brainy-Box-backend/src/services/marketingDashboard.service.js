import { fetchAllOrders } from './woo.service.js';
import { getAdSpend } from './adSpend.service.js';
import { isArchivedOrder } from '../utils/orderArchive.js';

/**
 * Marketing dashboard — ad spend measured against REAL sales.
 *
 * The Facebook panel on the main dashboard reports Meta's own numbers:
 * purchases and ROAS as the pixel saw them. Those are attribution
 * estimates — they double-count across devices, miss cash-on-delivery
 * entirely, and never learn that an order was later cancelled. For a
 * store where most orders are COD and a real share get cancelled before
 * delivery, that gap is the difference between a campaign looking
 * profitable and actually being profitable.
 *
 * So every sales figure here comes from the portal's own order data,
 * bucketed by day and matched against that day's spend. Meta supplies
 * only the spend and the traffic metrics — the things it genuinely
 * knows.
 */

// Statuses that represent money actually earned. Mirrors
// analytics.service: pending / processing / on-hold aren't real money
// yet, so counting them would flatter every ratio on this page.
const COMPLETED = new Set(['completed']);
const CANCELLED = new Set(['cancelled', 'failed']);
const REFUNDED = new Set(['refunded']);

function dayKey(value) {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function emptyDay(date) {
  return {
    date,
    spend: 0,
    orders: 0,
    orderAmount: 0,
    completedOrders: 0,
    completedAmount: 0,
    cancelledOrders: 0,
    cancelledAmount: 0,
    refundedOrders: 0,
    pendingOrders: 0,
  };
}

/** Every date from `since` to `until` inclusive, so charts have no gaps. */
function eachDay(since, until) {
  const out = [];
  const d = new Date(`${since}T00:00:00Z`);
  const end = new Date(`${until}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/**
 * Ratios derived once, so the portal never divides by zero or invents a
 * number from a day with no spend.
 *
 * `roas` deliberately uses COMPLETED revenue, not all orders placed: an
 * order that gets cancelled produced no money, and counting it would
 * reproduce exactly the overstatement this page exists to avoid.
 */
function withRatios(row) {
  const { spend, orders, completedOrders, completedAmount, cancelledOrders } = row;
  return {
    ...row,
    roas: spend > 0 ? +(completedAmount / spend).toFixed(2) : null,
    costPerOrder: orders > 0 && spend > 0 ? +(spend / orders).toFixed(2) : null,
    costPerCompletedOrder:
      completedOrders > 0 && spend > 0 ? +(spend / completedOrders).toFixed(2) : null,
    avgOrderValue: orders > 0 ? +(row.orderAmount / orders).toFixed(2) : null,
    cancelRate:
      orders > 0 ? +((cancelledOrders / orders) * 100).toFixed(1) : null,
  };
}

/**
 * Per-day spend vs real sales for a date range.
 *
 * Both halves degrade independently: no ad connection still shows real
 * sales (spend 0), and a Woo outage still shows spend. Neither throws —
 * a marketing page that 500s because one upstream blinked is worse than
 * one showing a partial picture.
 */
export async function buildMarketingDashboard({ since, until }) {
  const [orders, adSpend] = await Promise.all([
    fetchAllOrders({ startDate: since, endDate: until }).catch(() => []),
    getAdSpend({ startDate: since, endDate: until }).catch(() => null),
  ]);

  const days = new Map(eachDay(since, until).map((d) => [d, emptyDay(d)]));
  const bucket = (date) => {
    if (!date) return null;
    if (!days.has(date)) days.set(date, emptyDay(date));
    return days.get(date);
  };

  // Archived orders are excluded everywhere else on the dashboard; the
  // same rule has to hold here or the two pages disagree.
  const live = (orders || []).filter((o) => !isArchivedOrder(o));

  for (const o of live) {
    const b = bucket(dayKey(o.date_created));
    if (!b) continue;
    const total = parseFloat(o.total) || 0;
    const status = String(o.status || '').toLowerCase();

    b.orders += 1;
    b.orderAmount += total;
    if (COMPLETED.has(status)) {
      b.completedOrders += 1;
      b.completedAmount += total;
    } else if (CANCELLED.has(status)) {
      b.cancelledOrders += 1;
      b.cancelledAmount += total;
    } else if (REFUNDED.has(status)) {
      b.refundedOrders += 1;
    } else {
      b.pendingOrders += 1;
    }
  }

  // getAdSpend returns { byDay: { 'YYYY-MM-DD': amount } } — already
  // converted to BDT when a rate is configured, and already zero when
  // the account is disconnected or the rate is missing (it reports why
  // via `status` rather than throwing).
  for (const [date, amount] of Object.entries(adSpend?.byDay || {})) {
    const b = bucket(dayKey(date));
    if (b) b.spend += Number(amount) || 0;
  }

  const daily = [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => withRatios({ ...d, orderAmount: +d.orderAmount.toFixed(2) }));

  const totals = daily.reduce(
    (acc, d) => {
      for (const k of [
        'spend', 'orders', 'orderAmount', 'completedOrders', 'completedAmount',
        'cancelledOrders', 'cancelledAmount', 'refundedOrders', 'pendingOrders',
      ]) {
        acc[k] += d[k] || 0;
      }
      return acc;
    },
    emptyDay('total'),
  );
  delete totals.date;

  return {
    range: { since, until },
    daily,
    totals: withRatios({ ...totals, spend: +totals.spend.toFixed(2) }),
    // Spend is shown in BDT once a rate is saved; before that it is the
    // ad account's native currency, so the portal must not append ৳.
    currency: adSpend?.rate > 0 ? 'BDT' : adSpend?.currency || null,
    // Tells the portal which half is missing rather than showing a
    // confident zero for something we simply could not read.
    // adSpend statuses: live | not_connected | off | needs_rate | error.
    sources: {
      orders: orders ? 'ok' : 'unavailable',
      adSpend: adSpend?.status || 'unavailable',
      adSpendError: adSpend?.error || null,
    },
  };
}
