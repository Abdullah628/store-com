import { fmtInt, fmtDec } from '../../utils/chartFormat.js';

/**
 * Money formatters for the Facebook Ads section. The backend converts money
 * to ৳ whenever it can; when the ad account isn't in BDT and no exchange rate
 * is saved yet the numbers stay in the account's own currency, and this
 * labels them that way (never ৳) so USD can't be mistaken for taka.
 */
export function makeMoney(report) {
  const isBdt = !report || report.moneyCurrency === 'BDT';
  const prefix = isBdt ? '৳ ' : `${report.moneyCurrency} `;
  return {
    isBdt,
    prefix,
    // Totals: whole taka; foreign currency keeps cents (small numbers).
    big: (n) => `${prefix}${isBdt ? fmtInt(n) : fmtDec(n, 2)}`,
    // Per-click / per-purchase costs: always two decimals, '—' when unknown.
    unit: (n) => (n > 0 ? `${prefix}${fmtDec(n, 2)}` : '—'),
  };
}

const ADDITIVE = [
  'spend',
  'impressions',
  'clicks',
  'linkClicks',
  'landingPageViews',
  'addToCart',
  'checkouts',
  'purchases',
  'purchaseValue',
];

/**
 * Chart points from the server's daily rows. Daily as-is, or added up into
 * months when the dashboard itself is showing months (ranges over ~90 days) —
 * only additive measures are summed; ratios are recomputed from the sums.
 */
export function pointsFor(daily, granularity) {
  const rows = daily || [];
  if (granularity === 'day') return rows.map((d) => ({ ...d, period: d.date }));
  const months = new Map();
  for (const d of rows) {
    const key = d.date.slice(0, 7);
    const m = months.get(key) || { period: key, ...Object.fromEntries(ADDITIVE.map((k) => [k, 0])) };
    for (const k of ADDITIVE) m[k] += d[k] || 0;
    months.set(key, m);
  }
  return [...months.values()]
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((m) => ({
      ...m,
      ctr: m.impressions > 0 ? (m.linkClicks / m.impressions) * 100 : 0,
      roas: m.spend > 0 ? m.purchaseValue / m.spend : 0,
    }));
}
