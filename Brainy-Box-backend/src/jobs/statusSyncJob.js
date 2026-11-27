import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { syncRecentStatusesForActiveTenant } from '../services/statusSync.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

// Background Pathao→order status sync, for every active company.
//
// Previously this ONLY ran as a side-effect of an operator having the
// Orders page open (its useEffect fired syncPathaoStatuses on load/range
// change) — so an order's status (and therefore the dashboard's revenue,
// which only counts `completed` orders) could sit stale indefinitely if
// nobody happened to have that page open. This cron is the always-on
// backstop; orders.controller.js / dashboard.controller.js ALSO trigger
// a background sync on every page load (see triggerBackgroundStatusSync
// in statusSync.service.js) so status is fresh the moment someone opens
// the portal, not just every 5 minutes.
export async function runStatusSyncTask() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await syncRecentStatusesForActiveTenant();
          if (out.succeeded > 0 || out.failed > 0) {
            logger.info(
              `[cron][${company.slug}] statusSync · ${out.succeeded} updated · ${out.failed} failed · ${out.alreadyMatched} already matched · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] statusSync failed: ${e.message}`);
    }
  }
}

// Every 5 minutes UTC — matches orderEventsJob's cadence.
export function startStatusSyncCron() {
  cron.schedule(
    '*/5 * * * *',
    () => {
      runStatusSyncTask().catch((e) =>
        logger.error(`[cron] statusSync failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled Pathao status sync (every 5 min UTC)');
}
