import axios from 'axios';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { cacheable, invalidate } from '../utils/cache.js';
import {
  fetchAllOrders,
  fetchAllProducts,
  enrichOrderPathaoMeta,
} from '../services/woo.service.js';
import { importPathaoCsv } from '../services/pathaoCsvImport.service.js';
import { syncStatusesForRange } from '../services/statusSync.service.js';
import { attachOrderProfit } from '../services/orderProfit.service.js';
import {
  requireActiveCompany,
  wooDisconnected,
} from '../utils/tenantContext.js';
import { OrderStatus } from '../models/orderStatus.model.js';
import { PortalOrderStatus } from '../models/portalOrderStatus.model.js';
import {
  ensureCustomersExist,
  syncCustomerByPhone,
} from '../services/customer.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { fireOrderEmail } from '../services/systemEmail.service.js';
import {
  ARCHIVE_META_KEY,
  isArchivedOrder,
} from '../utils/orderArchive.js';
import { sendInternalOrderAlert } from '../services/internalOrderAlert.service.js';
import { sendCustomerOrderConfirmation } from '../services/customerOrderConfirmation.service.js';
import {
  createOrderDbFirst,
  updateOrderDbFirst,
  localWcId,
} from '../services/writeback/orderWrite.service.js';
import { MirrorOrder } from '../models/mirrorOrder.model.js';
import { findCouponByCode, redeemCoupon } from '../services/coupon.service.js';
import { logger } from '../utils/logger.js';

// Maps a WC status to an automation event. Only specific terminal/
// fulfilment statuses trigger their own events; everything else still
// goes through `order_status_changed` generically.
function statusToEvent(status) {
  if (status === 'completed') return 'order_completed';
  if (status === 'cancelled' || status === 'failed') return 'order_cancelled';
  return null;
}

// Maps a WC status to the system-email template kind. Runs in parallel
// with the automation engine — both can fire on the same status flip
// and each is independently configured (system emails via the
// kind-keyed template's `autoTrigger` toggle, automations via explicit
// rule actions). Returns null for statuses we have no template kind for.
function statusToSystemKind(status) {
  switch (status) {
    case 'processing': return 'order_processing';
    case 'completed':  return 'order_completed';
    case 'cancelled':
    case 'failed':     return 'order_cancelled';
    case 'refunded':   return 'order_refunded';
    default:           return null;
  }
}

// Fire-and-forget system email helper. Wraps the await in setImmediate so
// the calling response isn't held up by SMTP, and swallows errors (the
// service layer already logs them).
function fireSystemOrderEmail(companyId, kind, order) {
  if (!kind || !order) return;
  setImmediate(() => {
    fireOrderEmail({ companyId, kind, order }).catch(() => {});
  });
}

const wcAuth = () => {
  const c = requireActiveCompany().decryptCreds();
  return { username: c.wooConsumerKey, password: c.wooConsumerSecret };
};
const wcUrl = (path) => {
  const c = requireActiveCompany().decryptCreds();
  return `${c.wooUrl.replace(/\/$/, '')}/wp-json/${c.wooVersion || 'wc/v3'}/${path}`;
};

// Build a productId → first-image-url map. Cached separately so refresh
// doesn't force a Woo refetch for every order list call. Exported so
// other controllers (Purchase Orders) can overlay the SAME live image
// onto their own stored/snapshotted product references.
export async function buildProductImageMap() {
  const products = await fetchAllProducts();
  const map = {};
  for (const p of products) {
    map[p.id] = p.images?.[0]?.src || null;
  }
  return map;
}

function attachLineItemImages(orders, imageMap) {
  for (const o of orders) {
    if (!o.line_items) continue;
    for (const item of o.line_items) {
      const mapped = imageMap[item.product_id];
      // Always prefer the product's CURRENT image from the map — it reflects
      // the live product (locally-hosted /api/uploads/… copy when
      // imageSource=server). The image snapshotted onto the order at creation
      // time can be stale or point at a file that was never downloaded /
      // a dead WordPress URL → broken thumbnails. Only fall back to the
      // stored src when the map has no entry for this product.
      if (mapped) {
        item.image = { id: 0, src: mapped };
      }
    }
  }
}

