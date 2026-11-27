import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { Automation, getTriggerForEvent } from '../models/automation.model.js';
import { Customer } from '../models/customer.model.js';
import {
  triggerAutomations,
  audienceToMongoQuery,
} from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

/**
 * Recurring calendar trigger — fires on a day the operator picks, over
 * and over, with no dates to maintain.
 *
 *   · monthly — "the 5th of every month"
 *   · yearly  — "5 March, every year"
 *
 * Distinct from `calendar_event`, which fires on specific PICKED dates.
 * That trigger already repeats yearly (it matches MM-DD, so a date
 * chosen in 2026 fires again in 2027), but it can't express a monthly
 * cycle and needs a date list kept up to date. This one needs neither.
 *
 * Stored shape:
 *   trigger.params = { mode: 'monthly' | 'yearly', day: 1-31, month: 1-12 }
 * `month` is read in yearly mode only.
 */

/**
 * The day this rule actually lands on in a given month.
 *
 * A rule of "the 31st" has no 31st to land on in April, and "29 February"
 * has none in a common year. Both clamp to the LAST day of the month
 * rather than being skipped — an end-of-month automation that silently
 * missed April and June would be worse than one that fires on the 30th.
 */
export function effectiveDay(day, year, month /* 1-12 */) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.min(Math.max(1, Number(day) || 1), lastDay);
}

/** Does `params` land on `now`? Exported so the portal can preview it. */
export function matchesToday(params, now = new Date()) {
  const day = Number(params?.day);
  if (!Number.isFinite(day) || day < 1 || day > 31) return false;

  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const d = now.getUTCDate();

  if (params?.mode === 'yearly') {
    const month = Number(params?.month);
    if (!Number.isFinite(month) || month < 1 || month > 12) return false;
    if (m !== month) return false;
    return d === effectiveDay(day, y, month);
  }
  // Monthly is the default — every month on the chosen day.
  return d === effectiveDay(day, y, m);
}

async function fireRecurringForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'recurring_date' },
      { 'trigger.event': 'recurring_date' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  let matched = 0;
  let fired = 0;

  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'recurring_date');
    if (!matchesToday(trigger?.params, now)) continue;
    matched += 1;

    // Broadcast-style, same as calendar_event: the audience filter is
    // the "who", the date is the "when".
    const q = audienceToMongoQuery(company._id, automation.audience);
    const customers = await Customer.find(q);
    for (const customer of customers) {
      try {
        const out = await triggerAutomations('recurring_date', {
          companyId: company._id,
          customer,
          extra: {
            eventName: trigger?.params?.label || '',
            eventDate: todayKey,
            recurrence: trigger?.params?.mode === 'yearly' ? 'yearly' : 'monthly',
          },
          // Scope to THIS automation so peers with different schedules
          // aren't dragged in by the engine's own lookup.
          automationIds: [String(automation._id)],
          triggeredBy: 'recurring_date',
          // Per (automation, customer, calendar day) — a monthly rule
          // fires once each month and a re-run of the cron the same day
          // is a no-op.
          idempotencyKey: `recurring_date:${automation._id}:${customer._id}:${todayKey}`,
        });
        fired += out.fired;
      } catch (err) {
        logger.warn(
          `[recurringDate][${company.slug}] ${customer.phone}: ${err.message}`,
        );
      }
    }
  }
  return { matched, fired };
}

export async function runRecurringDateTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await fireRecurringForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] recurring dates · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] recurring date failed: ${e.message}`);
    }
  }
}

// Daily at 09:15 UTC — mid-afternoon in Bangladesh, so a monthly
// newsletter lands during waking hours rather than overnight.
export function startRecurringDateCron() {
  cron.schedule(
    '15 9 * * *',
    () => {
      logger.info('[cron] running recurring-date automations');
      runRecurringDateTasks().catch((e) =>
        logger.error(`[cron] recurring date failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled recurring-date automations (daily 09:15 UTC)');
}
