import mongoose from 'mongoose';

// Audit/join row — one per successful coupon use. Exists separately from
// Coupon.usedCount (a denormalized counter for cheap reads) so "how many
// times has X been used, by whom, on which orders" is queryable without
// scanning MirrorOrder. The unique (companyId, orderId) index is the real
// enforcement point that guarantees an order can never be double-counted
// against a coupon's usage even if redeemCoupon() is ever called twice for
// the same order (e.g. a retried request).
const couponRedemptionSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    orderId: { type: String, required: true },
    discountAmount: { type: Number, default: 0 },
    // Denormalized at redemption time (not looked up live) so the
    // redemption list/summary stays accurate and cheap to read even if the
    // order is later archived/deleted — same rationale as other
    // denormalized snapshots in this codebase (e.g. MirrorOrder's own
    // Pathao fields).
    orderNumber: { type: String, default: '' },
    orderTotal: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

couponRedemptionSchema.index({ companyId: 1, orderId: 1 }, { unique: true });
couponRedemptionSchema.index({ couponId: 1, customerId: 1 });
couponRedemptionSchema.index({ couponId: 1, createdAt: -1 });

couponRedemptionSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const CouponRedemption =
  mongoose.models.CouponRedemption ||
  mongoose.model('CouponRedemption', couponRedemptionSchema);