async function attachPortalStatuses(orders, companyId) {
  if (!orders.length) return;
  const ids = orders.map((o) => o.id);
  const [statuses, assignments] = await Promise.all([
    OrderStatus.find({ companyId }).lean(),
    PortalOrderStatus.find({ companyId, orderId: { $in: ids } }).lean(),
  ]);
  const statusById = new Map(statuses.map((s) => [String(s._id), s]));
  const defaultStatus = statuses.find((s) => s.isDefault) || null;
  const assignByOrderId = new Map(
    assignments.map((a) => [a.orderId, a]),
  );
  for (const o of orders) {
    const a = assignByOrderId.get(o.id);
    const s =
      (a && statusById.get(String(a.statusId))) || defaultStatus || null;
    o.portalStatus = s
      ? {
          id: String(s._id),
          name: s.name,
          color: s.color,
          assigned: !!a, // false = falling back to the company default
        }
      : null;
  }
}

// ARCHIVE_META_KEY + isArchivedOrder live in utils/orderArchive.js so
// analytics + customer-stat rebuilds can share the same check.

export const listOrders = asyncHandler(async (req, res) => {
  const { startDate, endDate, status } = req.query;
  // `archive` query — 'active' (default) hides archived orders, 'archived'
  // shows only archived, 'all' returns everything.
  const archive = (req.query.archive || 'active').toLowerCase();
  if (req.query.refresh === '1') {
    await invalidate('orders:');
    await invalidate('products:');
  }
  const key = `orders:${startDate || 'all'}:${endDate || 'all'}:${status || 'any'}`;
  // Orders are cached without enrichment; portalStatus is per-tenant
  // dynamic state and image map can shift, so we enrich on every read but
  // reuse the cached raw orders.
  const all = await cacheable(key, undefined, () =>
    fetchAllOrders({ startDate, endDate, status }),
  );

  // Apply the archive filter AFTER the cache read so flipping the toggle
  // doesn't force a full Woo refetch. Archived state is stamped on the
  // order's meta_data which is already in the cached payload.
  const data =
    archive === 'all'
      ? all
      : all.filter((o) =>
          archive === 'archived' ? isArchivedOrder(o) : !isArchivedOrder(o),
        );

  // Cache the image map briefly (60s) so an orders-page reload doesn't
  // force a Woo full-product refetch.
  const imageMap = await cacheable('orders:image-map', 60, buildProductImageMap);
  attachLineItemImages(data, imageMap);
  await attachPortalStatuses(data, req.company._id);
  // Stamp a normalised `_pathao` block on every order so the frontend
  // (and analytics) get the consignment ID / status / fee regardless
  // of which WordPress Pathao plugin wrote them. Covers orders sent
  // directly from WP that bypassed our own Send-to-Pathao flow.
  for (const o of data) enrichOrderPathaoMeta(o);
  // Stamp `_profit = { revenue, cost, profit, marginPct }` per order so
  // the Orders table can show buying-price/profit/margin per row. Reuses
  // the dashboard's FIFO cost cascade; best-effort — a failure here just
  // leaves `_profit` unset and the frontend hides those columns.
  await attachOrderProfit(data).catch((err) =>
    logger.warn(`[orders] profit enrichment failed: ${err.message}`),
  );

  res.json({ count: data.length, items: data });

  // Fire-and-forget: ensure a Customer record exists for every phone in
  // the list. Phone = unique identity. Skips phones that already have a
  // customer (so the response isn't slowed by hundreds of upserts on
  // repeat page views).
  const companyId = req.company._id;
  setImmediate(() => {
    ensureCustomersExist(companyId, data).catch((err) =>
      logger.warn(`[orders] customer auto-create failed: ${err.message}`),
    );
  });
});

