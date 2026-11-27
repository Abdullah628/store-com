import { asyncHandler } from '../middleware/asyncHandler.js';
import { invalidate } from '../utils/cache.js';
import {
  createOrder,
  fetchStatusByConsignmentId,
  getBalance,
} from '../services/steadfast.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { fireOrderEmail } from '../services/systemEmail.service.js';
import { decrementStockForShipment } from '../services/stockManagement.service.js';
import { updateOrderDbFirst } from '../services/writeback/orderWrite.service.js';
import { requireActiveCompany } from '../utils/tenantContext.js';
import {
  getOrderForShip,
  saveOrderMeta,
} from './shared/orderShipLookup.js';
import { logger } from '../utils/logger.js';

/**
 * POST /api/steadfast/ship/:orderId
 * Steadfast's `invoice` field is the equivalent of Pathao's
 * `merchant_order_id` — same identity scheme, same id (order.id, i.e. the
 * localWcId hash for standalone orders / the real Woo id otherwise). This
 * MUST use the identical id so statusSync can match Steadfast's `invoice`
 * back to a MirrorOrder the same way Pathao's sync matches
 * `merchant_order_id` today.
 */
export const shipOrder = asyncHandler(async (req, res) => {
  const orderId = req.params.orderId;
  const order = await getOrderForShip(orderId);
  if (!order?.id) return res.status(404).json({ error: 'Order not found' });

  const billing = order.billing || {};
  const shipping = order.shipping || {};
  const description = (order.line_items || [])
    .map((li) => `${li.name} x ${li.quantity}`)
    .join(', ');

  const payload = {
    invoice: String(order.id),
    recipient_name:
      req.body.recipientName ||
      `${billing.first_name || ''} ${billing.last_name || ''}`.trim() ||
      'Customer',
    recipient_phone: req.body.recipientPhone || billing.phone || '',
    recipient_address:
      req.body.recipientAddress ||
      [
        shipping.address_1 || billing.address_1,
        shipping.address_2 || billing.address_2,
        shipping.city || billing.city,
        shipping.state || billing.state,
        shipping.postcode || billing.postcode,
      ]
        .filter(Boolean)
        .join(', '),
    cod_amount:
      req.body.codAmount ?? Math.round(parseFloat(order.total) || 0),
    note: req.body.note || req.body.specialInstruction || '',
    item_description: req.body.itemDescription || description.slice(0, 250),
  };

  const consignment = await createOrder(payload);
  if (!consignment?.consignment_id) {
    logger.error('[steadfast] shipment creation returned no consignment_id', consignment);
    return res.status(502).json({ error: 'Steadfast did not return a consignment_id', raw: consignment });
  }

  // Write the normalized order._courier shape only — no legacy Pathao
  // meta-key writes here, those exist for external WP-Pathao-plugin
  // compat and have no Steadfast equivalent.
  const courierData = {
    provider: 'steadfast',
    consignmentId: String(consignment.consignment_id),
    status: consignment.status || 'pending',
    // Steadfast's create_order response has no delivery-fee field.
    fee: null,
    trackingUrl: consignment.tracking_code
      ? `https://steadfast.com.bd/t/${consignment.tracking_code}`
      : '',
  };
  const updated = await saveOrderMeta(orderId, order, order.meta_data || [], {
    courier: courierData,
  });

  await Promise.all([invalidate('orders:'), invalidate('dashboard:'), invalidate('deliveries:')]);

  try {
    await decrementStockForShipment({ companyId: req.company._id, order: updated });
  } catch (err) {
    logger.warn(`[stock] decrement on Steadfast ship failed for ${updated.id}: ${err.message}`);
  }

  // Orders start `pending` (or may have been parked `on-hold`) and move
  // to `processing` when a courier ships them — routed through
  // updateOrderDbFirst (not the meta-only saveOrderMeta above) so the
  // centralized stock-transition hook runs; a safe no-op here since the
  // decrement marker above already reflects the stock move that just
  // happened. Orders already at processing/completed, or in a terminal
  // state (cancelled/refunded/failed), are left alone — shipping one of
  // those shouldn't silently resurrect it.
  if (['pending', 'on-hold'].includes(updated.status)) {
    try {
      await updateOrderDbFirst(
        orderId,
        { status: 'processing' },
        { source: 'steadfast-ship' },
      );
      updated.status = 'processing';
    } catch (err) {
      logger.warn(
        `[steadfast] status advance to processing failed for ${updated.id}: ${err.message}`,
      );
    }
  }

  const companyId = req.company._id;
  setImmediate(async () => {
    try {
      const customer = await findCustomerForOrder(companyId, updated);
      if (!customer) {
        logger.info(
          `[automation] order_shipped: no customer match for order ${updated.id} — skipping`,
        );
        return;
      }
      await triggerAutomations('order_shipped', {
        companyId,
        customer,
        order: updated,
        triggeredBy: 'order_shipped',
        idempotencyKey: `order_shipped:${updated.id}`,
      });
    } catch (err) {
      logger.warn(`[automation] order_shipped trigger failed for ${updated.id}: ${err.message}`);
    }
  });
  setImmediate(() => {
    fireOrderEmail({ companyId, kind: 'order_shipped', order: updated }).catch(() => {});
  });

  res.json({
    consignment,
    courier: courierData,
    woo: { id: updated.id },
  });
});

/**
 * GET /api/steadfast/track/:consignmentId — refresh status from Steadfast
 */
export const trackConsignment = asyncHandler(async (req, res) => {
  const data = await fetchStatusByConsignmentId(req.params.consignmentId);
  res.json(data);
});

export const balance = asyncHandler(async (req, res) => {
  res.json(await getBalance());
});

export const diagnostic = asyncHandler(async (req, res) => {
  const company = requireActiveCompany();
  const c = company.decryptCreds();
  let balanceResult = null;
  try {
    balanceResult = await getBalance();
  } catch (e) {
    balanceResult = { error: e.message };
  }
  res.json({
    steadfast: {
      baseUrl: c.steadfastBaseUrl,
      balance: balanceResult,
    },
    company: { id: String(company._id), name: company.name, slug: company.slug },
  });
});
