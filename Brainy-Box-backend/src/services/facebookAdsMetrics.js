// Pure helpers that turn Meta Insights rows into the plain numbers the
// dashboard shows. No I/O here — services/facebookAds.service.js fetches,
// this only reads and derives, so it can be tested with a literal row.

// Meta reports the same event under several names depending on where it was
// tracked: `omni_*` is the de-duplicated total across website + app + shop,
// the bare name is the Ads Manager column, and `offsite_conversion.fb_pixel_*`
// is the raw pixel event. They are ALIASES of one number, never parts of it —
// summing them would double count — so take the first one present.
const PREFERRED = {
  purchases: ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase'],
  addToCart: ['omni_add_to_cart', 'add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart'],
  checkouts: [
    'omni_initiated_checkout',
    'initiate_checkout',
    'offsite_conversion.fb_pixel_initiate_checkout',
  ],
  landingPageViews: ['landing_page_view'],
  linkClicks: ['link_click'],
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round = (n, dp = 2) => {
  const f = 10 ** dp;
  return Math.round((n + Number.EPSILON) * f) / f;
};
const div = (a, b) => (b > 0 ? a / b : 0);

function pick(types, entries) {
  if (!Array.isArray(entries)) return 0;
  for (const type of types) {
    const hit = entries.find((e) => e && e.action_type === type);
    if (hit) return num(hit.value);
  }
  return 0;
}

/**
 * The raw, ADDITIVE numbers in one insights row (money still in the ad
 * account's own currency). Additive means safe to sum across days/campaigns.
 */
export function readRow(row = {}) {
  return {
    spend: num(row.spend),
    impressions: num(row.impressions),
    clicks: num(row.clicks),
    linkClicks:
      row.inline_link_clicks != null
        ? num(row.inline_link_clicks)
        : pick(PREFERRED.linkClicks, row.actions),
    landingPageViews: pick(PREFERRED.landingPageViews, row.actions),
    addToCart: pick(PREFERRED.addToCart, row.actions),
    checkouts: pick(PREFERRED.checkouts, row.actions),
    purchases: pick(PREFERRED.purchases, row.actions),
    purchaseValue: pick(PREFERRED.purchases, row.action_values),
  };
}

/** Add up several readRow() results (e.g. days → month). */
export function sumMeasures(list) {
  const out = readRow();
  for (const m of list) for (const k of Object.keys(out)) out[k] += m[k] || 0;
  return out;
}

/**
 * Rates and costs from a set of additive measures. `rate` converts money to
 * the store currency (1 when the account is already in it). Everything is
 * derived from the measures rather than trusted from Meta's own ratio
 * fields, so a total built by summing days stays consistent with its parts.
 */
export function derive(m, rate = 1) {
  const spend = m.spend * rate;
  const purchaseValue = m.purchaseValue * rate;
  return {
    spend: round(spend),
    impressions: m.impressions,
    clicks: m.clicks,
    linkClicks: m.linkClicks,
    landingPageViews: m.landingPageViews,
    addToCart: m.addToCart,
    checkouts: m.checkouts,
    purchases: m.purchases,
    purchaseValue: round(purchaseValue),
    ctr: round(div(m.linkClicks, m.impressions) * 100),
    cpc: round(div(spend, m.linkClicks)),
    cpm: round(div(spend, m.impressions) * 1000),
    costPerPurchase: round(div(spend, m.purchases)),
    roas: round(div(purchaseValue, spend)),
  };
}

/** A row of a whole-range report: derived numbers plus unique-people ones. */
export function describeRow(row, rate = 1) {
  const m = readRow(row);
  const reach = num(row.reach);
  return {
    ...derive(m, rate),
    reach,
    frequency: row.frequency != null ? round(num(row.frequency)) : round(div(m.impressions, reach)),
  };
}

// 'YYYY-MM-DD' ↔ UTC midnight, so day arithmetic never wobbles with the
// server's own timezone.
const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Daily rows for EVERY day in [since, until] — Meta leaves out days with no
 * delivery, which on a chart would silently squash the x-axis. Spans over
 * `maxDays` are returned as-is (a 3-year "all time" chart isn't a per-day
 * picture anyway).
 */
export function fillDays(byDay, since, until, maxDays = 400) {
  const a = toMs(since);
  const b = toMs(until);
  if (!(b >= a) || (b - a) / 86400000 + 1 > maxDays) {
    return [...byDay.keys()].sort().map((d) => byDay.get(d));
  }
  const out = [];
  for (let t = a; t <= b; t += 86400000) {
    const d = toDay(t);
    out.push(byDay.get(d) || { date: d, ...derive(readRow(), 1) });
  }
  return out;
}
