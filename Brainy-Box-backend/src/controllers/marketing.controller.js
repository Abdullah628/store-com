import { asyncHandler } from '../middleware/asyncHandler.js';
import { buildMarketingDashboard } from '../services/marketingDashboard.service.js';
import { buildMarketingReport } from '../services/marketingReport.service.js';
import { cacheable, invalidate } from '../utils/cache.js';

// Default window when the portal doesn't pass one. 30 days is long
// enough for daily noise to average out without making the first paint
// wait on a month of Facebook pagination.
const DEFAULT_DAYS = 30;
const CACHE_TTL = 300;

function resolveRange(query) {
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const until = isDate(query.until) ? query.until : new Date().toISOString().slice(0, 10);
  if (isDate(query.since)) {
    // A backwards range silently returns nothing from Woo and 422s at
    // Pathao — reject it here with a message instead.
    return query.since <= until ? { since: query.since, until } : null;
  }
  const d = new Date(`${until}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (DEFAULT_DAYS - 1));
  return { since: d.toISOString().slice(0, 10), until };
}

export const getMarketingDashboard = asyncHandler(async (req, res) => {
  const range = resolveRange(req.query);
  if (!range) {
    return res.status(400).json({ error: 'The start date is after the end date' });
  }
  const key = `marketing:${req.company._id}:${range.since}:${range.until}`;
  if (req.query.refresh === '1') await invalidate('marketing:');
  const data = await cacheable(key, CACHE_TTL, () => buildMarketingDashboard(range));
  res.json(data);
});

/**
 * The full daily-performance report: KPIs, P&L, funnel, per-ad, product
 * margins, orders and what to do next — for ONE date range.
 *
 * Every section of the page can carry its own range, so the portal asks
 * once per distinct range and React Query dedupes the rest. Cached per
 * company+range for the same 5 minutes as the dashboard, since it reads
 * the same orders.
 */
export const getMarketingReport = asyncHandler(async (req, res) => {
  const range = resolveRange(req.query);
  if (!range) {
    return res.status(400).json({ error: 'The start date is after the end date' });
  }
  if (req.query.refresh === '1') await invalidate('marketing:');
  const key = `marketing:report:${req.company._id}:${range.since}:${range.until}`;
  const data = await cacheable(key, CACHE_TTL, () => buildMarketingReport(range));
  res.json(data);
});
