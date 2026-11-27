import mongoose from 'mongoose';

// A "package" / "group" product is a single WooCommerce product (with one
// name, image, price) whose stock is derived from a set of component
// products. The package product itself lives in WC as a normal simple
// product; this collection just records which components back it.
//
// Stock rule:  package.available = MIN( floor(component_i.stock / qty_i) )
// Order rule:  buying N packages → component_i.stock -= N * qty_i
// Cancel rule: cancelling N packages → component_i.stock += N * qty_i
//
// The package's WC stock_quantity is overwritten by recomputePackageStock()
// after every event that could shift it.

const componentSchema = new mongoose.Schema(
  {
    productId: { type: Number, required: true },
    // Variation support is intentionally limited for v1 — only the parent
    // product's stock is touched. variationId is kept for future use.
    variationId: { type: Number, default: null },
    quantityPerPackage: { type: Number, default: 1, min: 1 },
    // Snapshots kept so the package detail UI can render without an extra
    // round-trip to the products endpoint. Refreshed on every save.
    name: { type: String, default: '' },
    sku: { type: String, default: '' },
    image: { type: String, default: '' },
  },
  { _id: true },
);

const productPackageSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // The WC product id that customers actually order. One package per
    // WC product per company.
    packageProductId: { type: Number, required: true, index: true },
    // Snapshot of the package product itself — name/sku/image — so the
    // list view doesn't need a second fetch.
    packageName: { type: String, default: '' },
    packageSku: { type: String, default: '' },
    packageImage: { type: String, default: '' },
    components: { type: [componentSchema], default: [] },
    // Last computed package stock + the per-component stocks at that
    // moment. Used as a fast read in the UI without re-fetching from WC.
    lastComputedStock: { type: Number, default: 0 },
    lastComputedAt: { type: Date, default: null },
    // Bookkeeping so cancel/refund flows don't double-restore a component
    // if a status flips back and forth. Each entry: { orderId, units }.
    decremented: {
      type: [
        new mongoose.Schema(
          {
            orderId: { type: Number, required: true },
            units: { type: Number, required: true },
            at: { type: Date, default: Date.now },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

// One package per (companyId, packageProductId) so the upsert in the
// controller is idempotent.
productPackageSchema.index(
  { companyId: 1, packageProductId: 1 },
  { unique: true },
);
// Reverse lookup — "given a component product id, find every package
// that depends on it" — used by the cost-lot + order hooks to know
// which packages need a recompute.
productPackageSchema.index({ companyId: 1, 'components.productId': 1 });

productPackageSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const ProductPackage = mongoose.model(
  'ProductPackage',
  productPackageSchema,
);
