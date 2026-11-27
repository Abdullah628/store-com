import mongoose from 'mongoose';

// Per-company customer record. Built by aggregating WooCommerce orders on
// demand (see services/customer.service.js); manual edits layer on top.
// Identity = normalized phone number, since BrainyBox orders are mostly
// guest checkouts and the phone is the most reliable cross-order key.
const childSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    gender: {
      type: String,
      enum: ['Male', 'Female', 'Other', null],
      default: null,
    },
    dob: { type: Date, default: null },
    notes: { type: String, default: '' },
    // WC order id this child was first detected on (null when added manually).
    sourceOrderId: { type: Number, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const addressSchema = new mongoose.Schema(
  {
    first_name: String,
    last_name: String,
    address_1: String,
    address_2: String,
    city: String,
    state: String, // BD district code
    postcode: String,
    country: String,
    phone: String,
    email: String,
  },
  { _id: false },
);

const statsSchema = new mongoose.Schema(
  {
    totalOrders: { type: Number, default: 0 },
    totalSpent: { type: Number, default: 0 },
    cancelledOrders: { type: Number, default: 0 },
    completedOrders: { type: Number, default: 0 },
    refundedOrders: { type: Number, default: 0 },
    pendingOrders: { type: Number, default: 0 },
    averageOrderValue: { type: Number, default: 0 },
    firstOrderAt: { type: Date, default: null },
    lastOrderAt: { type: Date, default: null },
    cancelRate: { type: Number, default: 0 }, // 0..1
  },
  { _id: false },
);

// Tag values are intentionally free-form so the operator can invent new
// labels (e.g. "vip", "wholesale"). Auto-tags use the slugs below.
const AUTO_TAGS = [
  'repeat', // ≥2 completed orders
  'vip', // top spender
  'high_value', // AOV in top quartile
  'at_risk', // active but no order in 90 days
  'high_cancel', // cancel rate ≥ 30% across 3+ orders
  'new', // single order
];
const SEGMENTS = ['bronze', 'silver', 'gold', 'platinum'];

const customerSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    phone: { type: String, required: true, index: true },
    // Last-10-digit dedup key — derived from `phone` in a pre-save hook
    // (see below) so callers don't have to set it. This is the actual
    // identity column for matching across phone-format variants. Indexed
    // and unique-per-company so two records can never share it.
    phoneKey: { type: String, default: '', index: true },
    email: { type: String, default: '', lowercase: true, trim: true },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },

    billingAddress: { type: addressSchema, default: () => ({}) },
    shippingAddress: { type: addressSchema, default: () => ({}) },

    children: { type: [childSchema], default: [] },

    // Mixed bag of operator-applied AND auto-generated tags. Auto-tags are
    // re-applied on every stats recompute; manual tags are preserved.
    tags: { type: [String], default: [] },
    // Manual tags the operator added; we never touch this list during
    // auto-recompute, so it survives full rebuilds.
    manualTags: { type: [String], default: [] },

    stats: { type: statsSchema, default: () => ({}) },
    segment: {
      type: String,
      enum: SEGMENTS,
      default: 'bronze',
      index: true,
    },
    starRating: { type: Number, min: 0, max: 5, default: 0, index: true },

    isBlocked: { type: Boolean, default: false },
    // Soft-delete. Deleted customers won't be re-created by the auto-sync
    // hooks. To re-include them, set isDeleted=false.
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    notes: { type: String, default: '' },
    source: { type: String, default: '' }, // origin from first order

    lastSyncedAt: { type: Date, default: null },
    // Watermark used by the customer-sync cron to fire `order_placed`
    // automations for storefront orders (the portal's createOrder fires
    // directly). Stores the highest order id we've already fired for —
    // anything strictly greater triggers on the next sync. Set on first
    // discovery so existing history doesn't spam the merchant.
    lastTriggeredOrderId: { type: Number, default: 0 },
  },
  { timestamps: true },
);

customerSchema.index({ companyId: 1, phone: 1 }, { unique: true });
// Hard uniqueness on the last-10-digit dedup key. `partialFilterExpression`
// keeps the index inert for legacy rows where phoneKey hasn't been
// backfilled yet (empty string) — once the migration runs everyone has
// a key and the index enforces "one customer per real phone, regardless
// of format" forever after.
customerSchema.index(
  { companyId: 1, phoneKey: 1 },
  {
    unique: true,
    partialFilterExpression: { phoneKey: { $exists: true, $ne: '' } },
  },
);
customerSchema.index({ companyId: 1, email: 1 });
customerSchema.index({ companyId: 1, 'stats.lastOrderAt': -1 });

// Keep phoneKey in lockstep with phone — every save (insert OR update)
// re-derives the last-10-digit key from whatever's currently on `phone`.
// That way the rest of the codebase never has to remember to set it.
import { phoneKey as makePhoneKey } from '../utils/phone.js';
customerSchema.pre('save', function (next) {
  this.phoneKey = makePhoneKey(this.phone);
  next();
});

customerSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const Customer = mongoose.model('Customer', customerSchema);
export const CUSTOMER_AUTO_TAGS = AUTO_TAGS;
export const CUSTOMER_SEGMENTS = SEGMENTS;
