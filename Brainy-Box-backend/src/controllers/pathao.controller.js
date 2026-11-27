import { asyncHandler } from '../middleware/asyncHandler.js';
import { invalidate } from '../utils/cache.js';
import {
  fetchStores,
  fetchCityList,
  fetchZoneList,
  fetchAreaList,
  calculatePrice,
  createConsignment,
  fetchConsignmentInfo,
  fetchConsignmentTimeline,
  fetchInvoiceStats,
  fetchInvoiceList,
  fetchAllInvoices,
  fetchInvoiceDetail,
  downloadInvoicePdf,
  fetchMerchantOrderList,
  fetchAllMerchantOrders,
  fetchMerchantOrderDetail,
  cancelMerchantOrder,
  updateMerchantOrder,
  calcMerchantPrice,
  downloadMerchantOrderPod,
  fetchOrderStats,
  computeOrderStatsByDate,
  fetchOrderSummary,
  shapeOrderSummary,
} from '../services/pathao.service.js';
import {
  fetchProduct,
  updateProduct,
  pingWoo,
} from '../services/woo.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { fireOrderEmail } from '../services/systemEmail.service.js';
import {
  decrementStockForShipment,
} from '../services/stockManagement.service.js';
import { updateOrderDbFirst } from '../services/writeback/orderWrite.service.js';
import {
  requireActiveCompany,
} from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';
import { wcCreds } from './shared/wcOrders.js';
import {
  getOrderForShip,
  saveOrderMeta as saveShipmentMeta,
} from './shared/orderShipLookup.js';

// Backward-compat alias — saveOrderMeta here always writes Pathao's legacy
// denormalized fields + the new normalized _courier shape together, so
// existing Pathao readers (dashboards, mirrorReadPathao joins) see zero
// behavior change while _courier becomes populated going forward.
async function saveOrderMeta(orderId, order, newMeta, consignment) {
  return saveShipmentMeta(orderId, order, newMeta, {
    legacy: {
      pathaoConsignmentId: String(consignment.consignment_id),
      pathaoStatus: consignment.order_status || 'Pending',
    },
    courier: {
      provider: 'pathao',
      consignmentId: String(consignment.consignment_id),
      status: consignment.order_status || 'Pending',
      fee: consignment.delivery_fee != null ? Number(consignment.delivery_fee) : null,
      trackingUrl: '',
    },
  });
}

export const listStores = asyncHandler(async (req, res) => {
  res.json(await fetchStores());
});

export const listCities = asyncHandler(async (req, res) => {
  res.json(await fetchCityList());
});

export const listZones = asyncHandler(async (req, res) => {
  res.json(await fetchZoneList(req.params.cityId));
});

export const listAreas = asyncHandler(async (req, res) => {
  res.json(await fetchAreaList(req.params.zoneId));
});

export const calcPrice = asyncHandler(async (req, res) => {
  const data = await calculatePrice({
    storeId: req.body.storeId || wcCreds().pathaoStoreId,
    itemType: req.body.itemType,
    deliveryType: req.body.deliveryType,
    itemWeight: req.body.itemWeight,
    recipientCity: req.body.recipientCity,
    recipientZone: req.body.recipientZone,
  });
  res.json(data);
});

/**
 * POST /api/pathao/ship/:orderId
 * 1. Fetch the Woo order
 * 2. Build a Pathao consignment payload from order details + body overrides
 * 3. Create the consignment
 * 4. Save consignment_id back to Woo order meta_data so future joins work
 */
