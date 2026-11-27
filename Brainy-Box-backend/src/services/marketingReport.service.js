import { fetchAllOrders } from './woo.service.js';
import {
  getDailyInsightRows,
  fxRateFor,
  isAdAccountConnected,
  STORE_CURRENCY,
} from './adSpend.service.js';
import { fetchAccountSummary, fetchAdInsights } from './facebookAds.service.js';
import { readRow, derive, describeRow } from './facebookAdsMetrics.js';
import { buildProductCostContext, unitCostFor } from './productCostContext.service.js';
import { orderBreakdown } from '../utils/orderMoney.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { phoneKey } from '../utils/phone.js';
import { cacheable } from '../utils/cache.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

/**
 * The daily-performance report, built inside the portal.
 *
 * It answers one question: did the money spent on ads come back? To do
 * that honestly it keeps two things apart that Meta blends together —
 *
 *   · Meta supplies SPEND and TRAFFIC (impressions, clicks, funnel
 *     steps). It genuinely knows those.
 *   · Every sale, taka and margin comes from our own orders. Meta's
 *     "purchases" are attribution estimates: double-counted across
 *     devices, blind to cash-on-delivery, and never told when an order
 *     is cancelled. On a COD store that gap decides whether a campaign
 *     looks profitable or is profitable.
 *
 * Margins use the same cost cascade as the main dashboard's profit
 * (productCostContext.service.js), so the two pages can't disagree about
 * what a product cost.
 *
 * Every section degrades on its own: no ad connection still gives real
 * sales and margins; a Woo/Mongo hiccup still gives ad traffic. Nothing
 * here throws on a missing upstream — `sources` reports what was missed.
 */

// Money is counted on orders PLACED in the range — that is what a daily
// ad report is for ("what did today's spend buy?"). Orders that died are
// excluded, because they never became money; they're reported separately
// as the cancel rate rather than quietly deflating revenue.
const DEAD_STATUSES = new Set(['cancelled', 'failed', 'refunded', 'trash']);
const COMPLETED_STATUSES = new Set(['completed']);

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const round = (n, dp = 2) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};
const div = (a, b) => (b > 0 ? a / b : null);
const pct = (a, b) => (b > 0 ? round((a / b) * 100, 1) : null);

const dayOf = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
};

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

