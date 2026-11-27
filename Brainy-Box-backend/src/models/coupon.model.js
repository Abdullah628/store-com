import mongoose from 'mongoose';

// Per-company discount coupon. Eligibility reuses the EXACT audience shape
// automation.model.js defines (segments/tags/minStarRating/minLifetimeOrders/
// includeBlocked/includeDeleted) so coupon.service.js can call
// automation.service.js's matchesAudience()/audienceToMongoQuery() directly
// — no separate targeting logic to keep in sync with the automation engine's.
export const audienceSchema = new mongoose.Schema(
  {
    segments: { type: [String], default: [] },
    includeTags: { type: [String], default: [] },
    excludeTags: { type: [String], default: [] },
    minStarRating: { type: Number, default: 0, min: 0, max: 5 },
    minLifetimeOrders: { type: Number, default: 0, min: 0 },
    includeBlocked: { type: Boolean, default: false },
    includeDeleted: { type: Boolean, default: false },
  },
  { _id: false },
);

const couponSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    code: { type: String, required: true, trim: true, maxlength: 40 },
    type: {
      type: String,
      enum: ['percentage', 'fixed', 'free_shipping'],
      required: true,
    },
    // Percent (0-100) or currency amount, per `type`. Unused for
    // free_shipping — the discount there is "zero the shipping charge",
    // not a discount_total line.
    value: { type: Number, default: 0, min: 0 },
    description: { type: String, default: '', maxlength: 300 },
    internalNote: { type: String, default: '', maxlength: 500 },

    audience: { type: audienceSchema, default: () => ({}) },

    // Coupon-only eligibility rules the audience shape doesn't express.
    minOrderAmount: { type: Number, default: 0, min: 0 },
    // audience.minLifetimeOrders only expresses a MINIMUM ("loyal
    // customers only") — e-commerce also routinely needs a MAXIMUM
    // ("first order only" welcome codes), so this is a separate field.
    maxLifetimeOrders: { type: Number, default: null, min: 0 },
    // Checked against the CHECKOUT FORM's billing info at apply-time (a
    // first-time guest has no Customer row yet to check against).
    requireEmail: { type: Boolean, default: false },
    requirePhone: { type: Boolean, default: false },

    // Redemption mode — see coupons.controller.js's normaliseBody for how
    // the portal's 3-way radio (One-time / Limited / Unlimited) maps onto
    // this field. null = unlimited.
    usageLimitTotal: { type: Number, default: null, min: 1 },
    usageLimitPerCustomer: { type: Number, default: 1, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },

    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },

    // Ties a code to one specific shopper — used by the popup lead-capture
    // flow to issue a personal single-use code, but also settable by hand
    // for a manual "just for you" discount.
    assignedCustomerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
      index: true,
    },

    source: {
      type: String,
      enum: ['merchant', 'popup_lead_capture', 'automation'],
      default: 'merchant',
    },
    // Marks a coupon as eligible to be picked as a PopupCampaign's offer in
    // the portal's campaign coupon picker — no longer the sole selection
    // mechanism (a PopupCampaign references its coupon by id directly).
    isPopupOffer: { type: Boolean, default: false, index: true },
    // Only meaningful when this coupon is used by a PopupCampaign.
    // 'shared' = every claimant gets THIS SAME code (usedCount on this
    // doc IS the true redemption count). 'unique' = coupon.service.js's
    // resolveCouponForLead() clones a fresh single-use code per customer
    // (see clonedFromCouponId below) — usage then has to be aggregated
    // across the clones, since this doc's own usedCount never moves.
    popupCodeMode: { type: String, enum: ['shared', 'unique'], default: 'shared' },
    // Set only on clones minted in 'unique' mode — links a disposable
    // per-customer code back to the campaign coupon it was spawned from,
    // so the portal can report aggregate usage against the parent.
    clonedFromCouponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      default: null,
      index: true,
    },

    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

couponSchema.index({ companyId: 1, code: 1 }, { unique: true });

couponSchema.pre('save', function uppercaseCode(next) {
  if (this.code) this.code = this.code.trim().toUpperCase();
  next();
});

couponSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const Coupon = mongoose.models.Coupon || mongoose.model('Coupon', couponSchema);
