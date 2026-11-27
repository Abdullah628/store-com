import mongoose from 'mongoose';

// One row per (company, WooCommerce order). Maps a Woo order id to the
// merchant's internal portal status. Existence of this row IS the order's
// portal status; missing rows fall back to the company's `isDefault`
// OrderStatus.
const portalOrderStatusSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
    },
    orderId: { type: Number, required: true },
    statusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrderStatus',
      required: true,
    },
    // Audit log so the user can see how a status moved over time.
    history: [
      {
        statusId: { type: mongoose.Schema.Types.ObjectId, ref: 'OrderStatus' },
        at: { type: Date, default: Date.now },
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      },
    ],
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

portalOrderStatusSchema.index(
  { companyId: 1, orderId: 1 },
  { unique: true },
);

portalOrderStatusSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const PortalOrderStatus = mongoose.model(
  'PortalOrderStatus',
  portalOrderStatusSchema,
);
