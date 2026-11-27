import { MirrorOrder } from '../../models/mirrorOrder.model.js';
import { nextSequence } from '../../models/counter.model.js';
import {
  getActiveCompanyId,
  wooDisconnected,
} from '../../utils/tenantContext.js';
import { enqueue, writebackActive } from './writeback.service.js';
import { createOrderRaw, updateOrderRaw } from './wooOrderWrite.service.js';
import { pingWoo } from '../woo.service.js';
import { applyStockForOrderStatusChange } from '../stockManagement.service.js';
import { logger } from '../../utils/logger.js';

// DB-first ORDER writes.
//
// createOrderDbFirst / updateOrderDbFirst write our MirrorOrder collection
// FIRST (so the order exists and is trackable instantly), then either push
// to Woo synchronously (if Woo is reachable right now) or enqueue the push
// for the write-back worker (if Woo is down). Either way the caller gets
// back a WC-shaped order object immediately so all the existing
// automation / email / customer-sync code keeps working unchanged.
//
// When writeback is NOT active for the tenant (mirror off), these fall back
// to the legacy behavior: straight to Woo, no DB write.

// A stable local order id/number for orders born before they reach Woo.
// Uses the Mongo _id (guaranteed unique) rendered as a short number-ish
// string. We keep it as a string in `localId`; the WC-shaped `id` we expose
// is the negative of a hash so it never collides with a real positive Woo id
// and downstream keys (idempotency, tracking) stay unique + stable.
export function localWcId(mongoId) {
  // Derive a stable positive int from the last 6 hex chars, negate it.
  const n = parseInt(String(mongoId).slice(-6), 16) || 1;
  return -Math.abs(n);
}

// The order-number sequence starts here for a fresh counter. Set to continue
// from the last legacy WooCommerce order number (14006) → first local order
// is L14007, then L14008, L14009 … Configurable via env for other tenants.
const ORDER_NUMBER_START = Number(process.env.ORDER_NUMBER_START || 14007);

// Generate a SEQUENTIAL, unique local order number: L14007, L14008, …
// The count comes from an atomic per-company counter (no race — two orders
// never get the same value). If a produced number somehow already exists
// (e.g. a legacy Woo order literally numbered "L14007"), we advance the
// counter until it's free, so uniqueness is still guaranteed.
async function generateUniqueLocalId(companyId) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop
    const n = await nextSequence(companyId, 'orderNumber', ORDER_NUMBER_START);
    const candidate = `L${n}`;
    // eslint-disable-next-line no-await-in-loop
    const clash = await MirrorOrder.exists({
      companyId,
      $or: [{ number: candidate }, { localId: candidate }],
    });
    if (!clash) return candidate;
    // Collision (rare) — the loop pulls the next counter value and retries.
  }
  // Safety net: extremely unlikely to reach here.
  const n = await nextSequence(companyId, 'orderNumber', ORDER_NUMBER_START);
  return `L${n}`;
}

// Shape a MirrorOrder doc into the WC REST order object the rest of the app
// consumes. Falls back to the local id when there's no Woo id yet.
function shapeOrderDoc(doc) {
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
    // Delivery charge — carry it out so the invoice / emails / order modal
    // render it from the mirror.
    shipping_lines: doc.shipping_lines || [],
    shipping_total: doc.shipping_total ?? '',
    discount_total: doc.discount_total ?? '',
    coupon_code: doc.coupon_code ?? '',
    fee_lines: doc.fee_lines || [],
    coupon_lines: doc.coupon_lines || [],
    meta_data: doc.meta_data || [],
    created_via: doc.createdVia,
    // Signals to callers whether this order is live in Woo yet.
    _pendingWoo: !doc.wooId,
    // Mongo ObjectId of the mirror doc — surfaced for callers that need our
    // own internal order identity (e.g. storefront purchase-event tracking),
    // separate from the WC-shaped `id`/`number` above.
    _mongoId: String(doc._id),
  };
}