// Read a single order from the DB mirror (used when Woo is disconnected).
// Resolves by real Woo id (positive) or the localWcId hash (negative, for
// standalone orders). Shapes it like the WC REST order the drawer expects.
async function getOrderFromMirror(companyId, rawId) {
  const id = Number(rawId);
  let doc = null;
  if (Number.isFinite(id) && id > 0) {
    doc = await MirrorOrder.findOne({ companyId, wooId: id, isDeleted: { $ne: true } }).lean();
  } else {
    // Negative id → a local order. Match the specific doc by its hash.
    const locals = await MirrorOrder.find({
      companyId,
      wooId: null,
      isDeleted: { $ne: true },
    }).lean();
    doc = locals.find((d) => localWcId(d._id) === id) || null;
  }
  if (!doc) return null;
  return {
    id: doc.wooId || localWcId(doc._id),
    localId: doc.localId || '',
    number: doc.number || String(doc.wooId || doc.localId || ''),
    status: doc.status,
    currency: doc.currency || 'BDT',
    total: doc.total,
    date_created: doc.date_created_gmt,
    date_created_gmt: doc.date_created_gmt,
    date_modified: doc.date_modified_gmt,
    date_modified_gmt: doc.date_modified_gmt,
    billing: doc.billing || {},
    shipping: doc.shipping || {},
    line_items: doc.line_items || [],
    shipping_lines: doc.shipping_lines || [],
    shipping_total: doc.shipping_total ?? '',
    // Discount + coupon. Without these the order drawer, invoice and every
    // email built from this object showed no discount even though the
    // stored order had one (and so couldn't explain its own total).
    discount_total: doc.discount_total ?? '',
    coupon_code: doc.coupon_code ?? '',
    fee_lines: doc.fee_lines || [],
    coupon_lines: doc.coupon_lines || [],
    meta_data: doc.meta_data || [],
    created_via: doc.createdVia,
  };
}

export const getOrder = asyncHandler(async (req, res) => {
  // Disconnected / standalone → read from the mirror; there's no live Woo to
  // hit (and a raw Woo call would 404 / hang). Otherwise fetch live from Woo.
  let data;
  if (wooDisconnected()) {
    data = await getOrderFromMirror(req.company._id, req.params.id);
    if (!data) return res.status(404).json({ error: 'Order not found.' });
  } else {
    const resp = await axios.get(wcUrl(`orders/${req.params.id}`), {
      auth: wcAuth(),
      timeout: 30000,
    });
    data = resp.data;
  }
  // Enrich line_items with product image + the order's portal status so
  // the drawer / ship form has them without a second roundtrip.
  const imageMap = await cacheable(
    'orders:image-map',
    60,
    buildProductImageMap,
  );
  attachLineItemImages([data], imageMap);
  await attachPortalStatuses([data], req.company._id);
  enrichOrderPathaoMeta(data);
  res.json(data);
});

