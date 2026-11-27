import { asyncHandler } from '../middleware/asyncHandler.js';
import { ProductPackage } from '../models/productPackage.model.js';
import { fetchProduct } from '../services/woo.service.js';
import {
  computePackageStock,
  recomputePackageStock,
} from '../services/productPackage.service.js';
import { invalidate } from '../utils/cache.js';

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

// GET /api/product-packages — list every package for the company.
export const listPackages = asyncHandler(async (req, res) => {
  const items = await ProductPackage.find({
    companyId: req.company._id,
  }).sort({ updatedAt: -1 });
  res.json({ count: items.length, items });
});

// GET /api/product-packages/:productId — one package, scoped to the
// active company.
export const getPackage = asyncHandler(async (req, res) => {
  const pkg = await ProductPackage.findOne({
    companyId: req.company._id,
    packageProductId: Number(req.params.productId),
  });
  if (!pkg) return res.status(404).json({ error: 'Not found' });
  res.json(pkg);
});

// PUT /api/product-packages/:productId — upsert components. Body:
//   { components: [{ productId, quantityPerPackage }] }
// Snapshots name / sku / image from the WC catalog so the frontend
// doesn't need to re-resolve them.
export const upsertPackage = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const packageProductId = Number(req.params.productId);
  if (!Number.isFinite(packageProductId)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }

  const rawComponents = Array.isArray(req.body?.components)
    ? req.body.components
    : [];
  if (rawComponents.length === 0) {
    return res.status(400).json({
      error: 'A package must have at least one component product',
    });
  }
  // Refuse the package referencing itself — that would lead to an
  // infinite recompute on first order.
  if (rawComponents.some((c) => Number(c.productId) === packageProductId)) {
    return res.status(400).json({
      error: 'A package cannot include itself as a component',
    });
  }

  // Snapshot the package product + each component from WC so the UI
  // can show names / images without an extra round-trip.
  let packageProduct = null;
  try {
    packageProduct = await fetchProduct(packageProductId);
  } catch {
    /* tolerated — controller endpoint will still create the row */
  }
  const components = [];
  for (const c of rawComponents) {
    const productId = Number(c.productId);
    if (!Number.isFinite(productId) || productId <= 0) continue;
    const qpp = Math.max(1, Math.floor(Number(c.quantityPerPackage) || 1));
    let prod = null;
    try {
      prod = await fetchProduct(productId);
    } catch {
      /* ignore — we still store the row */
    }
    components.push({
      productId,
      variationId: c.variationId ? Number(c.variationId) : null,
      quantityPerPackage: qpp,
      name: prod?.name || c.name || `Product #${productId}`,
      sku: prod?.sku || c.sku || '',
      image: prod?.images?.[0]?.src || c.image || '',
    });
  }

  const update = {
    companyId: req.company._id,
    packageProductId,
    packageName: packageProduct?.name || req.body?.packageName || '',
    packageSku: packageProduct?.sku || '',
    packageImage: packageProduct?.images?.[0]?.src || '',
    components,
  };

  const pkg = await ProductPackage.findOneAndUpdate(
    {
      companyId: req.company._id,
      packageProductId,
    },
    {
      $set: update,
      $setOnInsert: { createdBy: req.user._id, decremented: [] },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  // Recompute right away so the UI reflects the new MIN immediately and
  // WC gets the truth pushed.
  const computed = await recomputePackageStock(pkg);
  await invalidate('products:');
  res.status(201).json({ package: pkg, computed });
});

// DELETE /api/product-packages/:productId — unlink the package. Does
// NOT touch the underlying WC product or its components — only removes
// the bridge record so the package stops being auto-managed.
export const deletePackage = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const out = await ProductPackage.deleteOne({
    companyId: req.company._id,
    packageProductId: Number(req.params.productId),
  });
  if (out.deletedCount === 0) {
    return res.status(404).json({ error: 'Package not found' });
  }
  await invalidate('products:');
  res.json({ ok: true });
});

// POST /api/product-packages/:productId/recompute — manual recompute
// (for the operator's "Recompute now" button + the cron / hooks).
export const recomputePackage = asyncHandler(async (req, res) => {
  const pkg = await ProductPackage.findOne({
    companyId: req.company._id,
    packageProductId: Number(req.params.productId),
  });
  if (!pkg) return res.status(404).json({ error: 'Package not found' });
  const computed = await recomputePackageStock(pkg);
  res.json({ package: pkg, computed });
});

// GET /api/product-packages/:productId/preview — what the package's
// stock WOULD be if recomputed right now, without writing to WC. Used
// by the drawer's preview pane while the operator edits the component
// list (before they hit Save).
export const previewPackage = asyncHandler(async (req, res) => {
  const pkg = await ProductPackage.findOne({
    companyId: req.company._id,
    packageProductId: Number(req.params.productId),
  });
  if (!pkg) return res.status(404).json({ error: 'Package not found' });
  const computed = await computePackageStock(pkg);
  res.json({ package: pkg, computed });
});
