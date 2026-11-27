import { ProductPackage } from '../models/productPackage.model.js';
import { fetchProduct } from './woo.service.js';
import { setStockDbFirst } from './writeback/stockWrite.service.js';
import { invalidate } from '../utils/cache.js';
import { logger } from '../utils/logger.js';

// ─── Stock math ────────────────────────────────────────────────────────
/**
 * Compute the package's available stock from live component stocks.
 * Formula: MIN( floor(component_stock / quantityPerPackage) ) across all
 * components. Returns 0 if any component is missing, can't be fetched,
 * or has zero stock — i.e. the rule "if anything is out, the package is out".
 *
 * Returns:
 *   { stock, perComponent: [{ productId, name, available, allows }], reason? }
 */
export async function computePackageStock(pkg) {
  if (!pkg?.components?.length) {
    return { stock: 0, perComponent: [], reason: 'no components' };
  }
  const perComponent = [];
  let minAllowed = Infinity;
  for (const c of pkg.components) {
    let product;
    try {
      product = await fetchProduct(c.productId);
    } catch (e) {
      perComponent.push({
        productId: c.productId,
        name: c.name,
        available: 0,
        allows: 0,
        error: e.message,
      });
      minAllowed = 0;
      continue;
    }
    const stock =
      typeof product?.stock_quantity === 'number'
        ? product.stock_quantity
        : 0;
    const qpp = Math.max(1, Number(c.quantityPerPackage) || 1);
    const allows = Math.floor(stock / qpp);
    perComponent.push({
      productId: c.productId,
      name: c.name || product?.name || `Product #${c.productId}`,
      available: stock,
      quantityPerPackage: qpp,
      allows,
    });
    if (allows < minAllowed) minAllowed = allows;
  }
  return {
    stock: minAllowed === Infinity ? 0 : Math.max(0, minAllowed),
    perComponent,
  };
}

/**
 * Compute → write to WC → save the snapshot back on the package doc.
 * The single source of truth for the package's WC stock_quantity.
 *
 * Returns { stock, perComponent, wcPushed }.
 */
export async function recomputePackageStock(pkg) {
  const computed = await computePackageStock(pkg);
  let wcPushed = false;
  try {
    await setStockDbFirst(
      pkg.packageProductId,
      {
        stock_quantity: computed.stock,
        stock_status: computed.stock > 0 ? 'instock' : 'outofstock',
      },
      { source: 'package-recompute' },
    );
    wcPushed = true;
  } catch (e) {
    logger.warn(
      `[package] failed to push stock to WC for ${pkg.packageProductId}: ${e.message}`,
    );
  }
  pkg.lastComputedStock = computed.stock;
  pkg.lastComputedAt = new Date();
  await pkg.save();
  // The products list cache reads stock — bust it so the next page load
  // shows the new value.
  await invalidate('products:');
  return { ...computed, wcPushed };
}

// ─── Component-side bumps ──────────────────────────────────────────────
/**
 * Decrement every component's WC stock when N units of the package are
 * sold. Idempotent on the order id — if the same orderId has already
 * been decremented for this package, this is a no-op.
 *
 * Returns true if a decrement actually happened.
 */
export async function decrementComponentsForPackageOrder({
  pkg,
  orderId,
  units,
}) {
  if (!units || units <= 0) return false;
  if (pkg.decremented.some((d) => d.orderId === orderId)) {
    logger.info(
      `[package] order ${orderId} already decremented for package ${pkg.packageProductId} — skipping`,
    );
    return false;
  }
  for (const c of pkg.components) {
    const qpp = Math.max(1, Number(c.quantityPerPackage) || 1);
    const delta = qpp * units;
    try {
      const product = await fetchProduct(c.productId);
      const before =
        typeof product?.stock_quantity === 'number'
          ? product.stock_quantity
          : 0;
      const after = Math.max(0, before - delta);
      await setStockDbFirst(
        c.productId,
        { stock_quantity: after, stock_status: after > 0 ? 'instock' : 'outofstock' },
        { source: 'package-component-decrement' },
      );
      logger.info(
        `[package] decremented component ${c.productId} (${c.name}): ${before} → ${after} (sold ${delta} for pkg ${pkg.packageProductId} order ${orderId})`,
      );
    } catch (e) {
      logger.warn(
        `[package] failed to decrement component ${c.productId}: ${e.message}`,
      );
    }
  }
  pkg.decremented.push({ orderId, units, at: new Date() });
  await pkg.save();
  return true;
}