/**
 * Create an order DB-first.
 * @param {object} payload  WC-shaped order create body (billing, shipping,
 *                          line_items, meta_data, status, created_via…)
 * @param {object} [opts]
 * @param {string} [opts.source]  audit label for the writeback queue
 * @returns {Promise<object>} WC-shaped order object (with an id — real or local)
 */
export async function createOrderDbFirst(payload, { source = '' } = {}) {
  payload = withDiscountFeeLine(payload);

  // Legacy path when the mirror/writeback isn't on for this tenant.
  if (!writebackActive()) {
    return createOrderRaw(payload);
  }

  const companyId = getActiveCompanyId();
  const nowIso = new Date().toISOString();

  // 1) Write our DB first. The order exists immediately, trackable, even if
  //    Woo never responds.
  const doc = await MirrorOrder.create({
    companyId,
    wooId: null,
    // Orders start life awaiting action, not already "being worked" —
    // matches the operator's own workflow (pending → processing when a
    // courier ships it or an operator manually advances it). A caller
    // that explicitly sets processing/completed at creation time (e.g.
    // an operator picks that status directly in the new-order form)
    // still gets the stock decrement below, same as any other transition.
    status: payload.status || 'pending',
    currency: payload.currency || 'BDT',
    total: String(payload.total ?? computeTotal(payload) ?? ''),
    date_created_gmt: nowIso,
    date_modified_gmt: nowIso,
    billing: payload.billing || {},
    shipping: payload.shipping || {},
    line_items: payload.line_items || [],
    // Persist the delivery charge on the DB-first order so it shows on the
    // invoice / emails / order modal even before it reaches Woo.
    shipping_lines: payload.shipping_lines || [],
    shipping_total: payload.shipping_total ?? computeShippingTotal(payload) ?? '',
    discount_total: payload.discount_total ?? '',
    coupon_code: payload.coupon_code ?? '',
    fee_lines: payload.fee_lines || [],
    coupon_lines: payload.coupon_lines || [],
    meta_data: payload.meta_data || [],
    createdVia: payload.created_via || 'storefront',
    isDeleted: false,
    pendingWriteback: true,
  });
  // Assign a UNIQUE human-facing local order number + fill `number`.
  doc.localId = await generateUniqueLocalId(companyId);
  doc.number = doc.localId;
  // Save with a retry: if a concurrent order grabbed the same number between
  // our check and save (unique-index race), regenerate with more entropy.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await doc.save();
      break;
    } catch (err) {
      // Duplicate key on (companyId, localId) — regenerate and retry.
      if (err?.code === 11000 && attempt < 4) {
        // eslint-disable-next-line no-await-in-loop
        doc.localId = await generateUniqueLocalId(companyId);
        doc.number = doc.localId;
        continue;
      }
      throw err;
    }
  }

  // 2) Try to push to Woo NOW if it's reachable; otherwise enqueue.
  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    try {
      const wc = await createOrderRaw(payload);
      if (wc?.id) {
        doc.wooId = wc.id;
        doc.number = String(wc.number || wc.id);
        // Faithfully mirror the created Woo order (line_items with names, etc.).
        hydrateOrderFromWc(doc, wc);
        doc.pendingWriteback = false;
        doc.lastSyncedAt = new Date();
        await doc.save();
        const result = { ...wc, localId: doc.localId, _mongoId: String(doc._id) };
        await applyStockForNewOrder(companyId, result);
        return result;
      }
    } catch (err) {
      // Woo hiccuped between ping and create — fall through to enqueue.
      logger.warn(
        `[orderWrite] Woo create failed after ping OK; queuing instead: ${err.message}`,
      );
    }
  }

  // 3) Woo down (or the immediate push failed) — queue the create. The
  //    worker will create it in Woo later and back-fill wooId onto this doc.
  await enqueue({
    entity: 'order',
    op: 'create',
    wooId: null,
    localRef: String(doc._id),
    payload,
    source: source || 'order-create',
  });

  const result = shapeOrderDoc(doc);
  await applyStockForNewOrder(companyId, result);
  return result;
}

