import { asyncHandler } from '../middleware/asyncHandler.js';
import { cacheable } from '../utils/cache.js';
import { fetchAllOrders } from '../services/woo.service.js';
import { fetchAllMerchantOrders } from '../services/pathao.service.js';
import { canonicalPhone } from '../services/customer.service.js';
import { Customer } from '../models/customer.model.js';
import { logger } from '../utils/logger.js';

const DELIVERED_STATUSES = new Set([
  'Delivered',
  'Partial_Delivery',
  'Partial Delivery',
]);

const HOURS_24 = 24 * 60 * 60 * 1000;

function isoDay(d) {
  return new Date(d).toISOString().slice(0, 10);
}

async function buildNotifications(companyId) {
  const now = new Date();
  const since = new Date(now.getTime() - HOURS_24);
  const fromDate = isoDay(since);
  const toDate = isoDay(now);

  // Pull both upstreams in parallel; degrade gracefully if either is down.
  const [ordersResult, consignmentsResult] = await Promise.allSettled([
    fetchAllOrders({ startDate: since.toISOString() }),
    fetchAllMerchantOrders({ fromDate, toDate }),
  ]);

  let newOrders = [];
  if (ordersResult.status === 'fulfilled') {
    const orders = ordersResult.value || [];
    newOrders = orders
      .filter((o) => {
        const t = new Date(o.date_created || o.date_created_gmt || 0).getTime();
        return t >= since.getTime();
      })
      .map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
        total: parseFloat(o.total) || 0,
        customer:
          `${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`.trim() ||
          'Unknown',
        city: o.billing?.city || null,
        phone: canonicalPhone(o.billing?.phone),
        date: o.date_created || o.date_created_gmt,
        type: 'order',
      }))
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 25);

    // Enrich with customer info (segment / stars / tags / total orders /
    // blocked / cancel rate). Bulk-lookup by phone — single Mongo query.
    if (companyId && newOrders.length > 0) {
      const phones = Array.from(
        new Set(newOrders.map((o) => o.phone).filter(Boolean)),
      );
      if (phones.length > 0) {
        try {
          const customers = await Customer.find({
            companyId,
            phone: { $in: phones },
          })
            .select(
              'id phone segment starRating tags isBlocked stats firstName lastName',
            )
            .lean();
          const byPhone = {};
          for (const c of customers) byPhone[c.phone] = c;
          for (const o of newOrders) {
            const c = byPhone[o.phone];
            if (!c) continue;
            o.customerId = String(c._id);
            o.customerSegment = c.segment;
            o.customerStars = c.starRating;
            o.customerTags = c.tags || [];
            o.customerIsBlocked = c.isBlocked === true;
            o.customerTotalOrders = c.stats?.totalOrders || 0;
            o.customerCancelRate = c.stats?.cancelRate || 0;
          }
        } catch (err) {
          logger.warn(
            `[notifications] customer enrichment failed: ${err.message}`,
          );
        }
      }
    }
  } else {
    logger.warn(`[notifications] orders fetch failed: ${ordersResult.reason?.message}`);
  }

  let deliveries = [];
  if (consignmentsResult.status === 'fulfilled') {
    const all = consignmentsResult.value?.data || [];
    deliveries = all
      .filter((c) => {
        const status = c.order_status || c.status;
        if (!DELIVERED_STATUSES.has(status)) return false;
        const t = new Date(
          c.updated_at || c.delivered_at || c.order_status_updated_at || 0,
        ).getTime();
        return t > 0 && t >= since.getTime();
      })
      .map((c) => ({
        id: c.consignment_id || c.id,
        merchantOrderId: c.merchant_order_id || null,
        status: c.order_status || c.status,
        recipient:
          c.recipient_name ||
          c.customer_name ||
          c.recipient ||
          'Unknown recipient',
        amount: parseFloat(c.amount_to_collect ?? c.collected_amount ?? 0) || 0,
        date:
          c.updated_at ||
          c.delivered_at ||
          c.order_status_updated_at ||
          new Date().toISOString(),
        type: 'delivery',
      }))
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 25);
  } else {
    logger.warn(
      `[notifications] consignments fetch failed: ${consignmentsResult.reason?.message}`,
    );
  }

  const items = [...newOrders, ...deliveries].sort(
    (a, b) => new Date(b.date) - new Date(a.date),
  );

  return {
    generatedAt: now.toISOString(),
    sinceAt: since.toISOString(),
    counts: {
      orders: newOrders.length,
      deliveries: deliveries.length,
      total: items.length,
    },
    items,
  };
}

export const getNotifications = asyncHandler(async (req, res) => {
  // Short cache so a tab open in many places doesn't hammer the upstreams.
  const data = await cacheable('notifications:24h', 30, () =>
    buildNotifications(req.company._id),
  );
  res.json(data);
});
