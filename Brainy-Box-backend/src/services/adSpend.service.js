import { cacheable } from '../utils/cache.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';
import { fetchDailyInsights } from './facebookAds.service.js';
import { readRow } from './facebookAdsMetrics.js';

// How the dashboard learns what was spent on Meta ads. analytics.service.js
// asks for the spend of the SAME date range as everything else on the page
// and gets it back per day, already in ৳, so it slots into expenses and
// profit exactly like delivery or manual costs do.

export const STORE_CURRENCY = 'BDT';
const CACHE_TTL_SECONDS = 900; // Meta's numbers move slowly; matches getInsights
const SOFT_TIMEOUT_MS = 8000; // a slow Meta must not hold the dashboard up
const FAILURE_BACKOFF_MS = 60_000; // …nor a dead token retried on every load
const ALL_TIME_MONTHS = 36; // Meta keeps ~37 months of insights

// `${companyId}:${accountId}` → { until, message }. A failing account is
// skipped for a minute instead of costing every dashboard load a timeout.
const failures = new Map();

const day = (v) => String(v).slice(0, 10);

/**
 * The dashboard's date range as Meta wants it: plain YYYY-MM-DD both ends.
 * An open range ("All time") becomes the last 36 months, which is all Meta
 * will return anyway. null when the range is empty/backwards.
 */
export function resolveAdRange({ startDate, endDate } = {}) {
  const until = endDate ? day(endDate) : new Date().toISOString().slice(0, 10);
  let since;
  if (startDate) {
    since = day(startDate);
  } else {
    const d = new Date(`${until}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - ALL_TIME_MONTHS);
    since = d.toISOString().slice(0, 10);
  }
  return since <= until ? { since, until } : null;
}

/**
 * Forget recent Facebook failures so the next dashboard build asks again.
 * Called when the merchant hits Refresh or changes the connection — they
 * shouldn't wait out the back-off after fixing the very thing that failed.
 */
export function clearAdSpendFailures() {
  failures.clear();
}

/** Whether this company has finished connecting an ad account. */
export function isAdAccountConnected(company) {
  return !!(company?.facebookAdsAccessToken && company?.facebookAdsAccountId);
}

/**
 * ৳ per 1 unit of `currency`: 1 for BDT, the merchant's own saved rate for
 * anything else, 0 when that rate hasn't been set (spend can't be converted).
 */
export function fxRateFor(company, currency) {
  if (!currency || currency === STORE_CURRENCY) return 1;
  const rate = Number(company?.facebookAdsFxRate);
  return Number.isFinite(rate) && rate > 0 ? rate : 0;
}

/** Per-day account insights for the range, cached per company+account+range. */
export function getDailyInsightRows(company, { since, until }) {
  const accountId = company.facebookAdsAccountId;
  return cacheable(`fbads:daily:${accountId}:${since}:${until}`, CACHE_TTL_SECONDS, () =>
    fetchDailyInsights({
      accessToken: company.decryptCreds().facebookAdsAccessToken,
      adAccountId: accountId,
      since,
      until,
    }),
  );
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Facebook took too long to answer')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Meta ad spend for the range, per day, in ৳.
 *
 * Never throws — the dashboard must keep working when Facebook doesn't. The
 * result says why it might be missing instead:
 *   status 'live'          → counted, `total` / `byDay` are real
 *          'not_connected' → no ad account linked; nothing to add
 *          'off'           → merchant turned "count as expense" off
 *          'needs_rate'    → account isn't in BDT and no rate is saved yet
 *          'error'         → Facebook unreachable / token rejected
 * `counted` is true only when `total` should be added to expenses.
 */
export async function getAdSpend({ startDate, endDate } = {}) {
  const company = getActiveCompany();
  const none = { status: 'not_connected', counted: false, total: 0, byDay: {}, currency: null, rate: 0 };

  if (!company || typeof company.decryptCreds !== 'function' || !isAdAccountConnected(company)) {
    return none;
  }
  if (company.facebookAdsCountAsExpense === false) return { ...none, status: 'off' };

  const range = resolveAdRange({ startDate, endDate });
  if (!range) return { ...none, status: 'live', counted: true };

  const failKey = `${company._id}:${company.facebookAdsAccountId}`;
  const failed = failures.get(failKey);
  if (failed && failed.until > Date.now()) return { ...none, status: 'error', error: failed.message };

  let rows;
  try {
    rows = await withTimeout(getDailyInsightRows(company, range), SOFT_TIMEOUT_MS);
    failures.delete(failKey);
  } catch (err) {
    logger.warn(`[ads] Facebook daily insights failed: ${err.message}`);
    failures.set(failKey, { until: Date.now() + FAILURE_BACKOFF_MS, message: err.message });
    return { ...none, status: 'error', error: err.message };
  }

  const currency = rows.find((r) => r.account_currency)?.account_currency || STORE_CURRENCY;
  const rate = fxRateFor(company, currency);
  if (rows.length > 0 && rate === 0) return { ...none, status: 'needs_rate', currency };

  const byDay = {};
  let total = 0;
  for (const row of rows) {
    const amount = readRow(row).spend * rate;
    byDay[row.date_start] = (byDay[row.date_start] || 0) + amount;
    total += amount;
  }
  return { status: 'live', counted: true, total, byDay, currency, rate };
}
