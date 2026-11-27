import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { getActiveCompanyId } from '../../utils/tenantContext.js';
import { enqueue, writebackActive } from './writeback.service.js';
import { updateProduct, pingWoo } from '../woo.service.js';
import { logger } from '../../utils/logger.js';

// DB-first STOCK writes.
//
// Stock is the correctness-critical path: quantities must be authoritative in
// OUR DB so we never oversell while Woo lags. setStockDbFirst writes the
// MirrorProduct's stock fields FIRST, then pushes the same values to Woo now
// (if reachable) or queues them. Coalesced per product so a burst of stock
// changes collapses to one Woo push of the final quantity.
//
// When writeback isn't active for the tenant, falls back to a direct Woo
// updateProduct (legacy behavior).

/**
 * Set a product's absolute stock in our DB first, then sync to Woo.
 * @param {number} productId  Woo product id
 * @param {object} stock  { stock_quantity, stock_status, manage_stock? }
 * @param {object} [opts] { source }
 * @returns {Promise<{productId:number, stock_quantity:number, stock_status:string}>}
 */
export async function setStockDbFirst(productId, stock, { source = '' } = {}) {
  const wooId = Number(productId);
  const body = {
    manage_stock: stock.manage_stock !== false,
    stock_quantity: Number(stock.stock_quantity),
    stock_status:
      stock.stock_status ||
      (Number(stock.stock_quantity) > 0 ? 'instock' : 'outofstock'),
  };

  if (!writebackActive()) {
    await updateProduct(wooId, body);
    return { productId: wooId, ...body };
  }

  const companyId = getActiveCompanyId();

  // 1) Write our DB first + mark dirty so the read-sync can't revert it.
  const doc = await MirrorProduct.findOne({ companyId, wooId });
  if (doc) {
    doc.stock_quantity = body.stock_quantity;
    doc.stock_status = body.stock_status;
    doc.manage_stock = body.manage_stock;
    doc.pendingWriteback = true;
    await doc.save();
  } else {
    // Not mirrored yet — still enqueue so Woo gets the change; the read-sync
    // will materialise the doc later.
    logger.warn(
      `[stockWrite] product ${wooId} not in mirror; queuing stock push anyway`,
    );
  }

  // 2) Push now if Woo is up, else queue (coalesced per product).
  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    try {
      await updateProduct(wooId, body);
      if (doc) {
        doc.pendingWriteback = false;
        doc.lastSyncedAt = new Date();
        await doc.save();
      }
      return { productId: wooId, ...body };
    } catch (err) {
      logger.warn(
        `[stockWrite] Woo stock push failed after ping OK; queuing: ${err.message}`,
      );
    }
  }

  await enqueue({
    entity: 'stock',
    op: 'update',
    wooId,
    localRef: doc ? String(doc._id) : '',
    payload: body,
    dedupeKey: `product:${wooId}:stock`,
    source: source || 'stock-update',
  });

  return { productId: wooId, ...body };
}

/**
 * Adjust a product's stock by a delta (DB-first). Reads the current mirror
 * quantity, applies the delta, writes back. Returns null when the product
 * isn't stock-managed (parity with the old adjustWcStock).
 */
export async function adjustStockDbFirst(productId, delta, { source = '' } = {}) {
  const wooId = Number(productId);
  if (!wooId || !delta) return null;

  const companyId = getActiveCompanyId();
  const doc = writebackActive()
    ? await MirrorProduct.findOne({ companyId, wooId })
    : null;

  // Determine current quantity. Prefer the mirror doc (authoritative in
  // DB-first mode); otherwise fall back to a live read.
  let manageStock;
  let previous;
  if (doc) {
    manageStock = doc.manage_stock;
    previous = typeof doc.stock_quantity === 'number' ? doc.stock_quantity : 0;
  } else {
    const { fetchProduct } = await import('../woo.service.js');
    const product = await fetchProduct(wooId);
    if (!product?.id) return null;
    manageStock = product.manage_stock;
    previous =
      typeof product.stock_quantity === 'number' ? product.stock_quantity : 0;
  }

  if (!manageStock) {
    logger.info(`[stockWrite] product ${wooId} manage_stock=false — skipping`);
    return null;
  }

  const next = Math.max(0, previous + delta);
  await setStockDbFirst(
    wooId,
    { stock_quantity: next, stock_status: next > 0 ? 'instock' : 'outofstock' },
    { source: source || 'stock-adjust' },
  );
  return { productId: wooId, from: previous, to: next, delta };
}