// Bulk-import Pathao status data from a CSV the operator exported
// from merchant.pathao.com. Pathao's API only serves ~3-4 months of
// history; for older orders (still visible in WC but invisible to
// the merchant-panel API) this lets the operator backfill consignment
// IDs + delivery statuses + fees in one shot.
//
// Manager/owner only — flipping order statuses is a destructive op
// (could trigger refund automations, change accounting).
export const importPathaoCsvHandler = asyncHandler(async (req, res) => {
  if (!['master', 'owner', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  if (!req.file?.buffer) {
    return res.status(400).json({ error: 'CSV file is required (field name: file)' });
  }
  const summary = await importPathaoCsv(req.file.buffer);
  res.json(summary);
});

// Returns every scrap of meta_data WooCommerce REST returns for an
// order, plus the result of our Pathao detection passes. Use when an
// order's tracking ID is visible in WP-admin but not on the portal —
// the response makes it obvious whether:
//   · the meta is missing entirely (WP REST API is hiding it because
//     the plugin used a "_protected" key without registering it), or
//   · the meta is present but our detector failed to match (we then
//     have a concrete key+value pair to extend the matcher with).
// Admin/manager only; the meta dump can contain customer addresses.
export const diagnoseOrderPathao = asyncHandler(async (req, res) => {
  if (!['master', 'owner', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { data } = await axios.get(wcUrl(`orders/${req.params.id}`), {
    auth: wcAuth(),
    timeout: 30000,
  });
  const allMeta = Array.isArray(data?.meta_data) ? data.meta_data : [];
  // Bucketed views so the response is easy to read at a glance.
  const pathaoLike = allMeta.filter((m) =>
    /pathao|courier|tracking|consign|shipment|delivery/i.test(m?.key || ''),
  );
  const dbPrefixValues = allMeta.filter((m) =>
    /^DB[A-Z0-9]{10,22}$/i.test(String(m?.value ?? '').trim()),
  );
  // Run the same detector the listing uses so we see exactly what the
  // enrichment block would produce for this order.
  const probe = { meta_data: allMeta };
  enrichOrderPathaoMeta(probe);
  res.json({
    orderId: data?.id,
    orderNumber: data?.number,
    wcStatus: data?.status,
    metaCount: allMeta.length,
    // Truncate noisy values so a giant base64 image doesn't drown the JSON.
    allMetaKeys: allMeta.map((m) => ({
      key: m?.key,
      value:
        typeof m?.value === 'string' && m.value.length > 200
          ? `${m.value.slice(0, 200)}… (truncated, full len ${m.value.length})`
          : m?.value,
    })),
    pathaoLikeKeys: pathaoLike,
    dbPrefixValues,
    detected: probe._pathao,
    hint: !pathaoLike.length
      ? 'No meta key on this order mentions Pathao/courier/tracking/consignment. ' +
        'If WP-admin shows the tracking ID, your plugin stored it under a "_protected" ' +
        'meta key that WordPress hides from the REST API. Ask your plugin author to ' +
        'register_meta() the relevant keys, or paste this PHP into your theme functions.php / mu-plugin: ' +
        "add_filter('woocommerce_rest_prepare_shop_order_object', function($r,$o){ " +
        '$r->data["meta_data"] = array_map(function($m){return $m->get_data();}, $o->get_meta_data()); ' +
        'return $r; }, 10, 2);'
      : probe._pathao?.consignmentId
        ? 'Consignment detected — if the portal still does not show it, hit the orders refresh button to bust the cache.'
        : 'Pathao-like keys are present but no value matched the detection rules. ' +
          'Send this response to support so the matcher can be extended.',
  });
});

// Stamps "this was touched from BrainyBox by user X at time T" onto every
// portal-driven write. Read on the frontend to badge orders that were
// edited from the portal vs orders that came in untouched from the website.
function buildEditAuditMeta(user, action = 'update') {
  return [
    { key: '_brainybox_last_edited_at', value: new Date().toISOString() },
    { key: '_brainybox_last_edited_by_email', value: user?.email || '' },
    { key: '_brainybox_last_edited_by_name', value: user?.name || '' },
    { key: '_brainybox_last_edited_action', value: action },
  ];
}
function buildCreateAuditMeta(user) {
  return [
    { key: '_brainybox_created_via_portal', value: '1' },
    { key: '_brainybox_created_at', value: new Date().toISOString() },
    { key: '_brainybox_created_by_email', value: user?.email || '' },
    { key: '_brainybox_created_by_name', value: user?.name || '' },
  ];
}

export const patchOrder = asyncHandler(async (req, res) => {
  if (!['master', 'owner', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const action =
    req.body.line_items
      ? 'items'
      : req.body.billing || req.body.shipping
        ? 'address'
        : req.body.status
          ? 'status'
          : 'update';
  const payload = {
    ...req.body,
    meta_data: [
      ...(Array.isArray(req.body.meta_data) ? req.body.meta_data : []),
      ...buildEditAuditMeta(req.user, action),
    ],
  };
  // Capture the order's phone BEFORE the edit so that, if the operator
  // changed the phone number, we can resync BOTH the original customer
  // (whose record must reflect the change / lose this order) and the new
  // one. Best-effort — a lean read from the mirror.
  let oldPhone = '';
  try {
    const prev = await MirrorOrder.findOne({
      companyId: req.company._id,
      wooId: Number(req.params.id),
    })
      .select('billing.phone')
      .lean();
    oldPhone = prev?.billing?.phone || '';
  } catch {
    /* ignore — the dual-sync below still handles the new phone */
  }

  // DB-first: applies the patch to our MirrorOrder, then pushes to Woo now or
  // queues it. Returns the updated (WC-shaped) order either way.
  const data = await updateOrderDbFirst(Number(req.params.id), payload, {
    source: `portal-${action}`,
  });
  await Promise.all([invalidate('orders:'), invalidate('dashboard:')]);
  // Resync the customer(s) this order belongs to so the ACTUAL customer
  // record reflects the edited billing (name / address / phone), not just
  // the order. We sync the new phone AND (when the phone changed) the old
  // one, so the original customer is rebuilt from their remaining orders.
  const newPhone = data.billing?.phone || '';
  const phonesToSync = [...new Set([newPhone, oldPhone].filter(Boolean))];
  for (const phone of phonesToSync) {
    try {
      await syncCustomerByPhone(req.company._id, phone);
    } catch (err) {
      logger.warn(`[orders] customer resync failed for ${phone}: ${err.message}`);
    }
  }
  // Record a manually-applied coupon's redemption (usage count + audit
  // row) — same tracking a storefront checkout gets, so "Usage" on the
  // Coupons list stays accurate regardless of which channel applied it.
  // redeemCoupon() is idempotent per (companyId, orderId), so resaving an
  // order that already redeemed this coupon is a harmless no-op.
  if (payload.coupon_code) {
    try {
      const coupon = await findCouponByCode(req.company._id, payload.coupon_code);
      if (coupon) {
        const customer = await findCustomerForOrder(req.company._id, data);
        await redeemCoupon(coupon, {
          companyId: req.company._id,
          customerId: customer?._id || null,
          orderId: String(data.id),
          discountAmount: Number(data.discount_total) || 0,
          orderNumber: data.number,
          orderTotal: Number(data.total) || 0,
        });
      }
    } catch (err) {
      logger.warn(`[orders] coupon redemption failed: ${err.message}`);
    }
  }
  // Stock-side follow-up (decrement into processing/completed, restore
  // back to pending/cancelled/refunded/failed, on-hold untouched) is
  // handled centrally inside updateOrderDbFirst itself — see
  // stockManagement.service.js#applyStockForOrderStatusChange — so every
  // status-changing PATCH gets it automatically, not just this endpoint.
  // Fire automations for the new status (if it transitioned to a state
  // we care about). Done after customer resync so audience checks see
  // up-to-date segment / stars / tags.
  const event = statusToEvent(data.status);
  if (event) {
    setImmediate(async () => {
      try {
        const customer = await findCustomerForOrder(req.company._id, data);
        if (!customer) return;
        await triggerAutomations(event, {
          companyId: req.company._id,
          customer,
          order: data,
          triggeredBy: event,
          idempotencyKey: `${event}:${data.id}`,
        });
      } catch (err) {
        logger.warn(`[automation] order patch trigger failed: ${err.message}`);
      }
    });
  }
  // Parallel system-email path (kind-keyed templates with autoTrigger on).
  // Distinct from automations — fires whether or not a rule exists.
  fireSystemOrderEmail(req.company._id, statusToSystemKind(data.status), data);
  res.json(data);
});

export const createOrder = asyncHandler(async (req, res) => {
  if (!['master', 'owner', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const payload = {
    ...req.body,
    meta_data: [
      ...(Array.isArray(req.body.meta_data) ? req.body.meta_data : []),
      ...buildCreateAuditMeta(req.user),
      ...buildEditAuditMeta(req.user, 'create'),
    ],
  };
  // DB-first: writes our MirrorOrder immediately, then pushes to Woo now (if
  // reachable) or queues it for the write-back worker. Falls back to a direct
  // Woo create when the mirror isn't enabled for this tenant.
  const data = await createOrderDbFirst(payload, { source: 'portal-create' });
  await Promise.all([invalidate('orders:'), invalidate('dashboard:')]);
  // Auto-add the customer record for this new order. Phone is the
  // identity key — same phone = same customer across all orders.
  if (data.billing?.phone) {
    try {
      await syncCustomerByPhone(req.company._id, data.billing.phone);
    } catch (err) {
      logger.warn(`[orders] customer auto-add failed: ${err.message}`);
    }
  }
  if (payload.coupon_code) {
    try {
      const coupon = await findCouponByCode(req.company._id, payload.coupon_code);
      if (coupon) {
        const customer = await findCustomerForOrder(req.company._id, data);
        await redeemCoupon(coupon, {
          companyId: req.company._id,
          customerId: customer?._id || null,
          orderId: String(data.id),
          discountAmount: Number(data.discount_total) || 0,
          orderNumber: data.number,
          orderTotal: Number(data.total) || 0,
        });
      }
    } catch (err) {
      logger.warn(`[orders] coupon redemption failed: ${err.message}`);
    }
  }
  // Stock is NOT decremented on order creation any more — that happens
  // when the order is sent to Pathao (see stockManagement.service.js +
  // pathao.controller.js#shipOrder). Package products follow the same
  // ship-time rule, so the historical `handlePackageOrder` call has
  // been removed here too.

  // Fire `order_placed` automations. The idempotency key prevents a retry
  // from sending duplicate welcome emails.
  setImmediate(async () => {
    try {
      const customer = await findCustomerForOrder(req.company._id, data);
      if (!customer) return;
      await triggerAutomations('order_placed', {
        companyId: req.company._id,
        customer,
        order: data,
        triggeredBy: 'order_placed',
        idempotencyKey: `order_placed:${data.id}`,
      });
    } catch (err) {
      logger.warn(`[automation] order_placed trigger failed: ${err.message}`);
    }
  });
  // Parallel system-email path — fires whenever an order is created,
  // independent of automation rules.
  fireSystemOrderEmail(req.company._id, 'order_placed', data);

  // Internal "new order received" alert to the operator's inbox.
  // EmailLog dedup means the polling job's pass at this same order won't
  // double-fire.
  setImmediate(() => {
    sendInternalOrderAlert({
      companyId: req.company._id,
      order: data,
    }).catch(() => {});
  });

  // Customer-facing Bengali "order received" confirmation. Skipped when
  // the operator has a custom order_placed template, so they never get
  // two confirmation emails.
  setImmediate(() => {
    sendCustomerOrderConfirmation({
      companyId: req.company._id,
      order: data,
    }).catch(() => {});
  });

  res.status(201).json(data);
});

export const addOrderNote = asyncHandler(async (req, res) => {
  // Order notes are a WooCommerce feature — not available in standalone mode.
  if (wooDisconnected()) {
    return res.status(400).json({
      error: 'Order notes are not available while WooCommerce is disconnected.',
    });
  }
  const { data } = await axios.post(
    wcUrl(`orders/${req.params.id}/notes`),
    {
      note: req.body.note,
      customer_note: !!req.body.customer_note,
    },
    { auth: wcAuth(), timeout: 30000 },
  );
  res.json(data);
});

export const listOrderNotes = asyncHandler(async (req, res) => {
  // WC order notes live in WooCommerce. In standalone mode there's no Woo to
  // read them from, so return an empty list instead of hanging on a dead Woo.
  if (wooDisconnected()) return res.json([]);
  const { data } = await axios.get(wcUrl(`orders/${req.params.id}/notes`), {
    auth: wcAuth(),
    timeout: 30000,
  });
  res.json(data);
});

// ─── Archive / Unarchive ───────────────────────────────────────────────
// Soft-delete: writes/removes the `_brainybox_archived` meta key on the
// Woo order. The order is NEVER hard-deleted from Woo — it just stops
// showing up in the active list. Visible again under the Archived view,
// where it can be unarchived. Manager+ only.
function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

async function setArchivedMeta(orderId, archived, user) {
  // We only need to send the fields we're changing — Woo MERGES meta_data
  // by key, it does NOT replace the whole array. That's the subtlety that
  // breaks unarchive: OMITTING the archive key leaves it untouched (still
  // '1' → still archived). To clear it we must send the key explicitly
  // with an empty value so Woo overwrites it, since isArchivedOrder()
  // only treats value === '1' as archived.
  const archiveMeta = archived
    ? { key: ARCHIVE_META_KEY, value: '1' }
    : { key: ARCHIVE_META_KEY, value: '' };
  // DB-first: the archive flag is a meta_data change on the order. Written to
  // our mirror immediately (so the archived list updates at once) and pushed
  // to Woo now-or-queued.
  return updateOrderDbFirst(
    Number(orderId),
    {
      meta_data: [
        archiveMeta,
        ...buildEditAuditMeta(user, archived ? 'archive' : 'unarchive'),
      ],
    },
    { source: archived ? 'portal-archive' : 'portal-unarchive' },
  );
}

export const archiveOrder = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const updated = await setArchivedMeta(req.params.id, true, req.user);
  await invalidate('orders:');
  res.json({ ok: true, id: updated.id, archived: true });
});

export const unarchiveOrder = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const updated = await setArchivedMeta(req.params.id, false, req.user);
  await invalidate('orders:');
  res.json({ ok: true, id: updated.id, archived: false });
});

// Pathao statuses that mean "the parcel reached the customer". Used to fire
// `order_delivered` separately from WC's broad `completed` state, which also
// covers cases like manual-completion in WP admin.
const PATHAO_DELIVERED_STATUSES = new Set([
  'Delivered',
  'Delivery',
  'Partial Delivery',
]);

export const syncPathaoStatuses = asyncHandler(async (req, res) => {
  const out = await syncStatusesForRange({
    fromDate: req.query.fromDate,
    toDate: req.query.toDate,
  });
  if (out.succeeded > 0) {
    await Promise.all([invalidate('orders:'), invalidate('dashboard:')]);
  }
  res.json(out);

  // Fire-and-forget: resync the customers whose orders flipped status, then
  // emit automation events for delivered / completed / cancelled flips.
  // Cancel/Refund transitions move their cancelRate + tags + star rating,
  // so the customer resync MUST run before automation audience checks.
  if (out.succeeded > 0) {
    const okDetails = (out.details || []).filter((d) => d.ok);
    const phones = Array.from(
      new Set(okDetails.filter((d) => d.phone).map((d) => d.phone)),
    );
    const companyId = req.company._id;
    setImmediate(async () => {
      for (const phone of phones) {
        try {
          await syncCustomerByPhone(companyId, phone);
        } catch (err) {
          logger.warn(
            `[orders] post-pathao customer resync failed for ${phone}: ${err.message}`,
          );
        }
      }
      // Fetch the orders once (cached) to enrich automation context.
      let orderById = new Map();
      try {
        const all = await fetchAllOrders({});
        orderById = new Map(all.map((o) => [o.id, o]));
      } catch {
        // If WC is unreachable, fire with minimal order context — templates
        // referencing order_total / order_status will render blank.
      }
      for (const d of okDetails) {
        const order = orderById.get(d.orderId) || {
          id: d.orderId,
          status: d.to,
          billing: { phone: d.phone },
        };
        try {
          const customer = await findCustomerForOrder(companyId, order);
          if (!customer) continue;
          // order_delivered fires ONLY for genuine Pathao delivery events.
          if (PATHAO_DELIVERED_STATUSES.has(d.pathaoStatus)) {
            await triggerAutomations('order_delivered', {
              companyId,
              customer,
              order,
              triggeredBy: 'order_delivered',
              idempotencyKey: `order_delivered:${order.id}`,
            });
            // System-email twin — fires the kind-keyed template if one is
            // configured + autoTrigger is on.
            fireSystemOrderEmail(companyId, 'order_delivered', order);
          }
          // Also fire the generic status-mapped events so the cron path
          // matches the manual-edit path. Idempotency dedups against any
          // earlier fire from patchOrder.
          const event = statusToEvent(d.to);
          if (event) {
            await triggerAutomations(event, {
              companyId,
              customer,
              order,
              triggeredBy: event,
              idempotencyKey: `${event}:${order.id}`,
            });
          }
          // Parallel system-email path for the status flip — idempotency
          // is enforced by the system-email service via the EmailLog.
          fireSystemOrderEmail(companyId, statusToSystemKind(d.to), order);
        } catch (err) {
          logger.warn(
            `[automation] pathao-sync trigger failed for order ${d.orderId}: ${err.message}`,
          );
        }
      }
    });
  }
});
