import mongoose from 'mongoose';

// Reason codes for a manual stock adjustment. Drives a UI picker and
// the per-product movement timeline. Add a new code here when the
// operator needs to track a new kind of physical-vs-recorded
// discrepancy.
export const STOCK_ADJUSTMENT_REASONS = [
  'damaged', // broken in handling / DOA from supplier
  'lost', // unaccounted disappearance (not theft)
  'theft', // confirmed theft
  'found', // unit located that wasn't on the books
  'count_correction', // monthly stocktake variance, +/-
  'return_to_supplier', // sent back to vendor (RTV)
  'customer_return', // accepted back from customer (RMA)
  'transfer_in', // moved in from another location
  'transfer_out', // moved out to another location
  // System-generated (createdBy: null) — logged automatically by an order
  // status transition, not typed in by an operator. See
  // stockManagement.service.js#applyStockForOrderStatusChange.
  'order_processing', // order entered processing/completed — stock taken
  'order_restocked', // order moved back to pending, or cancelled/refunded/failed — stock returned
  'other', // catch-all; notes field becomes mandatory in UI
];

const stockAdjustmentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    productId: { type: Number, required: true, index: true },
    variationId: { type: Number, default: null },
    // Signed delta. Negative = stock decreased (damaged, lost, theft,
    // return_to_supplier, transfer_out). Positive = stock increased
    // (found, customer_return, transfer_in). Zero is rejected at the
    // controller layer — a no-op adjustment is meaningless.
    quantityDelta: { type: Number, required: true },
    reason: {
      type: String,
      enum: STOCK_ADJUSTMENT_REASONS,
      required: true,
    },
    notes: { type: String, default: '' },
    adjustedAt: { type: Date, required: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

stockAdjustmentSchema.index({
  companyId: 1,
  productId: 1,
  adjustedAt: -1,
});

stockAdjustmentSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const StockAdjustment = mongoose.model(
  'StockAdjustment',
  stockAdjustmentSchema,
);
