import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { Automation, getTriggerForEvent } from '../models/automation.model.js';
import { triggerAutomations } from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

// Returns the match MM-DD for a stored DOB shifted by `offset` days.
// The offset is SIGNED:
//   ·  7 → fires 7 days BEFORE the birthday (a heads-up)
//   ·  0 → the birthday itself
//   · -7 → fires 7 days AFTER  (a thank-you, a "how did it go?")
// The arithmetic below already handled both directions; only the
// caller's clamp to >= 0 prevented after-the-event automations.
//
// Why month-day and not absolute dates: birthdays repeat every year
// so we want a year-agnostic match. Doing the shift on the stored
// DOB (rather than on today) keeps the year-rollover edge case
// trivial — Dec-30 + 7 lead-days = Jan-06 (next year), which we
// represent as a negative day shift on the same Date object that
// `.getUTCMonth() / .getUTCDate()` handles naturally.
function eventMd(dob, offset) {
  if (!dob) return null;
  const d = new Date(dob);
  // Subtracting a POSITIVE offset shifts the DOB backwards (fire early);
  // subtracting a NEGATIVE offset shifts it forwards (fire late).
  if (offset) d.setUTCDate(d.getUTCDate() - offset);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// Mongo doesn't have a clean "month-day matches today" index, so we pull
// customers that have any children and filter in JS. This is fine — children
// is a sparse field and the customer set per company is bounded.
async function fireBirthdaysForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'child_birthday' },
      { 'trigger.event': 'child_birthday' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  const today = new Date();
  const todayMd = `${String(today.getUTCMonth() + 1).padStart(2, '0')}-${String(today.getUTCDate()).padStart(2, '0')}`;
  const year = today.getUTCFullYear();

  const customers = await Customer.find({
    companyId: company._id,
    isDeleted: { $ne: true },
    'children.0': { $exists: true },
  });

  let matched = 0;
  let fired = 0;
  // Per-automation pass: each automation may carry its OWN `daysBefore`
  // value, so we test each one independently against today. Multiple
  // automations on the same event (one for 7-day lead, one for the day-of)
  // is a valid setup — each fires when its shifted MM-DD lands on today.
  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'child_birthday');
    // Signed, and no longer clamped at 0 — negative means "after".
    // Bounded to a year either way so a typo can't shift a birthday
    // into a different month indefinitely.
    const daysBefore = Math.max(
      -365,
      Math.min(365, Number(trigger?.params?.daysBefore) || 0),
    );
    for (const customer of customers) {
      for (const child of customer.children || []) {
        if (!child.dob) continue;
        if (eventMd(child.dob, daysBefore) !== todayMd) continue;
        matched += 1;
        try {
          // Pass the effective lead-time to the automation engine via
          // `extra` so templates can reference {{daysUntilEvent}} etc.
          // when the operator wants the copy to mention it.
          const out = await triggerAutomations('child_birthday', {
            companyId: company._id,
            customer,
            child,
            // Both directions exposed so template copy can read naturally
            // either way; the unused one is 0 rather than negative.
            extra: {
              daysUntilEvent: Math.max(0, daysBefore),
              daysAfterEvent: Math.max(0, -daysBefore),
            },
            // Limit to THIS automation — don't fan out to siblings, each
            // one decides for itself when its lead-time matches today.
            automationIds: [String(automation._id)],
            triggeredBy: 'child_birthday',
            // Dedup per (automation, child, year, lead) — re-running the
            // cron same day won't double-send. Including `daysBefore` in
            // the key means a 7-day-lead fire and a day-of fire from
            // SEPARATE automations stay distinct.
            idempotencyKey: `child_birthday:${automation._id}:${child._id}:${year}:${daysBefore}`,
          });
          fired += out.fired;
        } catch (err) {
          logger.warn(
            `[childBirthday][${company.slug}] fire failed for ${customer.phone}: ${err.message}`,
          );
        }
      }
    }
  }
  return { matched, fired };
}

export async function runChildBirthdayTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await fireBirthdaysForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] child birthdays · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] child birthday failed: ${e.message}`);
    }
  }
}

// Daily at 08:00 UTC. Idempotent within the day via the per-child-per-year
// idempotencyKey, so a manual re-run won't double-send.
export function startChildBirthdayCron() {
  cron.schedule(
    '0 8 * * *',
    () => {
      logger.info('[cron] running child birthday scan across all companies');
      runChildBirthdayTasks().catch((e) =>
        logger.error(`[cron] child birthday failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled child birthday scan (daily 08:00 UTC)');
}
