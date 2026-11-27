import mongoose from 'mongoose';

// Per-company custom workflow status (e.g. "Packed", "Verified", "Ready").
// Distinct from WooCommerce's order status (pending/processing/completed)
// and from Pathao's delivery status — this is the merchant's internal
// stage for their own ops.
const orderStatusSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    // Tailwind colour name we map to in the UI: indigo / emerald / amber /
    // rose / sky / slate / teal / fuchsia. Free-form string so the FE can
    // expand the palette without a backend migration.
    color: { type: String, default: 'slate' },
    sortOrder: { type: Number, default: 0 },
    // If true, newly observed orders without an explicit portal status
    // implicitly resolve to this one.
    isDefault: { type: Boolean, default: false },
    // Optional link to the WooCommerce order lifecycle. When set, picking
    // this portal status ALSO drives the WC status transition (and
    // therefore stock decrement/restore + the product movement-history
    // log — see stockManagement.service.js#applyStockForOrderStatusChange).
    // Blank means this status is purely cosmetic/internal, no stock effect.
    // e.g. a "Packed" status mapped to 'processing' takes stock off the
    // shelf the moment the operator picks it from this list, even though
    // they never touched the separate WC status dropdown.
    mapsToWcStatus: {
      type: String,
      enum: ['', 'pending', 'processing', 'on-hold', 'completed', 'cancelled', 'refunded', 'failed'],
      default: '',
    },
  },
  { timestamps: true },
);

orderStatusSchema.index({ companyId: 1, sortOrder: 1 });

orderStatusSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const OrderStatus = mongoose.model('OrderStatus', orderStatusSchema);
