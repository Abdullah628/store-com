import { MirrorConsignment } from '../../models/mirrorConsignment.model.js';
import { getActiveCompanyId } from '../../utils/tenantContext.js';

// Read side of the Pathao mirror. Reshapes stored consignments back
// into the Pathao merchant-order shape the deliveries/orders code
// consumes. Every query is companyId-scoped.

function reshape(c) {
  // Prefer the raw payload we stored verbatim (exact upstream keys),
  // overlaying our normalized fields for anything missing.
  const raw = c.raw || {};
  return {
    ...raw,
    consignment_id: c.consignmentId,
    merchant_order_id: c.merchantOrderId,
    order_status: c.orderStatus,
    payment_status: c.paymentStatus,
    amount_to_collect: c.collectableAmount,
    collected_amount: c.collectedAmount,
    delivery_fee: c.deliveryFee,
    recipient_name: c.recipient?.name,
    recipient_phone: c.recipient?.phone,
    recipient_city: c.recipient?.city,
    recipient_zone: c.recipient?.zone,
    recipient_area: c.recipient?.area,
    recipient_address: c.recipient?.address,
    item_type: c.itemType,
    item_quantity: c.quantity,
    item_weight: c.weight,
    store_id: c.storeId,
    created_at: c.orderCreatedAt,
    updated_at: c.statusUpdatedAt,
  };
}

export async function listMerchantOrdersFromMirror({ fromDate, toDate } = {}) {
  const q = { companyId: getActiveCompanyId() };
  if (fromDate) q.orderCreatedAt = { ...(q.orderCreatedAt || {}), $gte: new Date(fromDate) };
  if (toDate) q.orderCreatedAt = { ...(q.orderCreatedAt || {}), $lte: new Date(toDate) };
  const rows = await MirrorConsignment.find(q)
    .sort({ orderCreatedAt: -1 })
    .lean();
  const data = rows.map(reshape);
  return { data, total: data.length };
}

export async function getConsignmentFromMirror(consignmentId) {
  const c = await MirrorConsignment.findOne({
    companyId: getActiveCompanyId(),
    consignmentId: String(consignmentId),
  }).lean();
  return c ? reshape(c) : null;
}
