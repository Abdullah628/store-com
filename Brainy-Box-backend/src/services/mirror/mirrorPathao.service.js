import {
  fetchAllMerchantOrders,
  fetchStores,
  fetchCityList,
} from '../pathao.service.js';
import { MirrorConsignment } from '../../models/mirrorConsignment.model.js';
import { MirrorRefData } from '../../models/mirrorRefData.model.js';
import { getActiveCompanyId } from '../../utils/tenantContext.js';

// Write side of the Pathao mirror. MUST run inside
// runWithTenant({ ..., mirrorBypass: true }). Stores every Pathao
// merchant order (consignment) + the store / city reference data in
// our DB. Field extraction is defensive (Pathao's payload keys vary
// across endpoints) and always keeps the raw payload for anything we
// didn't explicitly map.

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export async function syncConsignments({ fromDate } = {}) {
  const companyId = getActiveCompanyId();
  const { data } = await fetchAllMerchantOrders({ fromDate });
  let inserted = 0;
  let updated = 0;

  for (const o of data || []) {
    const consignmentId = String(
      o.consignment_id || o.consignmentId || o.id || '',
    ).trim();
    if (!consignmentId) continue;

    const res = await MirrorConsignment.updateOne(
      { companyId, consignmentId },
      {
        $set: {
          companyId,
          consignmentId,
          merchantOrderId: String(o.merchant_order_id || o.merchantOrderId || ''),
          orderStatus: o.order_status || o.order_status_slug || o.status || '',
          paymentStatus: o.payment_status || '',
          orderAmount: num(o.order_amount ?? o.amount),
          deliveryFee: num(o.delivery_fee),
          codFee: num(o.cod_fee),
          totalFee: num(o.total_fee),
          discount: num(o.discount),
          collectedAmount: num(o.collected_amount),
          collectableAmount: num(o.amount_to_collect ?? o.collectable_amount),
          recipient: {
            name: o.recipient_name || '',
            phone: o.recipient_phone || '',
            city: o.recipient_city || o.city || '',
            zone: o.recipient_zone || o.zone || '',
            area: o.recipient_area || o.area || '',
            address: o.recipient_address || o.address || '',
          },
          itemType: o.item_type || '',
          quantity: num(o.item_quantity ?? o.quantity),
          weight: num(o.item_weight ?? o.weight),
          itemDescription: o.item_description || '',
          storeId: String(o.store_id || ''),
          deliveryType: String(o.delivery_type || ''),
          orderType: String(o.order_type || ''),
          orderCreatedAt: o.created_at ? new Date(o.created_at) : null,
          statusUpdatedAt: o.updated_at ? new Date(o.updated_at) : null,
          raw: o,
          lastSyncedAt: new Date(),
        },
      },
      { upsert: true },
    );
    if (res.upsertedCount) inserted++;
    else updated++;
  }
  return { inserted, updated, deleted: 0, images: 0 };
}

export async function syncRefData() {
  const companyId = getActiveCompanyId();
  let inserted = 0;
  let updated = 0;

  // Stores
  let stores = [];
  try {
    stores = await fetchStores();
  } catch {
    stores = [];
  }
  for (const s of stores || []) {
    const sourceId = String(s.store_id || s.id || '');
    if (!sourceId) continue;
    const res = await upsertRef(companyId, 'store', sourceId, s.store_name || s.name, '', s);
    res ? updated++ : inserted++;
  }

  // Cities (zones + areas are nested per-city / per-zone and would
  // require a deep crawl; we capture the top level now and resolve
  // zones/areas on demand. Historical orders keep their captured
  // zone/area names on the consignment recipient.)
  let cities = [];
  try {
    cities = await fetchCityList();
  } catch {
    cities = [];
  }
  for (const c of cities || []) {
    const sourceId = String(c.city_id || c.id || '');
    if (!sourceId) continue;
    const res = await upsertRef(companyId, 'city', sourceId, c.city_name || c.name, '', c);
    res ? updated++ : inserted++;
  }

  return { inserted, updated, deleted: 0, images: 0 };
}

async function upsertRef(companyId, kind, sourceId, name, parentId, payload) {
  const res = await MirrorRefData.updateOne(
    { companyId, kind, sourceId },
    {
      $set: {
        companyId,
        kind,
        sourceId,
        name: name || '',
        parentId: parentId || '',
        payload,
        lastSeenAt: new Date(),
      },
    },
    { upsert: true },
  );
  return !res.upsertedCount; // true = updated, false = inserted
}
