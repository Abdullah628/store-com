import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { Automation, getTriggerForEvent } from '../models/automation.model.js';
import { fetchAllOrders } from '../services/woo.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

const DEFAULT_DAYS_AFTER = 7;

// Find completed orders that crossed the `daysAfter` threshold today and
// fire the automation. Idempotency key is per-(order, automation) so the
// same order won't trigger the same automation twice — but two different
// review-request automations can each get one shot at it.
async function fireReviewRequestsForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'review_request_due' },
      { 'trigger.event': 'review_request_due' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  // For each automation, compute its target day window and scan once.
  let matched = 0;
  let fired = 0;
  // Cache the WC fetch per (start, end) so multiple automations with the
  // same daysAfter don't re-fetch.
  const orderCache = new Map();
  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'review_request_due');
    const days = Number(trigger?.params?.daysAfter) || DEFAULT_DAYS_AFTER;
    const target = new Date();
    target.setUTCHours(0, 0, 0, 0);
    target.setUTCDate(target.getUTCDate() - days);
    const start = new Date(target);
    const end = new Date(target);
    end.setUTCDate(end.getUTCDate() + 1);

    const key = `${start.toISOString()}:${end.toISOString()}`;
    let orders;
    if (orderCache.has(key)) {
      orders = orderCache.get(key);
    } else {
      try {
        orders = await fetchAllOrders({
          startDate: start.toISOString(),
          endDate: end.toISOString(),
          status: 'completed',
        });
      } catch (err) {
        logger.warn(
          `[reviewRequest][${company.slug}] WC fetch failed: ${err.message}`,
        );
        orders = [];
      }
      orderCache.set(key, orders);
    }

    for (const order of orders) {
      matched += 1;
      try {
        const customer = await findCustomerForOrder(company._id, order);
        if (!customer) continue;
        const out = await triggerAutomations('review_request_due', {
          companyId: company._id,
          customer,
          order,
          extra: { daysAfter: days },
          triggeredBy: 'review_request_due',
          idempotencyKey: `review_request:${order.id}:${automation._id}`,
        });
        fired += out.fired;
      } catch (err) {
        logger.warn(
          `[reviewRequest][${company.slug}] order ${order.id} failed: ${err.message}`,
        );
      }
    }
  }
  return { matched, fired };
}

export async function runReviewRequestTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await fireReviewRequestsForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] review requests · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(
        `[cron][${company.slug}] review request failed: ${e.message}`,
      );
    }
  }
}

// Daily at 09:00 UTC — runs after child_birthday (08:00) so the two don't
// share a noisy minute. Idempotent: per-order-per-automation key.
export function startReviewRequestCron() {
  cron.schedule(
    '0 9 * * *',
    () => {
      logger.info('[cron] running review request scan across all companies');
      runReviewRequestTasks().catch((e) =>
        logger.error(`[cron] review request failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled review request scan (daily 09:00 UTC)');
}
