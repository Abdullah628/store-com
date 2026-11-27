// Stock-on-ship lifecycle helpers.
//
// The merchant's mental model: stock leaves the warehouse when the
// parcel is handed to the courier (Pathao), not when the order is
// placed and not when WC marks it "completed" days later. If the
// parcel comes back (return-to-sender / cancellation / refund) the
// units should land back on the shelf.
//
// We implement that with two idempotent operations, both keyed off a
// single meta marker on the Woo order:
//
//   _brainybox_stock_decremented = '1' when shipment-side stock has
//                                       been deducted by this portal.
//
// `decrementStockForShipment()` runs after a Pathao consignment is
// created. It:
//   1. Skips if the order already carries the meta marker (idempotent).
//   2. For each regular line item: subtracts qty from WC stock_quantity.
//   3. For each package-product line item: routes to the existing
//      ProductPackage decrement logic (which deducts components +
//      recomputes the package's MIN-of-components stock).
//   4. Stamps the meta marker so a retry won't double-deduct.
//
// `restoreStockForShipment()` runs when an already-shipped order flips
// to cancelled / failed / refunded. It reverses the same operations,
// then removes the marker so a re-ship would deduct cleanly.
//
// IMPORTANT — WooCommerce auto-reduction:
//   WooCommerce normally reduces stock itself when an order moves to
//   `processing`. If you let WC do that AND let the portal do this,
//   stock will drop twice. To use this module correctly, disable WC's
//   auto-reduction by adding to a mu-plugin / theme functions.php:
//
//     add_filter( 'woocommerce_can_reduce_order_stock', '__return_false' );
//
//   With that filter in place WC stops touching stock and the portal
//   is the sole writer.

import axios from 'axios';
import {
  fetchProduct,
  updateProduct,
} from './woo.service.js';
import { ProductPackage } from '../models/productPackage.model.js';
import {
  decrementComponentsForPackageOrder,
  incrementComponentsForPackageOrder,
  recomputePackageStock,
} from './productPackage.service.js';
import {
  requireActiveCompany,
  requireActiveCompanyId,
  wooDisconnected,
} from '../utils/tenantContext.js';
import { invalidate } from '../utils/cache.js';
import { setStockDbFirst } from './writeback/stockWrite.service.js';
import { MirrorOrder } from '../models/mirrorOrder.model.js';
import { StockAdjustment } from '../models/stockAdjustment.model.js';
import { logger } from '../utils/logger.js';

export const SHIP_STOCK_META_KEY = '_brainybox_stock_decremented';

function wcCreds() {
  return requireActiveCompany().decryptCreds();
}
function wcUrl(path) {
  const c = wcCreds();
  return `${c.wooUrl.replace(/\/$/, '')}/wp-json/${c.wooVersion || 'wc/v3'}/${path}`;
}
function wcAuth() {
  const c = wcCreds();
  return { username: c.wooConsumerKey, password: c.wooConsumerSecret };
}

function isMarked(order) {
  return (order?.meta_data || []).some(
    (m) => m.key === SHIP_STOCK_META_KEY && String(m.value) === '1',
  );
}

/**
 * Set / unset the marker on the Woo order. Reads + filters the existing
 * meta_data array so we don't accidentally drop other keys.
 */
async function setMarker(order, value) {
  const filtered = (order.meta_data || []).filter(
    (m) => m.key !== SHIP_STOCK_META_KEY,
  );
  const newMeta = value
    ? [...filtered, { key: SHIP_STOCK_META_KEY, value: '1' }]
    : filtered;
  // Disconnected → persist the idempotency marker to the mirror doc so a
  // retried ship still sees it (there's no Woo to write to).
  if (wooDisconnected()) {
    const companyId = requireActiveCompanyId();
    const t = String(order.id);
    const or = [{ number: t }, { localId: t }];
    const asNum = Number(t);
    if (Number.isFinite(asNum) && asNum > 0) or.unshift({ wooId: asNum });
    await MirrorOrder.updateOne(
      { companyId, $or: or },
      { $set: { meta_data: newMeta } },
    ).catch((err) =>
      logger.warn(`[stock] mirror marker save failed for ${order.id}: ${err.message}`),
    );
    // Keep the in-memory order consistent for any downstream reads.
    order.meta_data = newMeta;
    return;
  }
  await axios.put(
    wcUrl(`orders/${order.id}`),
    { meta_data: newMeta },
    { auth: wcAuth(), timeout: 30000 },
  );
}

/**
 * Adjust WC's stock_quantity for a single regular product by `delta`
 * (positive = add, negative = subtract). Failure is logged + thrown so
 * the caller can decide whether to keep going through the line items.
 */
