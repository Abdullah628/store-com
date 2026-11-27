// Order identity resolution shared by every courier's ship controller
// (Pathao, Steadfast, ...). Extracted from pathao.controller.js so the
// load-bearing localWcId id scheme isn't duplicated per courier — using
// the wrong id here breaks status-sync matching (see the comment in
// getOrderForShip below).
import {
  requireActiveCompanyId,
  wooDisconnected,
} from '../../utils/tenantContext.js';
import { MirrorOrder } from '../../models/mirrorOrder.model.js';
import { localWcId } from '../../services/writeback/orderWrite.service.js';
import { wcGet, wcPut } from './wcOrders.js';

// Find a mirror order by its WC-shaped id. A positive number is a real Woo
// id. A negative number is the localWcId hash we expose for local (not-yet-
// in-Woo) orders — resolve it to the SPECIFIC doc by matching the hash,
// since all local orders share wooId: null. Also matches on order number /
// localId (e.g. "L14007") for good measure.
export async function findMirrorOrder(companyId, orderId) {
  const t = String(orderId || '').trim();
  const asNum = Number(t);

  // Negative id → local order: match the specific doc by its localWcId hash.
  if (Number.isFinite(asNum) && asNum < 0) {
    const locals = await MirrorOrder.find({
      companyId,
      wooId: null,
      isDeleted: { $ne: true },
    });
    return locals.find((d) => localWcId(d._id) === asNum) || null;
  }

  // Positive id or a number/localId string.
  const or = [{ number: t }, { localId: t }];
  if (Number.isFinite(asNum) && asNum > 0) or.unshift({ wooId: asNum });
  return MirrorOrder.findOne({ companyId, isDeleted: { $ne: true }, $or: or });
}

// Fetch the order to ship — from the DB mirror when Woo is disconnected,
// otherwise live from Woo. Returns a WC-shaped order object.
export async function getOrderForShip(orderId) {
  if (wooDisconnected()) {
    const doc = await findMirrorOrder(requireActiveCompanyId(), orderId);
    if (!doc) return null;
    return {
      // MUST match the id scheme fetchAllOrders()/listOrdersFromMirror
      // uses everywhere else (localWcId hash for local orders) — this id
      // gets stamped into the courier as merchant_order_id/invoice, and
      // statusSync later looks orders up by matching THIS id back. Using
      // doc.number ("L14019") here instead of the numeric hash meant the
      // two never matched, so a courier "Delivered" status could never
      // flow back onto a standalone order.
      id: doc.wooId || localWcId(doc._id),
      number: doc.number,
      // Required so the ship controllers' `updated.status === 'pending'`
      // check (the pending -> processing advance on ship) can actually
      // see the order's current status in standalone mode — without this
      // it read as undefined and the advance silently never fired.
      status: doc.status,
      total: doc.total,
      billing: doc.billing || {},
      shipping: doc.shipping || {},
      line_items: doc.line_items || [],
      meta_data: doc.meta_data || [],
    };
  }
  return wcGet(`orders/${orderId}`);
}

// Persist shipment data on the order. Disconnected → write straight to the
// mirror doc; otherwise PUT to Woo. Returns the updated WC-shaped order.
//
// `legacy` (optional) carries courier-specific WC-meta-compat fields —
// Pathao passes { pathaoConsignmentId, pathaoStatus } here so its existing
// denormalized fields + external-WP-plugin meta keys keep working
// unchanged. Steadfast passes nothing (no legacy fields to populate).
// `courier` is always written to the new normalized `_courier` shape.
export async function saveOrderMeta(orderId, order, newMeta, { legacy, courier } = {}) {
  if (wooDisconnected()) {
    const doc = await findMirrorOrder(requireActiveCompanyId(), orderId);
    if (doc) {
      doc.meta_data = newMeta;
      if (legacy?.pathaoConsignmentId != null) {
        doc.pathaoConsignmentId = legacy.pathaoConsignmentId;
      }
      if (legacy?.pathaoStatus != null) {
        doc.pathaoStatus = legacy.pathaoStatus;
      }
      if (courier) {
        doc._courier = courier;
      }
      await doc.save();
      return { ...order, meta_data: newMeta };
    }
    return { ...order, meta_data: newMeta };
  }
  return wcPut(`orders/${orderId}`, { meta_data: newMeta });
}