/** The equally long window immediately before [since, until]. */
function previousRange(since, until) {
  const a = Date.parse(`${since}T00:00:00Z`);
  const b = Date.parse(`${until}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  const span = b - a + 86400000;
  return {
    since: new Date(a - span).toISOString().slice(0, 10),
    until: new Date(a - 86400000).toISOString().slice(0, 10),
  };
}

/** Month-to-date, anchored on `until` so a past range reports ITS month. */
function monthToDate(until) {
  const end = new Date(`${until}T00:00:00Z`);
  if (Number.isNaN(end.getTime())) return null;
  return {
    since: `${until.slice(0, 7)}-01`,
    until,
  };
}

/**
 * Every money figure for a set of orders, plus the per-product and
 * per-day rollups the tables and the trend chart need.
 *
 * Gross sales is the pre-discount item subtotal, so "gross − discount =
 * net revenue" reads the way a P&L should. Delivery is deliberately NOT
 * revenue: it is collected for the courier and paid straight out again,
 * so counting it would inflate both sales and margin.
 */
function summariseOrders(orders, costCtx) {
  const out = {
    orders: 0,
    grossSales: 0,
    discounts: 0,
    netRevenue: 0,
    cogs: 0,
    deliveryCollected: 0,
    itemsSold: 0,
    completedOrders: 0,
    completedRevenue: 0,
    cancelledOrders: 0,
    cancelledAmount: 0,
    pendingOrders: 0,
    byProduct: new Map(),
    byDay: new Map(),
    rows: [],
  };

  for (const o of orders) {
    const status = String(o.status || '').toLowerCase();
    const money = orderBreakdown(o);
    const date = dayOf(o.date_created || o.date_created_gmt);

    if (DEAD_STATUSES.has(status)) {
      out.cancelledOrders += 1;
      out.cancelledAmount += money.total;
      continue;
    }

    let cogs = 0;
    const items = o.line_items || [];
    // A coupon discounts the whole order; spread it across the lines so a
    // product's margin reflects the money actually taken for it.
    const gross = money.itemsSubtotal;
    const factor = gross > 0 ? (gross - money.discount) / gross : 1;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const qty = num(item.quantity);
      const unitCost = unitCostFor(costCtx, o, item, i);
      const lineGross = num(item.subtotal !== undefined && item.subtotal !== '' ? item.subtotal : item.total);
      cogs += unitCost * qty;
      out.itemsSold += qty;

      const key = item.product_id || item.name || `line-${i}`;
      const p = out.byProduct.get(key) || {
        productId: item.product_id || null,
        name: item.name || 'Item',
        quantity: 0,
        sell: 0,
        buy: 0,
        orders: 0,
      };
      p.quantity += qty;
      p.sell += lineGross * factor;
      p.buy += unitCost * qty;
      p.orders += 1;
      out.byProduct.set(key, p);
    }

    out.orders += 1;
    out.grossSales += gross;
    out.discounts += money.discount;
    out.netRevenue += gross - money.discount;
    out.cogs += cogs;
    out.deliveryCollected += money.delivery;
    if (COMPLETED_STATUSES.has(status)) {
      out.completedOrders += 1;
      out.completedRevenue += gross - money.discount;
    } else {
      out.pendingOrders += 1;
    }

    if (date) {
      const b = out.byDay.get(date) || { date, orders: 0, netRevenue: 0, cogs: 0 };
      b.orders += 1;
      b.netRevenue += gross - money.discount;
      b.cogs += cogs;
      out.byDay.set(date, b);
    }

    out.rows.push({
      id: o.id,
      number: o.number || String(o.id || ''),
      date,
      status,
      customer: [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(' ').trim()
        || o.billing?.company
        || 'Guest',
      phone: o.billing?.phone || '',
      district: o.shipping?.state || o.billing?.state || o.shipping?.city || o.billing?.city || '',
      items: items.reduce((s, li) => s + num(li.quantity), 0),
      gross: round(gross),
      discount: round(money.discount),
      net: round(gross - money.discount),
      delivery: round(money.delivery),
      cogs: round(cogs),
      profit: round(gross - money.discount - cogs),
      couponCode: money.couponCode || '',
    });
  }

  out.grossProfit = out.netRevenue - out.cogs;
  return out;
}

/** The P&L block for one summarised period + its ad spend. */
function profitAndLoss(sum, adSpend) {
  const netProfit = sum.grossProfit - adSpend;
  return {
    grossSales: round(sum.grossSales),
    discounts: round(sum.discounts),
    netRevenue: round(sum.netRevenue),
    cogs: round(sum.cogs),
    grossProfit: round(sum.grossProfit),
    grossMargin: pct(sum.grossProfit, sum.netRevenue),
    adSpend: round(adSpend),
    netProfit: round(netProfit),
    roi: adSpend > 0 ? pct(netProfit, adSpend) : null,
    blendedRoas: adSpend > 0 ? round(sum.netRevenue / adSpend) : null,
    deliveryCollected: round(sum.deliveryCollected),
    orders: sum.orders,
    itemsSold: sum.itemsSold,
    avgOrderValue: sum.orders > 0 ? round(sum.netRevenue / sum.orders) : null,
    cpl: sum.orders > 0 && adSpend > 0 ? round(adSpend / sum.orders) : null,
    cancelledOrders: sum.cancelledOrders,
    cancelRate: pct(sum.cancelledOrders, sum.orders + sum.cancelledOrders),
    completedOrders: sum.completedOrders,
  };
}

/**
 * Meta's side of the report: spend, traffic and the funnel, for a range.
 * Returns nulls (never throws) when the account isn't connected or
 * Facebook doesn't answer — the caller still has real sales to show.
 */
async function readMeta(company, { since, until }, { withAds = false } = {}) {
  const empty = { status: 'not_connected', spend: 0, summary: null, ads: [], byDay: {}, currency: null, rate: 0 };
  if (!company || typeof company.decryptCreds !== 'function' || !isAdAccountConnected(company)) {
    return empty;
  }
  const accountId = company.facebookAdsAccountId;
  const accessToken = company.decryptCreds().facebookAdsAccessToken;
  const key = `mkreport:${accountId}:${since}:${until}`;

  let dailyRows = [];
  let summaryRow = null;
  let adRows = [];
  try {
    [dailyRows, summaryRow, adRows] = await Promise.all([
      getDailyInsightRows(company, { since, until }),
      cacheable(`${key}:summary`, 900, () =>
        fetchAccountSummary({ accessToken, adAccountId: accountId, since, until }),
      ),
      withAds
        ? cacheable(`${key}:ads`, 900, () =>
            fetchAdInsights({ accessToken, adAccountId: accountId, since, until }),
          ).catch(() => [])
        : Promise.resolve([]),
    ]);
  } catch (err) {
    logger.warn(`[marketing] Facebook read failed: ${err.message}`);
    return { ...empty, status: 'error', error: err.message };
  }

  const currency =
    summaryRow?.account_currency ||
    dailyRows.find((r) => r.account_currency)?.account_currency ||
    'BDT';
  const rate = fxRateFor(company, currency);
  // Without a saved rate, foreign-currency spend cannot be compared with
  // ৳ sales. Report the state instead of quietly mixing two currencies.
  if (rate === 0) {
    return { ...empty, status: 'needs_rate', currency, accountCurrency: currency };
  }

  const byDay = {};
  let spend = 0;
  for (const row of dailyRows) {
    const amount = readRow(row).spend * rate;
    byDay[row.date_start] = (byDay[row.date_start] || 0) + amount;
    spend += amount;
  }

  const ads = adRows
    .map((r) => ({
      id: r.ad_id,
      name: r.ad_name || 'Ad',
      campaign: r.campaign_name || '',
      adset: r.adset_name || '',
      ...describeRow(r, rate),
    }))
    .sort((a, b) => b.spend - a.spend);

  return {
    status: 'live',
    spend,
    summary: summaryRow ? describeRow(summaryRow, rate) : null,
    ads,
    byDay,
    // Every amount above has been through `* rate`, so it is in STORE
    // currency now. Returning the ad account's currency here is what put a
    // "USD" label on taka: a ৳39,984 spend (about $330) read as $39,984,
    // which then made cost-per-order and ROI look catastrophic. Same rule
    // as facebookAds.controller.js's `moneyCurrency` and the marketing
    // dashboard service.
    currency: rate > 0 ? STORE_CURRENCY : currency,
    // What Meta actually bills in — kept so the UI can still say which
    // currency the saved exchange rate converts FROM.
    accountCurrency: currency,
    rate,
  };
}

/** Impressions → clicks → … → purchases, each with its step conversion. */
function buildFunnel(summary, mtdSummary) {
  const stages = [
    ['Impressions', 'impressions'],
    ['Link clicks', 'linkClicks'],
    ['Landing page views', 'landingPageViews'],
    ['Add to cart', 'addToCart'],
    ['Checkout started', 'checkouts'],
    ['Purchases (Meta)', 'purchases'],
  ];
  let previous = null;
  return stages.map(([label, key]) => {
    const value = summary ? summary[key] || 0 : 0;
    const rate = previous == null ? null : pct(value, previous);
    previous = value;
    return { stage: label, key, value, rate, mtd: mtdSummary ? mtdSummary[key] || 0 : 0 };
  });
}

/** Loose name match: is this product the subject of any running ad? */
function advertisedMatcher(ads) {
  const haystack = ads.map((a) => `${a.name} ${a.campaign} ${a.adset}`.toLowerCase());
  if (!haystack.length) return () => false;
  return (productName) => {
    const words = String(productName || '')
      .toLowerCase()
      .split(/[^a-z0-9ঀ-৿]+/)
      .filter((w) => w.length > 2);
    if (!words.length) return false;
    // Two shared words, or one distinctive one, keeps "Car Racing Toy"
    // off "Driving Toy" without needing a product↔ad link Meta never gives us.
    return haystack.some((h) => {
      const hits = words.filter((w) => h.includes(w)).length;
      return hits >= 2 || (words.length === 1 && hits === 1);
    });
  };
}

/**
 * What a media buyer should do next, in plain language, each tied to the
 * number that triggered it. Rules only — no guessing at intent: every
 * item names the ad or product and the figure behind it, so the operator
 * can disagree with the reasoning rather than trust a black box.
 */
function buildRecommendations({ ads, products, funnel, pnl, achievedRoas }) {
  const out = [];
  const totalSpend = ads.reduce((t, a) => t + a.spend, 0);
  // "Spent enough to have bought an order by now": the achieved cost per
  // order, or a tenth of the budget when there are no orders to learn
  // from. Tying it to average ORDER VALUE would let a big spender on an
  // expensive catalogue run all day without ever tripping the rule.
  const noSaleFloor = Math.max(150, pnl.cpl || 0, totalSpend * 0.1);
  // Don't advise scaling something the budget has barely touched.
  const scaleFloor = Math.max(100, totalSpend * 0.05);

  for (const ad of ads.slice(0, 12)) {
    if (ad.spend >= noSaleFloor && ad.purchases === 0) {
      out.push({
        severity: 'bad',
        title: `Pause or refresh “${ad.name}”`,
        detail: `৳ ${Math.round(ad.spend)} spent with no purchase reported. ${
          ad.ctr < 1 ? `CTR is ${ad.ctr}% — the creative is not earning the click.` : 'Clicks arrive but never convert — check the landing page and price.'
        }`,
      });
    } else if (ad.purchases > 0 && ad.roas >= 2 && ad.spend >= scaleFloor) {
      out.push({
        severity: 'good',
        title: `Scale “${ad.name}”`,
        detail: `${ad.roas}× reported ROAS on ৳ ${Math.round(ad.spend)} — the strongest earner in this range. Raise its budget in steps of 20–30%.`,
      });
    }
  }

  // A product whose break-even ROAS is above what ads actually delivered
  // cannot pay for paid traffic — the margin, not the creative, is wrong.
  for (const p of products.filter((x) => x.advertised && x.beRoas != null).slice(0, 6)) {
    if (achievedRoas != null && p.beRoas > achievedRoas) {
      out.push({
        severity: 'warn',
        title: `“${p.name}” cannot pay for its own ads`,
        detail: `Margin ${p.margin}% needs ${p.beRoas}× ROAS to break even; ads delivered ${achievedRoas}×. Raise the price or renegotiate the ৳ ${Math.round(p.buy)} buy cost.`,
      });
    }
  }

  // The funnel's worst step — where the money leaks out. The first
  // transition (impressions → clicks) is skipped: a 2–4% CTR is normal,
  // so it would always "win" this comparison and bury the real leak.
  const leaks = funnel.slice(2).filter((s) => s.rate != null && s.value > 0);
  const worst = leaks.sort((a, b) => a.rate - b.rate)[0];
  if (worst && worst.rate < 50) {
    out.push({
      severity: 'warn',
      title: `Biggest drop-off: ${worst.stage.toLowerCase()}`,
      detail: `Only ${worst.rate}% of the previous step reached ${worst.stage.toLowerCase()}. Fix this step before spending more — extra traffic leaks out at the same rate.`,
    });
  }

  // Sellers nobody is advertising: proven demand, no spend behind it.
  const unadvertised = products.filter((p) => !p.advertised && p.quantity > 0).slice(0, 2);
  for (const p of unadvertised) {
    out.push({
      severity: 'info',
      title: `“${p.name}” sells without ads`,
      detail: `${p.quantity} sold at ${p.margin}% margin with no ad behind it. Bundle it with an advertised product to lift order value without new spend.`,
    });
  }

  if (pnl.adSpend > 0 && pnl.netProfit < 0) {
    out.unshift({
      severity: 'bad',
      title: 'Ad spend is above break-even',
      detail: `৳ ${Math.round(pnl.adSpend)} spent against ৳ ${Math.round(pnl.grossProfit)} gross profit — a net loss of ৳ ${Math.abs(Math.round(pnl.netProfit))}. Cut the ads with no purchases first.`,
    });
  }

  return out.slice(0, 8);
}

/** Percentage change, null when there is nothing to compare against. */
function change(current, previous) {
  if (previous == null || previous === 0) return null;
  return round(((current - previous) / Math.abs(previous)) * 100, 1);
}

export async function buildMarketingReport({ since, until }) {
  const company = getActiveCompany();
  const prev = previousRange(since, until);
  const mtd = monthToDate(until);

  const [costCtx, rangeOrders, prevOrders, mtdOrders, meta, metaPrev, metaMtd] = await Promise.all([
    buildProductCostContext(),
    cacheable(`marketing:orders:${since}:${until}`, 300, () =>
      fetchAllOrders({ startDate: since, endDate: until }),
    ).catch(() => []),
    prev
      ? cacheable(`marketing:orders:${prev.since}:${prev.until}`, 300, () =>
          fetchAllOrders({ startDate: prev.since, endDate: prev.until }),
        ).catch(() => [])
      : Promise.resolve([]),
    mtd
      ? cacheable(`marketing:orders:${mtd.since}:${mtd.until}`, 300, () =>
          fetchAllOrders({ startDate: mtd.since, endDate: mtd.until }),
        ).catch(() => [])
      : Promise.resolve([]),
    readMeta(company, { since, until }, { withAds: true }),
    prev ? readMeta(company, prev) : Promise.resolve(null),
    mtd ? readMeta(company, mtd) : Promise.resolve(null),
  ]);

  const live = (list) => (list || []).filter((o) => !isArchivedOrder(o));
  const sum = summariseOrders(live(rangeOrders), costCtx);
  const sumPrev = summariseOrders(live(prevOrders), costCtx);
  const sumMtd = summariseOrders(live(mtdOrders), costCtx);

  const pnl = profitAndLoss(sum, meta.spend || 0);
  const pnlPrev = profitAndLoss(sumPrev, metaPrev?.spend || 0);
  const pnlMtd = profitAndLoss(sumMtd, metaMtd?.spend || 0);

  // First-time vs repeat: earliest order per phone across ALL history, so
  // a customer who bought last month isn't called new again today.
  const firstSeen = new Map();
  for (const o of costCtx.allOrders || []) {
    const key = phoneKey(o.billing?.phone);
    if (!key) continue;
    const day = dayOf(o.date_created || o.date_created_gmt);
    if (!day) continue;
    const seen = firstSeen.get(key);
    if (!seen || day < seen) firstSeen.set(key, day);
  }

  const orderRows = sum.rows
    .map((r) => {
      const key = phoneKey(r.phone);
      const first = key ? firstSeen.get(key) : null;
      return { ...r, customerType: !key || !first || first >= (r.date || '') ? 'first-time' : 'repeat' };
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.net - a.net);

  const isAdvertised = advertisedMatcher(meta.ads || []);
  const products = [...sum.byProduct.values()]
    .map((p) => {
      const sellUnit = p.quantity > 0 ? p.sell / p.quantity : 0;
      const buyUnit = p.quantity > 0 ? p.buy / p.quantity : 0;
      const gp = sellUnit - buyUnit;
      const margin = pct(gp, sellUnit);
      return {
        productId: p.productId,
        name: p.name,
        quantity: p.quantity,
        advertised: isAdvertised(p.name),
        sell: round(sellUnit),
        buy: round(buyUnit),
        gp: round(gp),
        margin,
        // Break-even ROAS: how many taka of sales each taka of ad spend
        // must return before this product's margin covers it.
        beRoas: gp > 0 ? round(sellUnit / gp) : null,
        revenue: round(p.sell),
        cost: round(p.buy),
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const funnel = buildFunnel(meta.summary, metaMtd?.summary);

  // Attribution: Meta claims these purchases, we know the real order
  // count. The remainder is treated as organic — an estimate, and said to
  // be one in the UI, because Meta's count is itself an estimate.
  const metaPurchases = meta.summary?.purchases || 0;
  const adOrders = Math.min(metaPurchases, sum.orders);
  const organicOrders = Math.max(0, sum.orders - adOrders);
  const attribution = {
    adOrders,
    organicOrders,
    metaPurchases,
    adRevenue: round(sum.orders > 0 ? (sum.netRevenue * adOrders) / sum.orders : 0),
    organicRevenue: round(sum.orders > 0 ? (sum.netRevenue * organicOrders) / sum.orders : 0),
    adShare: pct(adOrders, sum.orders),
  };
  const mtdMetaPurchases = metaMtd?.summary?.purchases || 0;
  const mtdAdOrders = Math.min(mtdMetaPurchases, sumMtd.orders);
  const mtdAttribution = {
    adOrders: mtdAdOrders,
    organicOrders: Math.max(0, sumMtd.orders - mtdAdOrders),
    adRevenue: round(sumMtd.orders > 0 ? (sumMtd.netRevenue * mtdAdOrders) / sumMtd.orders : 0),
    organicRevenue: round(
      sumMtd.orders > 0 ? (sumMtd.netRevenue * (sumMtd.orders - mtdAdOrders)) / sumMtd.orders : 0,
    ),
    adShare: pct(mtdAdOrders, sumMtd.orders),
  };

  const daily = eachDay(since, until).map((date) => {
    const b = sum.byDay.get(date) || { orders: 0, netRevenue: 0, cogs: 0 };
    const spend = meta.byDay?.[date] || 0;
    const grossProfit = b.netRevenue - b.cogs;
    return {
      date,
      orders: b.orders,
      revenue: round(b.netRevenue),
      cogs: round(b.cogs),
      grossProfit: round(grossProfit),
      spend: round(spend),
      netProfit: round(grossProfit - spend),
      roas: spend > 0 ? round(b.netRevenue / spend) : null,
      cpl: b.orders > 0 && spend > 0 ? round(spend / b.orders) : null,
    };
  });

  const achievedRoas = pnl.blendedRoas;
  const recommendations = buildRecommendations({
    ads: meta.ads || [],
    products,
    funnel,
    pnl,
    achievedRoas,
  });

  return {
    range: { since, until },
    previousRange: prev,
    mtdRange: mtd,
    currency: meta.currency || 'BDT',
    // What Meta bills in, and the rate used to bring it into ৳ — so the
    // page can show where a converted spend figure came from.
    accountCurrency: meta.accountCurrency || null,
    fxRate: meta.rate && meta.rate !== 1 ? meta.rate : null,
    kpis: {
      totalSales: pnl.netRevenue,
      totalSalesChange: change(pnl.netRevenue, pnlPrev.netRevenue),
      orders: pnl.orders,
      ordersChange: change(pnl.orders, pnlPrev.orders),
      adSpend: pnl.adSpend,
      adSpendChange: change(pnl.adSpend, pnlPrev.adSpend),
      cpl: pnl.cpl,
      cplChange: change(pnl.cpl ?? 0, pnlPrev.cpl ?? 0),
      netProfit: pnl.netProfit,
      netProfitChange: change(pnl.netProfit, pnlPrev.netProfit),
      roi: pnl.roi,
      blendedRoas: pnl.blendedRoas,
      avgOrderValue: pnl.avgOrderValue,
      discounts: pnl.discounts,
      itemsSold: pnl.itemsSold,
      deliveryCollected: pnl.deliveryCollected,
      mtdCpl: pnlMtd.cpl,
    },
    pnl,
    pnlMtd,
    mtd: {
      range: mtd,
      ...pnlMtd,
      organicRevenue: mtdAttribution.organicRevenue,
      attribution: mtdAttribution,
    },
    attribution,
    funnel,
    ads: meta.ads || [],
    adsTotals: meta.summary,
    products,
    orders: orderRows,
    daily,
    recommendations,
    sources: {
      orders: rangeOrders ? 'ok' : 'unavailable',
      adSpend: meta.status,
      adSpendError: meta.error || null,
      costs: costCtx.fifoCostMap ? 'fifo' : costCtx.lotIndex ? 'lots' : 'product-cost',
    },
  };
}
