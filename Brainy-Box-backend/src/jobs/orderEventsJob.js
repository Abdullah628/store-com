import cron from 'node-cron';
import { Company } from '../models/company.model.js';
import { fetchAllOrders } from '../services/woo.service.js';
import { syncCustomerByPhone } from '../services/customer.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { fireOrderEmail } from '../services/systemEmail.service.js';
import { sendInternalOrderAlert } from '../services/internalOrderAlert.service.js';
import { sendCustomerOrderConfirmation } from '../services/customerOrderConfirmation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

// Polls WooCommerce every 5 minutes to detect newly placed storefront orders
// and fire the `order_placed` automation event + the kind=`order_placed`
// system email for each one.
//
// Why this exists: BrainyBox's createOrder controller fires `order_placed`
// only for orders placed through the portal's "New order" button. Real
// customers placing orders on the WC storefront bypass that controller, so
// without this polling job no `order_placed` automation would ever fire for
// them. Idempotency keys (`order_placed:<orderId>` for automations, EmailLog
// dedup for system emails) make repeated calls safe — already-processed
// orders are no-ops.
//
// Lookback is conservative (90 min) so a brief downtime or cron skew can't
// drop an order. The AutomationLog uniqueness index handles the duplicates.

const LOOKBACK_MIN = 90;

async function runForCompany(company) {
  const since = new Date(Date.now() - LOOKBACK_MIN * 60_000);
  let orders;
  try {
    orders = await fetchAllOrders({ startDate: since.toISOString() });
  } catch (err) {
    logger.warn(
      `[orderEvents][${company.slug}] WC fetch failed: ${err.message}`,
    );
    return { scanned: 0, fired: 0 };
  }

  let fired = 0;
  for (const order of orders) {
    // No phone = no canonical customer key = skip
    if (!order.billing?.phone) continue;

    // Ensure the Customer record exists — this is the same pre-sync that
    // createOrder does for portal orders. Idempotent.
    try {
      await syncCustomerByPhone(company._id, order.billing.phone);
    } catch (err) {
      // Non-fatal — if customer creation fails, automation lookup will skip
      logger.warn(
        `[orderEvents][${company.slug}] customer sync failed for ${order.billing.phone}: ${err.message}`,
      );
    }

    const customer = await findCustomerForOrder(company._id, order);
    if (!customer) continue;

    try {
      const out = await triggerAutomations('order_placed', {
        companyId: company._id,
        customer,
        order,
        triggeredBy: 'order_placed',
        idempotencyKey: `order_placed:${order.id}`,
      });
      if (out.fired > 0) fired += out.fired;
    } catch (err) {
      logger.warn(
        `[orderEvents] automation trigger failed for order ${order.id}: ${err.message}`,
      );
    }

    // Also fire the parallel system-email path. fireOrderEmail handles its
    // own EmailLog-based dedup, so reruns won't send duplicate emails.
    try {
      await fireOrderEmail({
        companyId: company._id,
        kind: 'order_placed',
        order,
      });
    } catch {
      /* already logged inside the service */
    }

    // Internal "new order received" alert to the operator's inbox.
    // Self-deduping via EmailLog so reruns are no-ops.
    try {
      await sendInternalOrderAlert({
        companyId: company._id,
        order,
      });
    } catch {
      /* already logged inside the service */
    }

    // Customer-facing "অর্ডার নিশ্চিত" Bengali confirmation. Steps aside
    // automatically if the operator built their own order_placed template.
    try {
      await sendCustomerOrderConfirmation({
        companyId: company._id,
        order,
      });
    } catch {
      /* already logged inside the service */
    }
  }

  return { scanned: orders.length, fired };
}

export async function runOrderEventsTask() {
  const companies = await Company.find({ isActive: true });
  for (const company of companies) {
    try {
      await runWithTenant(
        { company, companyId: String(company._id) },
        async () => {
          const t0 = Date.now();
          const out = await runForCompany(company);
          if (out.fired > 0 || out.scanned > 0) {
            logger.info(
              `[cron][${company.slug}] orderEvents · scanned ${out.scanned} · fired ${out.fired} new automations · ${Date.now() - t0}ms`,
            );
          }
        },
      );
    } catch (e) {
      logger.warn(`[cron][${company.slug}] orderEvents failed: ${e.message}`);
    }
  }
}

// Every 5 minutes UTC. Matches the existing customerSync cadence so the
// store appears responsive ("a new order showed up about a minute ago").
export function startOrderEventsCron() {
  cron.schedule(
    '*/5 * * * *',
    () => {
      runOrderEventsTask().catch((e) =>
        logger.error(`[cron] orderEvents failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled order events scan (every 5 min UTC)');
}
