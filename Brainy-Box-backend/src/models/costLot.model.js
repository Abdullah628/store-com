import mongoose from 'mongoose';

const costLotSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    productId: { type: Number, required: true },
    variationId: { type: Number, default: null },
    cost: { type: Number, required: true, min: 0 },
    quantity: { type: Number, default: 0, min: 0 },
    // The transport mode (air / sea / land / other) — separate from the
    // money figure below.
    shippingMethod: {
      type: String,
      enum: ['air', 'ship', 'land', 'other', null],
      default: null,
    },
    // This entry's share of the shipment's total freight cost. For a
    // multi-product batch we distribute the batch-level shipping by
    // quantity across each row at save time, so analytics can compute
    // a true landed cost = cost + (shippingCost / quantity) per unit.
    // Always positive; informational — `cost` continues to hold the
    // operator-entered per-unit item cost.
    shippingCost: { type: Number, default: 0, min: 0 },
    notes: { type: String, default: '' },
    receivedAt: { type: Date, required: true },
    isMigrated: { type: Boolean, default: false },
    // Groups multiple per-product cost records into one logical "lot" —
    // e.g. a single shipment with 3 different products produces 3 CostLot
    // documents sharing the same batchId so the UI shows them as one lot
    // while analytics still resolves per-product cost correctly.
    batchId: { type: String, default: null, index: true },
    // When set, the batch was created by receiving a purchase order. Used
    // by the Lots page to label the grouped lot ("From PO-2026-0002").
    sourcePoId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PurchaseOrder',
      default: null,
    },
    sourcePoNumber: { type: String, default: '' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

costLotSchema.index({ companyId: 1, productId: 1, variationId: 1, receivedAt: -1 });

costLotSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const CostLot = mongoose.model('CostLot', costLotSchema);
