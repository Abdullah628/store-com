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

// Match against MM-DD so a holiday picked in 2026 still fires in 2027.
// Stored shape: trigger.params.dates = [{ date: 'YYYY-MM-DD', name: 'Eid' }, ...]
// `daysBefore` shifts every picked date BACKWARDS by N days so an
// "Eid sale on 20 Mar with 7-day lead" fires on 13 Mar. Day shift is
// done on the full date (including year) so year rollovers
// (Dec → Jan) work without any extra math.
function todayMatchesAny(dates, daysBefore = 0) {
  const now = new Date();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const todayMd = `${mm}-${dd}`;
  return (dates || [])
    .map((d) => {
      const ymd = String(d.date || '');
      if (ymd.length < 10) return { ...d, md: '' };
      if (!daysBefore) return { ...d, md: ymd.slice(5) };
      const shifted = new Date(ymd);
      shifted.setUTCDate(shifted.getUTCDate() - daysBefore);
      const sm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
      const sd = String(shifted.getUTCDate()).padStart(2, '0');
      return { ...d, md: `${sm}-${sd}` };
    })
    .filter((d) => d.md === todayMd);
}

async function fireCalendarForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'calendar_event' },
      { 'trigger.event': 'calendar_event' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  const year = new Date().getUTCFullYear();
  let matched = 0;
  let fired = 0;
  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'calendar_event');
    // Signed: positive fires before the date, negative fires after.
    const daysBefore = Math.max(
      -365,
      Math.min(365, Number(trigger?.params?.daysBefore) || 0),
    );
    const hits = todayMatchesAny(trigger?.params?.dates, daysBefore);
    if (hits.length === 0) continue;
    matched += hits.length;

    // Resolve the audience once and fire per matching customer. Calendar
    // events are broadcast-style — the audience filter is the "who".
    const q = audienceToMongoQuery(company._id, automation.audience);
    const customers = await Customer.find(q);
    for (const customer of customers) {
      for (const hit of hits) {
        try {
          const out = await triggerAutomations('calendar_event', {
            companyId: company._id,
            customer,
            extra: {
              eventName: hit.name || '',
              eventDate: hit.date || '',
              // Templates can read this to vary copy by lead time:
              //   {{daysUntilEvent}} > 0 = lead-time fire; 0 = day-of.
              daysUntilEvent: Math.max(0, daysBefore),
              daysAfterEvent: Math.max(0, -daysBefore),
            },
            // Limit the engine's lookup so peer calendar_event automations
            // with different lead times don't get double-counted.
            automationIds: [String(automation._id)],
            triggeredBy: `calendar_event:${hit.name || hit.md}`,
            // Per-(automation, date, year, lead) keeps next-year fires AND
            // per-lead fires distinct so a 7-day-lead and a day-of can
            // both fire from the same picked date without dedupe collision.
            idempotencyKey: `calendar_event:${automation._id}:${customer._id}:${hit.md}:${year}:${daysBefore}`,
          });
          fired += out.fired;
        } catch (err) {
          logger.warn(
            `[calendarEvent][${company.slug}] ${customer.phone}: ${err.message}`,
          );
        }
      }
    }
  }
  return { matched, fired };
}

export async function runCalendarEventTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await fireCalendarForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] calendar events · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] calendar event failed: ${e.message}`);
    }
  }
}

// Daily at 07:00 UTC — runs ahead of the child-birthday cron at 08:00 so
// holiday messages go out first thing in the merchant's day.
export function startCalendarEventCron() {
  cron.schedule(
    '0 7 * * *',
    () => {
      logger.info('[cron] running calendar event scan across all companies');
      runCalendarEventTasks().catch((e) =>
        logger.error(`[cron] calendar event failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled calendar event scan (daily 07:00 UTC)');
}
