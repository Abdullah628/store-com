import mongoose from 'mongoose';

// A shopper's cart snapshot, synced from the storefront's client-side cart
// (storefront/lib/cart.tsx) so the portal can see live/abandoned cart
// activity. Keyed by an anonymous per-browser sessionId (the same
// `bb-visitor-id` clientApi.ts's getVisitorId() already generates) — NOT
// by customerId, since most carts start out fully anonymous. `customerId`/
// `identity` get filled in once the shopper is identified, either via the
// lead-capture popup (see leadCapture.controller.js) or by placing an
// order under this same session.
const cartLineSchema = new mongoose.Schema(
  {
    productId: Number,
    variantId: { type: Number, default: 0 },
    slug: String,
    name: String,
    imageSrc: { type: String, default: '' },
    unitPrice: Number,
    variantLabel: { type: String, default: '' },
    category: { type: String, default: '' },
    qty: Number,
  },
  { _id: false },
);

const cartSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    sessionId: { type: String, required: true },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
      index: true,
    },
    // Best-known contact snapshot — may predate a real Customer row (e.g.
    // captured by the popup before the first order ever completes).
    identity: {
      fullName: { type: String, default: '' },
      email: { type: String, default: '' },
      phone: { type: String, default: '' },
    },
    lines: { type: [cartLineSchema], default: [] },
    // Denormalized for cheap list/sort queries without recomputing from
    // lines on every read.
    subtotal: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ['active', 'abandoned', 'ordered'],
      default: 'active',
      index: true,
    },
    lastActiveAt: { type: Date, default: Date.now, index: true },
    // Manual follow-ups sent from the portal's Carts page. Distinct from
    // reminderCount/lastReminderAt, which the cart_abandoned AUTOMATION
    // owns — mixing them would make "did a human reach out?" unanswerable.
    followUps: {
      type: [
        new mongoose.Schema(
          {
            channel: { type: String, enum: ['email', 'whatsapp'], required: true },
            at: { type: Date, default: Date.now },
            byUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
            byName: { type: String, default: '' },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    // Denormalised from followUps so the Carts list can sort and render
    // "last contacted" without unwinding the array on every row.
    lastFollowUpAt: { type: Date, default: null },
    lastFollowUpChannel: { type: String, default: '' },
    reminderCount: { type: Number, default: 0 },
    lastReminderAt: { type: Date, default: null },
    convertedOrderId: { type: String, default: '' },
    convertedAt: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

cartSchema.index({ companyId: 1, sessionId: 1 }, { unique: true });
cartSchema.index({ companyId: 1, status: 1, lastActiveAt: -1 });

cartSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const Cart = mongoose.models.Cart || mongoose.model('Cart', cartSchema);
