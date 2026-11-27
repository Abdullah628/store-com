import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { Cart } from '../models/cart.model.js';
import { Customer } from '../models/customer.model.js';
import { Automation, getTriggerForEvent } from '../models/automation.model.js';
import { triggerAutomations } from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { phoneKey } from '../utils/phone.js';
import { logger } from '../utils/logger.js';
import { fmtBDT } from '../services/templateVars.js';

const DEFAULT_HOURS_INACTIVE = 3;

// Flips stale carts to 'abandoned' for the portal Carts page's visibility —
// runs for EVERY company on EVERY tick regardless of whether any
// cart_abandoned automation is configured (a merchant with no automation
// still benefits from seeing which carts have gone cold). Uses the fixed
// default threshold; automation firing below can use a longer per-
// automation threshold independently — status here is a display concern,
// not the automation's eligibility gate.
async function markStaleCartsAbandoned(companyId) {
  const cutoff = new Date(Date.now() - DEFAULT_HOURS_INACTIVE * 3_600_000);
  await Cart.updateMany(
    {
      companyId,
      status: 'active',
      lastActiveAt: { $lte: cutoff },
      'lines.0': { $exists: true },
      isDeleted: { $ne: true },
    },
    { $set: { status: 'abandoned' } },
  );
}

// Fires the `cart_abandoned` automation trigger for carts old enough per
// each matching automation's own configured threshold. Deliberately NOT
// gated on Cart.status (a cart may already read 'abandoned' from the
// default-threshold pass above while still being fresh-eligible for an
// automation with a longer configured window) — idempotencyKey, tied to
// lastActiveAt, is what actually prevents duplicate fires.
async function fireAbandonedAutomationsForCompany(company) {
  const automations = await Automation.find({
    companyId: company._id,
    isActive: true,
    $or: [
      { 'triggers.event': 'cart_abandoned' },
      { 'trigger.event': 'cart_abandoned' },
    ],
  });
  if (automations.length === 0) return { matched: 0, fired: 0 };

  const now = new Date();
  let matched = 0;
  let fired = 0;

  for (const automation of automations) {
    const trigger = getTriggerForEvent(automation, 'cart_abandoned');
    const hours = Number(trigger?.params?.hoursInactive) || DEFAULT_HOURS_INACTIVE;
    const cutoff = new Date(now.getTime() - hours * 3_600_000);

    const carts = await Cart.find({
      companyId: company._id,
      status: { $ne: 'ordered' },
      lastActiveAt: { $lte: cutoff },
      'lines.0': { $exists: true },
      isDeleted: { $ne: true },
    });

    for (const cart of carts) {
      // Resolve a Customer to personalize/target against — by linked
      // customerId first (set once the shopper is identified), else by
      // the cart's best-known phone. Carts with neither are skipped: no
      // way to reach them or apply audience rules yet.
      let customer = null;
      if (cart.customerId) {
        customer = await Customer.findById(cart.customerId);
      } else if (cart.identity?.phone) {
        const key = phoneKey(cart.identity.phone);
        customer = await Customer.findOne({
          companyId: company._id,
          isDeleted: { $ne: true },
          $or: [{ phoneKey: key }, { phone: cart.identity.phone }],
        });
      }
      if (!customer) continue;

      // Matched by phone rather than by link — persist the link so the
      // portal (Carts list's Recovery column, the Identified filter) sees
      // the same shopper this automation is about to email.
      if (!cart.customerId) {
        cart.customerId = customer._id;
        await Cart.updateOne({ _id: cart._id }, { $set: { customerId: customer._id } });
      }

      matched += 1;
      try {
        const out = await triggerAutomations('cart_abandoned', {
          companyId: company._id,
          customer,
          extra: {
            cartId: String(cart._id),
            // Raw number — kept for conditions/arithmetic.
            cartValue: cart.subtotal,
            // Display-ready ("৳ 1,250"). renderTemplate stringifies vars
            // verbatim, so a raw 1250.5 would print unformatted in an
            // email; templates should use {{cartTotal}} for anything a
            // customer reads.
            cartTotal: fmtBDT(cart.subtotal),
            hoursInactive: hours,
          },
          triggeredBy: 'cart_abandoned',
          // Tied to lastActiveAt (not wall-clock) so a cart that later goes
          // active → abandoned again gets a fresh reminder cycle, while a
          // cart that hasn't changed since its last fire doesn't re-fire
          // every 15-minute tick.
          idempotencyKey: `cart_abandoned:${cart._id}:${automation._id}:${cart.lastActiveAt.getTime()}`,
        });
        fired += out.fired;
      } catch (err) {
        logger.warn(`[cartAbandoned][${company.slug}] cart ${cart._id}: ${err.message}`);
      }
    }
  }
  return { matched, fired };
}

export async function runCartAbandonedTasks() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          await markStaleCartsAbandoned(company._id);
          const out = await fireAbandonedAutomationsForCompany(company);
          if (out.matched > 0) {
            logger.info(
              `[cron][${company.slug}] abandoned carts · ${out.matched} matched · ` +
                `${out.fired} fired · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] abandoned-cart failed: ${e.message}`);
    }
  }
}

// Every 15 minutes — cart abandonment needs finer granularity than the
// once-daily customer-inactive scan, but not orderEventsJob's 5-minute
// cadence either (the shortest configurable hoursInactive is 1 hour).
export function startCartAbandonedCron() {
  cron.schedule(
    '*/15 * * * *',
    () => {
      logger.info('[cron] running abandoned-cart scan across all companies');
      runCartAbandonedTasks().catch((e) =>
        logger.error(`[cron] abandoned-cart failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled abandoned-cart scan (every 15 min)');
}
