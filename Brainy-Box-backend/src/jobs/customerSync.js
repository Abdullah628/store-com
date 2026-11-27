import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { syncCustomersFromOrders } from '../services/customer.service.js';
import { logger } from '../utils/logger.js';
import { runWithTenant } from '../utils/tenantContext.js';

// Runs a full customer rebuild for every active company. Idempotent: existing
// customers get their stats refreshed; new orders that arrived since the
// last sync show up as fresh Customer rows.
export async function runCustomerSyncTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await syncCustomersFromOrders(company._id);
          logger.info(
            `[cron][${company.slug}] customer sync · ${out.created} new · ` +
              `${out.updated} updated · ${Date.now() - t0}ms`,
          );
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] customer sync failed: ${e.message}`);
    }
  }
}

// Every 30 minutes, on the half-hour (HH:00 and HH:30 UTC).
export function startCustomerSyncCron() {
  cron.schedule(
    '*/30 * * * *',
    () => {
      logger.info('[cron] running customer sync across all companies');
      runCustomerSyncTasks().catch((e) =>
        logger.error(`[cron] customer sync failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled customer sync (every 30 minutes UTC)');
}
