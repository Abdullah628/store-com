import { asyncHandler } from '../middleware/asyncHandler.js';
import { cacheable, invalidate } from '../utils/cache.js';
import { buildDashboard } from '../services/analytics.service.js';
import { clearAdSpendFailures } from '../services/adSpend.service.js';
import { syncRecentStatusesForActiveTenant } from '../services/statusSync.service.js';
import { logger } from '../utils/logger.js';

export const getDashboard = asyncHandler(async (req, res) => {
  const { startDate, endDate } = req.query;
  if (req.query.refresh === '1') {
    // 'fbads:' too — the dashboard's expenses/profit include Meta ad spend,
    // and Refresh has to actually re-ask Facebook, not replay its 15-min cache
    // (or a recent failure it is backing off from).
    clearAdSpendFailures();
    await Promise.all([invalidate('dashboard:'), invalidate('fbads:')]);
    // Only hit Pathao's live API when the operator explicitly clicks
    // refresh — NOT on every page load (that would call Pathao far more
    // than needed and risks rate-limiting). Awaited so the numbers this
    // response returns already reflect any status Pathao has moved on.
    await syncRecentStatusesForActiveTenant().catch((e) =>
      logger.warn(`[dashboard] status sync on refresh failed: ${e.message}`),
    );
  }
  const key = `dashboard:${startDate || 'all'}:${endDate || 'all'}`;
  const data = await cacheable(key, undefined, () =>
    buildDashboard({ startDate, endDate }),
  );
  res.json(data);
});