export const shipOrder = asyncHandler(async (req, res) => {
  const orderId = req.params.orderId;
  const order = await getOrderForShip(orderId);
  if (!order?.id) return res.status(404).json({ error: 'Order not found' });

  const billing = order.billing || {};
  const shipping = order.shipping || {};
  const itemQuantity = (order.line_items || []).reduce(
    (sum, li) => sum + (li.quantity || 0),
    0,
  );
  const description = (order.line_items || [])
    .map((li) => `${li.name} × ${li.quantity}`)
    .join(', ');

  const payload = {
    store_id: req.body.storeId || wcCreds().pathaoStoreId,
    merchant_order_id: String(order.id),
    recipient_name:
      req.body.recipientName ||
      `${billing.first_name || ''} ${billing.last_name || ''}`.trim() ||
      'Customer',
    recipient_phone: req.body.recipientPhone || billing.phone || '',
    recipient_secondary_phone:
      req.body.recipientSecondaryPhone || undefined,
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
    recipient_city: req.body.recipientCity,
    recipient_zone: req.body.recipientZone,
    recipient_area: req.body.recipientArea,
    delivery_type: req.body.deliveryType || 48,
    item_type: req.body.itemType || 2,
    item_quantity: req.body.itemQuantity || itemQuantity || 1,
    item_weight: req.body.itemWeight || 0.5,
    item_description: req.body.itemDescription || description.slice(0, 250),
    amount_to_collect:
      req.body.amountToCollect ?? Math.round(parseFloat(order.total) || 0),
    special_instruction: req.body.specialInstruction || '',
  };
  // Pathao rejects undefined fields when JSON-serialised — strip them.
  if (!payload.recipient_secondary_phone) {
    delete payload.recipient_secondary_phone;
  }

  const consignment = await createConsignment(payload);
  if (!consignment?.consignment_id) {
    logger.error('[pathao] shipment creation returned no consignment_id', consignment);
    return res.status(502).json({ error: 'Pathao did not return a consignment_id', raw: consignment });
  }

  // Save consignment_id on the Woo order under EVERY common meta key used
  // by various Pathao plugins so the WP admin's "Pathao Courier" column
  // populates regardless of which plugin variant the merchant has
  // installed. Also writes the configured key from the company settings
  // (in case it's a custom one).
  const company = requireActiveCompany();
  const configuredKey =
    company.pathaoConsignmentMetaKey || '_pathao_consignment_id';

  // Common across the popular Pathao plugins (BD Couriers, Pathao Courier
  // for WC, Pathao Bangladesh, etc.). Writing all of them is cheap and
  // means we don't have to detect which plugin is in play.
  const ALL_CONSIGNMENT_KEYS = new Set([
    configuredKey,
    '_pathao_consignment_id',
    'pathao_consignment_id',
    '_wc_pathao_consignment_id',
    'pathao_consignment_no',
    '_pathao_courier_id',
    'pathao_courier_id',
    'pathao_courier_no',
    '_pathao_consignment',
  ]);
  const ALL_STATUS_KEYS = new Set([
    '_pathao_status',
    'pathao_status',
    '_pathao_courier_status',
    'pathao_courier_status',
  ]);
  const ALL_FEE_KEYS = new Set([
    '_pathao_delivery_fee',
    'pathao_delivery_fee',
    '_pathao_courier_delivery_fee',
  ]);

  // Drop any existing copies of these keys before re-writing them.
  const overwriteKeys = new Set([
    ...ALL_CONSIGNMENT_KEYS,
    ...ALL_STATUS_KEYS,
    ...ALL_FEE_KEYS,
  ]);
  const existingMeta = (order.meta_data || []).filter(
    (m) => !overwriteKeys.has(m.key),
  );
  const newMeta = [
    ...existingMeta,
    ...[...ALL_CONSIGNMENT_KEYS].map((k) => ({
      key: k,
      value: consignment.consignment_id,
    })),
    ...[...ALL_STATUS_KEYS].map((k) => ({
      key: k,
      value: consignment.order_status || 'Pending',
    })),
    ...[...ALL_FEE_KEYS].map((k) => ({
      key: k,
      value: String(consignment.delivery_fee || 0),
    })),
  ];
  const updated = await saveOrderMeta(orderId, order, newMeta, consignment);

  await Promise.all([invalidate('orders:'), invalidate('dashboard:'), invalidate('deliveries:')]);

  // Decrement stock on Pathao ship. Idempotent via the
  // `_brainybox_stock_decremented` meta marker, so retrying the ship
  // call (e.g. operator double-clicked) won't subtract twice. Handles
  // both regular products and package products in the line items.
  //
  // Note: this assumes WC's auto-reduction is disabled (see top of
  // stockManagement.service.js for the one-line WP filter). If WC is
  // still auto-reducing, stock will drop by 2× per unit.
  try {
    await decrementStockForShipment({
      companyId: req.company._id,
      order: updated,
    });
  } catch (err) {
    logger.warn(
      `[stock] decrement on ship failed for ${updated.id}: ${err.message}`,
    );
  }

  // Orders start `pending` (or may have been parked `on-hold`) and move
  // to `processing` when a courier ships them — shipping via Pathao
  // didn't use to touch the WC status at all. Routed through
  // updateOrderDbFirst (not a direct meta write) so the same centralized
  // stock-transition hook runs; it's a safe no-op here since the marker
  // above already reflects the decrement that just happened. Orders
  // already at processing/completed, or in a terminal state
  // (cancelled/refunded/failed), are left alone — shipping one of those
  // shouldn't silently resurrect it.
  if (['pending', 'on-hold'].includes(updated.status)) {
    try {
      await updateOrderDbFirst(
        orderId,
        { status: 'processing' },
        { source: 'pathao-ship' },
      );
      updated.status = 'processing';
    } catch (err) {
      logger.warn(
        `[pathao] status advance to processing failed for ${updated.id}: ${err.message}`,
      );
    }
  }

  // Fire `order_shipped` automations — sends the "Your order has shipped"
  // email / WhatsApp / SMS to the customer. Fire-and-forget so the
  // response isn't blocked on template rendering + SMTP. Capture
  // companyId before setImmediate since AsyncLocalStorage doesn't carry
  // across the boundary.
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
        // Idempotent on the order id so a retry from the frontend can't
        // duplicate the shipment email even if the request fires twice.
        idempotencyKey: `order_shipped:${updated.id}`,
      });
    } catch (err) {
      logger.warn(
        `[automation] order_shipped trigger failed for ${updated.id}: ${err.message}`,
      );
    }
  });
  // Parallel system-email path. Fires whenever a consignment is created
  // if the company has built an `order_shipped` template with autoTrigger
  // on. Independent of the automation engine — both paths can fire.
  setImmediate(() => {
    fireOrderEmail({
      companyId,
      kind: 'order_shipped',
      order: updated,
    }).catch(() => {});
  });

  res.json({
    consignment,
    woo: {
      id: updated.id,
      meta_saved: configuredKey,
      meta_keys_written: overwriteKeys.size,
    },
  });
});