async function adjustWcStock(productId, delta) {
  if (!productId || !delta) return null;
  const product = await fetchProduct(productId);
  if (!product?.id) return null;
  // If the product has manage_stock=false WC doesn't track stock for
  // it; nothing to adjust. Don't error — package products and
  // services often live in this mode.
  if (!product.manage_stock) {
    logger.info(
      `[stock] product ${productId} has manage_stock=false — skipping`,
    );
    return null;
  }
  const previous =
    typeof product.stock_quantity === 'number' ? product.stock_quantity : 0;
  const next = Math.max(0, previous + delta);
  // DB-first: write our mirror's stock immediately, then push to Woo now or
  // queue it. Keeps quantities authoritative in our DB so we never oversell
  // while Woo lags.
  await setStockDbFirst(
    productId,
    { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
    { source: 'ship-stock' },
  );
  return { productId, from: previous, to: next, delta };
}

/**
 * Process every line item on the order. For each:
 *   - If it's a registered package product → route to package decrement
 *   - Otherwise → adjust WC stock by `signedQty` (negative for
 *     decrement, positive for restore)
 *
 * Returns { regular: [...], packages: [...], skipped: [...] } for the
 * caller to surface in logs / response.
 */
async function processLineItems(companyId, order, direction) {
  if (!order?.line_items?.length) {
    return { regular: [], packages: [], skipped: [] };
  }
  const sign = direction === 'decrement' ? -1 : +1;
  const out = { regular: [], packages: [], skipped: [] };

  for (const item of order.line_items) {
    const productId = Number(item.product_id);
    if (!productId) {
      out.skipped.push({ item: item.id, reason: 'no product_id' });
      continue;
    }
    const qty = Number(item.quantity) || 0;
    if (qty <= 0) {
      out.skipped.push({ item: item.id, reason: 'qty <= 0' });
      continue;
    }

    // Package check: is this product the FACE of a stock-aware package?
    // If yes, route to the package decrement / restore which handles
    // components + recompute. The package's own stock_quantity is also
    // re-pushed to WC inside that flow.
    const pkg = await ProductPackage.findOne({
      companyId,
      packageProductId: productId,
    });
    if (pkg) {
      try {
        if (direction === 'decrement') {
          await decrementComponentsForPackageOrder({
            pkg,
            orderId: order.id,
            units: qty,
          });
        } else {
          await incrementComponentsForPackageOrder({
            pkg,
            orderId: order.id,
          });
        }
        await recomputePackageStock(pkg);
        out.packages.push({ productId, qty, direction });
      } catch (e) {
        logger.warn(
          `[stock] package ${direction} failed for ${productId}: ${e.message}`,
        );
        out.skipped.push({ item: item.id, reason: e.message });
      }
      continue;
    }

    // Regular product — adjust WC stock directly by the signed qty.
    try {
      const result = await adjustWcStock(productId, sign * qty);
      if (result) out.regular.push(result);
      else out.skipped.push({ item: item.id, reason: 'manage_stock off' });
    } catch (e) {
      logger.warn(
        `[stock] ${direction} failed for product ${productId}: ${e.message}`,
      );
      out.skipped.push({ item: item.id, reason: e.message });
    }
  }
  return out;
}

/**
 * Idempotent: decrement stock for every line item on the order, then
 * stamp the marker so we never deduct twice. Called from the Pathao
 * ship handler. If the order is already marked, this is a no-op.
 *
 * NOTE: assumes WC's own auto-reduction is disabled (see top-of-file
 * filter snippet). With it enabled, stock will drop by 2× per unit.
 */
export async function decrementStockForShipment({ companyId, order }) {
  if (!order?.id) return null;
  if (isMarked(order)) {
    logger.info(
      `[stock] order ${order.id} already marked decremented — skipping`,
    );
    return { skipped: true, reason: 'already marked' };
  }
  const result = await processLineItems(companyId, order, 'decrement');
  await setMarker(order, true);
  await Promise.all([
    invalidate('products:'),
    invalidate('orders:'),
    invalidate('dashboard:'),
  ]);
  logger.info(
    `[stock] order ${order.id} decremented · regular=${result.regular.length} package=${result.packages.length} skipped=${result.skipped.length}`,
  );
  return { skipped: false, ...result };
}

/**
 * Idempotent: restore stock for every line item IF the order was
 * previously marked decremented. Called from the order patch handler
 * when status flips to cancelled / failed / refunded. Removes the
 * marker so a re-ship would behave cleanly.
 */
export async function restoreStockForShipment({ companyId, order }) {
  if (!order?.id) return null;
  if (!isMarked(order)) {
    logger.info(
      `[stock] order ${order.id} not marked — nothing to restore`,
    );
    return { skipped: true, reason: 'not marked' };
  }
  const result = await processLineItems(companyId, order, 'increment');
  await setMarker(order, false);
  await Promise.all([
    invalidate('products:'),
    invalidate('orders:'),
    invalidate('dashboard:'),
  ]);
  logger.info(
    `[stock] order ${order.id} restored · regular=${result.regular.length} package=${result.packages.length} skipped=${result.skipped.length}`,
  );
  return { skipped: false, ...result };
}

// ─── Status-driven stock lifecycle ─────────────────────────────────────────
//
// The merchant's mental model, extended beyond just courier shipping:
// stock also leaves the shelf the moment an operator manually moves an
// order into `processing` (or straight to `completed`) without ever
// shipping it through Pathao/Steadfast — and comes back the moment the
// order moves back to `pending`, or is `cancelled`/`refunded`/`failed`.
// `on-hold` is a deliberate no-op in both directions — it's a pause, not
// a resolution.
//
// This reuses the EXACT same idempotent primitives as the ship flow
// (decrementStockForShipment / restoreStockForShipment), keyed off the
// same `_brainybox_stock_decremented` marker — so a manually-processed
// order that later actually ships via a courier doesn't double-decrement
// (the marker is already set), and a courier-shipped order that gets
// manually bumped to `processing` again doesn't either.

const DECREMENT_STATUSES = new Set(['processing', 'completed']);
const RESTORE_STATUSES = new Set(['pending', 'cancelled', 'refunded', 'failed']);

/**
 * Decide what (if anything) a status transition should do to stock.
 * Pure function — no side effects, easy to unit-test / reason about.
 */
export function resolveStockAction(fromStatus, toStatus) {
  if (fromStatus === toStatus) return null;
  if (DECREMENT_STATUSES.has(toStatus) && !DECREMENT_STATUSES.has(fromStatus)) {
    return 'decrement';
  }
  if (RESTORE_STATUSES.has(toStatus) && DECREMENT_STATUSES.has(fromStatus)) {
    return 'restore';
  }
  return null;
}

/**
 * Write one StockAdjustment audit row per product actually touched by a
 * decrement/restore result, so the change shows up in that product's
 * movement-history timeline (StockDetailDrawer) — not just as a silent
 * mutation of stock_quantity. System-generated: createdBy is null, reason
 * is order_processing / order_restocked (see stockAdjustment.model.js).
 * Best-effort — a logging failure must never block the real stock write,
 * which has already happened by the time this runs.
 */
async function logOrderStockMovement({ companyId, order, direction, result }) {
  if (!result?.regular?.length) return;
  const reason = direction === 'decrement' ? 'order_processing' : 'order_restocked';
  const now = new Date();
  const rows = result.regular.map((r) => ({
    companyId,
    productId: r.productId,
    quantityDelta: r.delta,
    reason,
    notes: `Order #${order.number || order.id}`,
    adjustedAt: now,
    createdBy: null,
  }));
  try {
    await StockAdjustment.insertMany(rows, { ordered: false });
  } catch (err) {
    logger.warn(
      `[stock] movement-history log failed for order ${order.id}: ${err.message}`,
    );
  }
}

/**
 * The single entry point every order-status-change code path should call:
 * manual edits (patchOrder), the courier status-sync cron, and order
 * creation. Resolves the correct action for the transition, applies it via
 * the existing idempotent primitives, and logs the movement for the audit
 * trail. No-ops (returns null) when the transition has no stock effect —
 * safe to call unconditionally on every status change.
 */
export async function applyStockForOrderStatusChange({
  companyId,
  order,
  fromStatus,
  toStatus,
}) {
  if (!order?.id) return null;
  const action = resolveStockAction(fromStatus, toStatus);
  if (!action) return null;

  const result =
    action === 'decrement'
      ? await decrementStockForShipment({ companyId, order })
      : await restoreStockForShipment({ companyId, order });

  // decrementStockForShipment/restoreStockForShipment are themselves
  // idempotent (marker-guarded) — `result.skipped` means the marker
  // already reflected this state (e.g. a courier ship already decremented
  // this order before the status was manually flipped to `processing`
  // too), so there's genuinely nothing new to log.
  if (result && !result.skipped) {
    await logOrderStockMovement({ companyId, order, direction: action, result });
  }
  return { action, ...result };
}
