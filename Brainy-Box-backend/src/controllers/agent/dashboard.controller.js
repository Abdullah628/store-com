import { asyncHandler } from '../../middleware/asyncHandler.js';
import { buildDashboard } from '../../services/analytics.service.js';
import { cacheable } from '../../utils/cache.js';

// GET /agent/dashboard — admin scope only (see requireAgentAdminScope in
// agent.routes.js). Same cache key convention as dashboard.controller.js's
// getDashboard so an agent poll and a portal page-load share one cache
// entry instead of each forcing their own Woo refetch.
export const getAgentDashboard = asyncHandler(async (req, res) => {
  const { startDate, endDate } = req.query;
  const key = `dashboard:${startDate || 'all'}:${endDate || 'all'}`;
  const data = await cacheable(key, undefined, () => buildDashboard({ startDate, endDate }));
  res.json(data);
});