/**
 * GET /api/pathao/track/:consignmentId — refresh status from Pathao
 */
export const trackConsignment = asyncHandler(async (req, res) => {
  const data = await fetchConsignmentInfo(req.params.consignmentId);
  res.json(data);
});

// Granular activity log for a consignment — every event Pathao
// recorded for the parcel (pickup requested, assigned to courier,
// hub-to-hub movements, etc.) with timestamps. Powers the detailed
// Timeline view on the deliveries page. Empty events array is OK —
// it just means none of our candidate endpoints returned data for
// this consignment.
export const trackConsignmentTimeline = asyncHandler(async (req, res) => {
  const data = await fetchConsignmentTimeline(req.params.consignmentId);
  res.json(data);
});

export const invoiceStats = asyncHandler(async (req, res) => {
  const data = await fetchInvoiceStats({
    type: req.query.type || 'all',
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  res.json(data);
});

export const invoiceList = asyncHandler(async (req, res) => {
  const data = await fetchInvoiceList({
    page: parseInt(req.query.page || '1', 10),
    limit: Math.min(parseInt(req.query.limit || '20', 10), 100),
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
    type: req.query.type || 'all',
  });
  res.json(data);
});

export const invoiceAll = asyncHandler(async (req, res) => {
  const data = await fetchAllInvoices({
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
    type: req.query.type || 'all',
  });
  res.json(data);
});

export const invoiceDetail = asyncHandler(async (req, res) => {
  const data = await fetchInvoiceDetail(req.params.id);
  res.json(data);
});

export const merchantOrderStats = asyncHandler(async (req, res) => {
  const data = await fetchOrderStats({ type: req.query.type || 'active' });
  res.json(data);
});

export const merchantOrderStatsByDate = asyncHandler(async (req, res) => {
  const data = await computeOrderStatsByDate({
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  res.json(data);
});

// Pathao's own roll-up summary (Delivered / Processing / Returned /
// Paid Return / Total) — the same numbers shown on the Pathao merchant
// dashboard. Returned in the flat OrderStatsCards shape so the
// dashboard can drop it in without a layout rewrite.
export const merchantOrderSummary = asyncHandler(async (req, res) => {
  const raw = await fetchOrderSummary({
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  res.json(shapeOrderSummary(raw) || {});
});

export const merchantOrderList = asyncHandler(async (req, res) => {
  const data = await fetchMerchantOrderList({
    page: parseInt(req.query.page || '1', 10),
    limit: Math.min(parseInt(req.query.limit || '50', 10), 100),
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  res.json(data);
});

export const merchantOrderAll = asyncHandler(async (req, res) => {
  const data = await fetchAllMerchantOrders({
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  res.json(data);
});

export const merchantOrderDetail = asyncHandler(async (req, res) => {
  const data = await fetchMerchantOrderDetail(req.params.id);
  res.json(data);
});

export const cancelConsignment = asyncHandler(async (req, res) => {
  const out = await cancelMerchantOrder(req.params.id);
  // Bust the cached Pathao orders list so the cancelled consignment shows
  // its new status everywhere on next read.
  await invalidate('pathao:').catch(() => {});
  res.json({ ok: true, ...out });
});

const EDITABLE_FIELDS = [
  'store_id',
  'merchant_order_id',
  'recipient_name',
  'recipient_phone',
  'recipient_secondary_phone',
  'recipient_address',
  'recipient_city',
  'recipient_zone',
  'recipient_area',
  'delivery_type',
  'item_type',
  'item_quantity',
  'item_weight',
  'item_description',
  'special_instruction',
  'amount_to_collect',
];

export const editConsignment = asyncHandler(async (req, res) => {
  const payload = {};
  for (const f of EDITABLE_FIELDS) {
    if (req.body[f] !== undefined) payload[f] = req.body[f];
  }
  // Coerce numerics so Pathao doesn't reject string "1" vs 1.
  for (const f of [
    'store_id',
    'recipient_city',
    'recipient_zone',
    'recipient_area',
    'delivery_type',
    'item_type',
    'item_quantity',
    'amount_to_collect',
  ]) {
    if (payload[f] != null && payload[f] !== '') payload[f] = Number(payload[f]);
  }
  const out = await updateMerchantOrder(req.params.id, payload);
  // Pathao's edit changes the cached list state (price, address) — bust.
  await invalidate('pathao:').catch(() => {});
  res.json({ ok: true, data: out });
});

export const merchantPrice = asyncHandler(async (req, res) => {
  const out = await calcMerchantPrice(req.body || {});
  res.json(out);
});

export const merchantOrderPod = asyncHandler(async (req, res) => {
  const { buffer, contentType } = await downloadMerchantOrderPod(req.params.id);
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="POD-${req.params.id}.pdf"`,
  );
  res.send(buffer);
});

export const invoicePdf = asyncHandler(async (req, res) => {
  const { buffer, contentType } = await downloadInvoicePdf(req.params.id);
  res.setHeader('Content-Type', contentType);
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${req.params.id}.pdf"`,
  );
  res.send(buffer);
});

/**
 * GET /api/pathao/diagnostic — aggregated health and config snapshot
 */
export const diagnostic = asyncHandler(async (req, res) => {
  const [stores, wooOk] = await Promise.all([
    fetchStores().catch((e) => ({ error: e.message })),
    pingWoo(),
  ]);
  const company = requireActiveCompany();
  const c = company.decryptCreds();
  res.json({
    pathao: {
      baseUrl: c.pathaoBaseUrl,
      defaultStoreId: c.pathaoStoreId,
      stores,
    },
    woo: { url: c.wooUrl, reachable: wooOk },
    metaKeys: {
      productCost: c.costMetaKey,
      pathaoConsignment: c.pathaoConsignmentMetaKey,
    },
    company: { id: String(company._id), name: company.name, slug: company.slug },
  });
});