/**
 * Reverse of decrement — restore every component's WC stock when an
 * order containing the package is cancelled / refunded. Only restores
 * if we have a matching `decremented` record (so we never grant stock
 * that wasn't actually deducted).
 *
 * Returns true if a restore actually happened.
 */
export async function incrementComponentsForPackageOrder({
  pkg,
  orderId,
}) {
  const idx = pkg.decremented.findIndex((d) => d.orderId === orderId);
  if (idx === -1) {
    logger.info(
      `[package] order ${orderId} not on decremented list for pkg ${pkg.packageProductId} — nothing to restore`,
    );
    return false;
  }
  const { units } = pkg.decremented[idx];
  for (const c of pkg.components) {
    const qpp = Math.max(1, Number(c.quantityPerPackage) || 1);
    const delta = qpp * units;
    try {
      const product = await fetchProduct(c.productId);
      const before =
        typeof product?.stock_quantity === 'number'
          ? product.stock_quantity
          : 0;
      const after = before + delta;
      await setStockDbFirst(
        c.productId,
        { stock_quantity: after, stock_status: after > 0 ? 'instock' : 'outofstock' },
        { source: 'package-component-restore' },
      );
      logger.info(
        `[package] restored component ${c.productId} (${c.name}): ${before} → ${after} (cancelled/refunded ${delta} for pkg ${pkg.packageProductId} order ${orderId})`,
      );
    } catch (e) {
      logger.warn(
        `[package] failed to restore component ${c.productId}: ${e.message}`,
      );
    }
  }
  pkg.decremented.splice(idx, 1);
  await pkg.save();
  return true;
}

// ─── Cross-cutting helpers ─────────────────────────────────────────────
/**
 * Find every package in the company that includes the given component
 * product. Used by the order + cost-lot hooks: after a component's
 * stock changes for any reason, every dependent package needs a fresh
 * MIN-of-components recompute.
 */
export async function findPackagesByComponent(companyId, componentProductId) {
  return ProductPackage.find({
    companyId,
    'components.productId': Number(componentProductId),
  });
}

/**
 * Convenience: given an order's line_items, recompute every package
 * whose product_id appears as a component on any of them. Used by the
 * cost-lot flow ("a lot was added for product X — refresh packages
 * that include X").
 */
export async function recomputePackagesForComponent(
  companyId,
  componentProductId,
) {
  const packages = await findPackagesByComponent(
    companyId,
    componentProductId,
  );
  for (const pkg of packages) {
    await recomputePackageStock(pkg);
  }
  return { recomputed: packages.length };
}

/**
 * Given an order's line_items, handle every line that maps to a
 * package: decrement (or increment) components + recompute the
 * package's own stock. `direction` is 'decrement' or 'increment'.
 *
 * Idempotent via the decremented ledger on each ProductPackage.
 */
export async function handlePackageOrder({
  companyId,
  order,
  direction = 'decrement',
}) {
  if (!order?.line_items?.length) return { handled: 0 };
  let handled = 0;
  for (const item of order.line_items) {
    if (!item.product_id) continue;
    const pkg = await ProductPackage.findOne({
      companyId,
      packageProductId: Number(item.product_id),
    });
    if (!pkg) continue;
    const units = Math.max(1, Number(item.quantity) || 1);
    if (direction === 'decrement') {
      await decrementComponentsForPackageOrder({
        pkg,
        orderId: order.id,
        units,
      });
    } else {
      await incrementComponentsForPackageOrder({
        pkg,
        orderId: order.id,
      });
    }
    // The package's stock now equals MIN(new component stocks). Push it
    // back to WC so the storefront reflects the truth immediately.
    await recomputePackageStock(pkg);
    handled += 1;
  }
  return { handled };
}
