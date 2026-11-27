import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { Automation, getTriggerForEvent } from '../models/automation.model.js';
import { triggerAutomations } from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

const DEFAULT_DAYS_INACTIVE = 60;

// "Inactive" is "no order in the last N days". The cron scans customers
// whose `stats.lastOrderAt` is older than the threshold and fires one
// re-engagement email per calendar month — the per-month idempotency key
// prevents the cron from re-sending every day for the same customer.
async function fireInactiveForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'customer_inactive' },
      { 'trigger.event': 'customer_inactive' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  const now = new Date();
  const monthKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  let matched = 0;
  let fired = 0;
  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'customer_inactive');
    const days = Number(trigger?.params?.daysInactive) || DEFAULT_DAYS_INACTIVE;
    const cutoff = new Date(now.getTime() - days * 86_400_000);

    const customers = await Customer.find({
      companyId: company._id,
      isDeleted: { $ne: true },
      'stats.lastOrderAt': { $lte: cutoff, $ne: null },
    });

    for (const customer of customers) {
      matched += 1;
      try {
        const out = await triggerAutomations('customer_inactive', {
          companyId: company._id,
          customer,
          extra: { daysInactive: days, lastOrderAt: customer.stats?.lastOrderAt },
          triggeredBy: 'customer_inactive',
          idempotencyKey: `customer_inactive:${customer._id}:${automation._id}:${monthKey}`,
        });
        fired += out.fired;
      } catch (err) {
        logger.warn(
          `[customerInactive][${company.slug}] ${customer.phone}: ${err.message}`,
        );
      }
    }
  }
  return { matched, fired };
}

export async function runCustomerInactiveTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await fireInactiveForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] inactive customers · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] inactive failed: ${e.message}`);
    }
  }
}

// Daily at 10:00 UTC. Per-month idempotency keeps repeat-scan friendly.
export function startCustomerInactiveCron() {
  cron.schedule(
    '0 10 * * *',
    () => {
      logger.info('[cron] running inactive-customer scan across all companies');
      runCustomerInactiveTasks().catch((e) =>
        logger.error(`[cron] inactive-customer failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled inactive-customer scan (daily 10:00 UTC)');
}