// A brand-new order has no prior mirror doc to diff a "from" status
// against — this is the create-time equivalent of applyStockForStatusChange
// below. Only has an effect if the order was created directly as
// processing/completed (resolveStockAction treats a missing fromStatus the
// same as `pending` for decision purposes — see stockManagement.service.js).
// Best-effort, never throws.
async function applyStockForNewOrder(companyId, order) {
  if (!order?.status) return;
  try {
    await applyStockForOrderStatusChange({
      companyId,
      order,
      fromStatus: 'pending',
      toStatus: order.status,
    });
  } catch (err) {
    logger.warn(
      `[orderWrite] stock create-hook failed for order ${order.id}: ${err.message}`,
    );
  }
}

/**
 * Update an order DB-first (status change, meta, address, items…).
 * @param {number} wooId   the Woo order id (or a local negative id)
 * @param {object} payload WC-shaped patch body
 * @param {object} [opts]
 */
export async function updateOrderDbFirst(wooId, payload, { source = '' } = {}) {
  payload = withDiscountFeeLine(payload);

  if (!writebackActive()) {
    return updateOrderRaw(wooId, payload);
  }
  const companyId = getActiveCompanyId();

  // Locate the mirror doc. A positive id is a real Woo id. A negative id is
  // the localWcId hash we expose for local (not-yet-in-Woo) orders — resolve
  // it to the SPECIFIC doc by matching the hash, so we never archive/edit the
  // wrong local order (all local orders share wooId: null).
  let doc;
  if (wooId > 0) {
    doc = await MirrorOrder.findOne({ companyId, wooId });
  } else {
    const locals = await MirrorOrder.find({
      companyId,
      wooId: null,
      isDeleted: { $ne: true },
    });
    doc = locals.find((d) => localWcId(d._id) === wooId) || null;
  }

  if (!doc) {
    // Disconnected → there's no Woo to reach; don't hang on updateOrderRaw.
    // (An unresolved id in standalone mode just means the order isn't here.)
    if (wooDisconnected()) {
      const err = new Error('Order not found.');
      err.status = 404;
      throw err;
    }
    // We don't have it mirrored yet — update Woo directly, then upsert the
    // mirror from the AUTHORITATIVE Woo response so the read layer (which
    // serves the portal list from MirrorOrder) reflects the change. Without
    // this, editing an un-mirrored order updated Woo but the list kept
    // showing the old (or missing) data.
    //
    // NOTE: the stock-transition hook (applyStockForStatusChange, below)
    // is intentionally NOT called on this rare fallback path — we don't
    // have a pre-patch status to diff against without an extra live Woo
    // fetch, and an order reaching this branch means it was never
    // mirrored (so it was never ship-decremented through this portal
    // either). It'll pick up the hook on its next edit once the mirror
    // upsert below lands it in MirrorOrder.
    const wc = await updateOrderRaw(wooId, payload);
    if (wc?.id && wooId > 0) {
      try {
        await MirrorOrder.updateOne(
          { companyId, wooId },
          {
            $set: {
              companyId,
              wooId,
              number: String(wc.number || wc.id),
              status: wc.status,
              currency: wc.currency || 'BDT',
              total: String(wc.total ?? ''),
              billing: wc.billing || {},
              shipping: wc.shipping || {},
              line_items: Array.isArray(wc.line_items) ? wc.line_items : [],
              shipping_lines: Array.isArray(wc.shipping_lines) ? wc.shipping_lines : [],
              shipping_total: wc.shipping_total ?? '',
              meta_data: Array.isArray(wc.meta_data) ? wc.meta_data : [],
              date_created_gmt: wc.date_created_gmt || wc.date_created,
              date_modified_gmt: wc.date_modified_gmt || wc.date_modified,
              pendingWriteback: false,
              isDeleted: false,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true },
        );
      } catch (err) {
        logger.warn(`[orderWrite] mirror upsert after direct Woo update failed: ${err.message}`);
      }
    }
    return wc;
  }

  // Capture the pre-patch status BEFORE applyOrderPatch overwrites it, so
  // a stock-relevant transition (e.g. pending → processing) can be
  // detected below regardless of which return path this call takes.
  const fromStatus = doc.status;

  // 1) Apply the patch to our DB first.
  applyOrderPatch(doc, payload);
  doc.pendingWriteback = true;
  doc.date_modified_gmt = new Date().toISOString();
  await doc.save();

  // 2) Push now if Woo is up + we have a real Woo id; else enqueue.
  const canPushNow = doc.wooId && (await pingWoo().catch(() => false));
  if (canPushNow) {
    try {
      const wc = await updateOrderRaw(doc.wooId, payload);
      // Re-hydrate the mirror doc from the AUTHORITATIVE Woo response so the
      // read layer (which serves the portal list from MirrorOrder) matches
      // Woo exactly — full line_items with product names, recomputed totals,
      // canonical status/billing/shipping. Without this the mirror kept the
      // bare PATCH line items (no names) and looked "not updated".
      hydrateOrderFromWc(doc, wc);
      doc.pendingWriteback = false;
      doc.lastSyncedAt = new Date();
      await doc.save();
      const result = { ...wc, localId: doc.localId };
      await applyStockForStatusChange(companyId, result, fromStatus);
      return result;
    } catch (err) {
      logger.warn(
        `[orderWrite] Woo update failed after ping OK; queuing: ${err.message}`,
      );
    }
  }

  await enqueue({
    entity: 'order',
    op: 'update',
    wooId: doc.wooId || null, // null if the create hasn't landed yet
    localRef: String(doc._id),
    payload,
    dedupeKey: `order:${doc._id}:update`,
    source: source || 'order-update',
  });

  const result = shapeOrderDoc(doc);
  await applyStockForStatusChange(companyId, result, fromStatus);
  return result;
}

// Best-effort wrapper around applyStockForOrderStatusChange — every
// updateOrderDbFirst return path calls this so a status-changing PATCH
// (manual edit, status-sync cron, courier ship setting processing) always
// gets a chance to decrement/restore stock, regardless of whether the
// change reached Woo synchronously or got queued. No-ops instantly if
// `toStatus` didn't actually change or has no stock effect (see
// resolveStockAction). Never throws — a stock-side failure must not
// undo an order update that has already been persisted.
async function applyStockForStatusChange(companyId, order, fromStatus) {
  if (fromStatus == null || order?.status == null) return;
  try {
    await applyStockForOrderStatusChange({
      companyId,
      order,
      fromStatus,
      toStatus: order.status,
    });
  } catch (err) {
    logger.warn(
      `[orderWrite] stock transition hook failed for order ${order.id}: ${err.message}`,
    );
  }
}

// Overwrite the mirror doc's canonical fields from a full WooCommerce order
// object (the response of a create/update). Use this after a successful Woo
// push so the mirror is a faithful copy of Woo — complete line_items (with
// product names + images), recomputed totals, canonical status.
function hydrateOrderFromWc(doc, wc) {
  if (!wc || typeof wc !== 'object') return;
  if (wc.status != null) doc.status = wc.status;
  if (wc.total != null) doc.total = String(wc.total);
  if (wc.currency) doc.currency = wc.currency;
  if (wc.billing) doc.billing = wc.billing;
  if (wc.shipping) doc.shipping = wc.shipping;
  if (Array.isArray(wc.line_items)) doc.line_items = wc.line_items;
  // Keep the delivery charge in step with Woo's authoritative copy.
  if (Array.isArray(wc.shipping_lines)) doc.shipping_lines = wc.shipping_lines;
  if (wc.shipping_total != null) doc.shipping_total = String(wc.shipping_total);
  // Woo's record of the discount (see the mirrorWoo sync for why only these).
  if (Array.isArray(wc.fee_lines)) doc.fee_lines = wc.fee_lines;
  if (Array.isArray(wc.coupon_lines)) doc.coupon_lines = wc.coupon_lines;
  if (Array.isArray(wc.meta_data)) doc.meta_data = wc.meta_data;
  if (wc.date_modified_gmt || wc.date_modified) {
    doc.date_modified_gmt = wc.date_modified_gmt || wc.date_modified;
  }
  // Keep the archived denormalization in step with the fresh meta.
  const arch = (doc.meta_data || []).find((m) => m.key === '_brainybox_archived');
  doc.archived = !!arch && (arch.value === '1' || arch.value === 'yes' || arch.value === true);
}

// Merge a WC patch body onto a MirrorOrder doc (the fields we mirror).
function applyOrderPatch(doc, payload) {
  if (payload.status != null) doc.status = payload.status;
  if (payload.billing) doc.billing = { ...(doc.billing || {}), ...payload.billing };
  if (payload.shipping) doc.shipping = { ...(doc.shipping || {}), ...payload.shipping };
  if (Array.isArray(payload.line_items)) {
    doc.line_items = mergeLineItems(doc.line_items || [], payload.line_items);
  }
  // A patched delivery charge (e.g. an order edit) replaces the shipping
  // lines + roll-up.
  if (Array.isArray(payload.shipping_lines)) {
    doc.shipping_lines = payload.shipping_lines;
    doc.shipping_total = payload.shipping_lines
      .reduce((sum, sl) => sum + Number(sl.total || 0), 0)
      .toFixed(2);
  }
  if (payload.shipping_total != null) doc.shipping_total = String(payload.shipping_total);
  // Coupon discount — see mirrorOrder.model.js's comment on discount_total
  // for why this is never hydrated back from Woo.
  if (payload.discount_total != null) doc.discount_total = String(payload.discount_total);
  if (payload.coupon_code != null) doc.coupon_code = String(payload.coupon_code);
  // withDiscountFeeLine() rewrites the negative discount fee line on every
  // discount edit — keep our copy in step with what goes to Woo.
  if (Array.isArray(payload.fee_lines)) {
    doc.fee_lines = payload.fee_lines;
  } else if (payload.discount_total != null && !(Number(payload.discount_total) > 0)) {
    // Discount removed: no fee line is sent, so drop the old negative one
    // or orderBreakdown() would still find (and show) the stale discount.
    doc.fee_lines = (doc.fee_lines || []).filter((f) => !(Number(f?.total) < 0));
  }

  // Grand total: honor an explicit value if the caller sent one (e.g. Woo's
  // authoritative response via hydrateOrderFromWc, called right after this).
  // Otherwise recompute from the now-merged line items + shipping + discount
  // so an item/shipping/coupon edit always keeps `total` in sync. This
  // matters most for Woo-disconnected/standalone orders, which have no Woo
  // response to re-hydrate the total from afterward — without this,
  // adding/removing a line item silently left the old total in place.
  if (payload.total != null) {
    doc.total = String(payload.total);
  } else if (
    Array.isArray(payload.line_items) ||
    Array.isArray(payload.shipping_lines) ||
    payload.shipping_total != null ||
    payload.discount_total != null
  ) {
    const itemsTotal = (doc.line_items || []).reduce(
      (sum, li) =>
        sum + Number(li.total ?? Number(li.price || 0) * Number(li.quantity || 1)),
      0,
    );
    doc.total = (
      itemsTotal +
      Number(doc.shipping_total || 0) -
      Number(doc.discount_total || 0)
    ).toFixed(2);
  }
  if (Array.isArray(payload.meta_data)) {
    // Merge meta by key (WC semantics: same key replaces).
    const byKey = new Map((doc.meta_data || []).map((m) => [m.key, m]));
    for (const m of payload.meta_data) byKey.set(m.key, m);
    doc.meta_data = [...byKey.values()];
    // Keep the archived flag denormalization in step.
    const arch = doc.meta_data.find((m) => m.key === '_brainybox_archived');
    if (arch) doc.archived = arch.value === '1' || arch.value === 'yes' || arch.value === true;
  }
}

// Merge a WooCommerce-style line_items PATCH onto the mirror's existing
// lines, mirroring WC's own PATCH semantics so we DON'T lose product names:
//   · patch entry with `id` → update that existing line's qty/subtotal/total
//     while KEEPING its name / product_id / image; `quantity: 0` removes it.
//   · patch entry without `id` (a new line) → append it as-is.
// The portal editor sends existing lines as bare { id, quantity, subtotal,
// total } (no name), which is why a blind replace was blanking the row.
function mergeLineItems(existing, patch) {
  const byId = new Map((existing || []).map((li) => [li.id, li]));
  const out = [];
  const handledIds = new Set();

  for (const p of patch) {
    if (p.id != null && byId.has(p.id)) {
      handledIds.add(p.id);
      // quantity 0 = delete → skip it.
      if (Number(p.quantity) === 0) continue;
      const prev = byId.get(p.id);
      out.push({
        ...prev, // keep name, product_id, variation_id, image, sku, meta…
        ...p, // apply patched quantity / subtotal / total
      });
    } else if (p.id == null) {
      // New line (product_id + quantity). Name/image get enriched on the
      // next Woo sync; keep what we have so the row isn't empty.
      out.push({ ...p });
    }
    // A patch with an `id` we don't know about: ignore (nothing to update).
  }

  // Preserve any existing lines the patch didn't mention (WC keeps unsent
  // lines on a PUT, so the mirror should too).
  for (const li of existing || []) {
    if (li.id != null && !handledIds.has(li.id)) {
      const mentioned = patch.some((p) => p.id === li.id);
      if (!mentioned) out.push(li);
    }
  }

  return out;
}

// Sum of the shipping_lines totals (the delivery charge). Returns a fixed-2
// string, or null when there are no shipping lines.
function computeShippingTotal(payload) {
  if (!Array.isArray(payload.shipping_lines) || payload.shipping_lines.length === 0) {
    return null;
  }
  return payload.shipping_lines
    .reduce((sum, sl) => sum + Number(sl.total || 0), 0)
    .toFixed(2);
}

function computeTotal(payload) {
  if (!Array.isArray(payload.line_items)) return null;
  const items = payload.line_items.reduce(
    (sum, li) => sum + Number(li.total ?? Number(li.price || 0) * Number(li.quantity || 1)),
    0,
  );
  // Include the delivery charge so the order total matches what the customer
  // pays (line items + shipping - any coupon discount).
  const shipping = Number(computeShippingTotal(payload) || 0);
  const discount = Number(payload.discount_total || 0);
  return (items + shipping - discount).toFixed(2);
}

// Woo has no native concept of our coupon system — discount_total/coupon_code
// are OUR fields and are never written to a real Woo order property, so
// Woo's OWN total calculation only ever learns about a discount via a
// negative fee_lines entry (see mirrorOrder.model.js's comment on
// discount_total). Without this, ANY payload that reaches Woo (create or
// update — portal-applied coupon or storefront checkout) makes Woo compute
// an UNDISCOUNTED total, and hydrateOrderFromWc() below then stamps that
// wrong total back over the correctly-discounted one we just calculated —
// silently erasing the discount the moment the order syncs to Woo.
// Idempotent: skips entirely if the caller already supplied fee_lines
// (publicOrders.controller.js's storefront checkout already builds its own).
// Known gap: removing/reducing an already-Woo-synced coupon doesn't retract
// the earlier fee_lines entry from Woo (we don't track its Woo-side id) —
// only the apply/increase direction is corrected here.
function withDiscountFeeLine(payload) {
  const discount = Number(payload.discount_total || 0);
  if (discount <= 0 || Array.isArray(payload.fee_lines)) return payload;
  return {
    ...payload,
    fee_lines: [
      {
        name: payload.coupon_code ? `Discount (${payload.coupon_code})` : 'Discount',
        total: (-discount).toFixed(2),
      },
    ],
  };
}
