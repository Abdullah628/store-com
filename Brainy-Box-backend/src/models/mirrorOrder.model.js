import mongoose from 'mongoose';

// Local mirror of a WooCommerce order. Field names match the WC REST
// shape; `meta_data` is preserved verbatim so the Pathao meta-key
// extractors (readPathaoConsignmentId, etc.) keep working unchanged.
//
// `billingPhoneKey` is a normalized phone (digits only, last 11) used
// by customer.service-style grouping. `pathaoConsignmentId` is
// denormalized at sync time for fast joins to MirrorConsignment.
const mirrorOrderSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // Woo order id. NOT required: a DB-first order placed while Woo is
    // offline is created here first with wooId=null, then the write-back
    // worker creates it in Woo and back-fills the id.
    wooId: { type: Number, default: null },
    // Sequential local order number for orders born in our DB before they
    // exist in Woo (storefront checkout). Format: "L<n>" (e.g. L14007),
    // continuing the legacy WooCommerce numbering via an atomic counter.
    // Uniqueness + lookup handled by the compound partial index below.
    localId: { type: String, default: '' },
    number: String,
    status: { type: String, index: true },
    currency: String,
    total: String,

    date_created_gmt: String,
    date_modified_gmt: String,

    billing: { type: mongoose.Schema.Types.Mixed, default: {} },
    shipping: { type: mongoose.Schema.Types.Mixed, default: {} },
    billingPhoneKey: { type: String, default: '', index: true },

    line_items: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // The delivery charge. WooCommerce keeps it in `shipping_lines[]` (each
    // with its own total) and the roll-up `shipping_total`. Both were being
    // dropped by the mirror before — which is why the shipping charge went
    // missing on the invoice, order emails, and the order modal after
    // cutover. Store them verbatim so those all keep working off the mirror.
    shipping_lines: { type: [mongoose.Schema.Types.Mixed], default: [] },
    shipping_total: { type: String, default: '' },
    // Coupon discount applied to this order (see coupon.service.js).
    // Deliberately NOT re-hydrated from Woo's response in
    // hydrateOrderFromWc — we represent it to WooCommerce as a negative
    // fee_lines entry rather than a native coupon object, so there's no
    // corresponding WC field to sync back from; we stay the source of
    // truth for these two even after a live sync.
    discount_total: { type: String, default: '' },
    coupon_code: { type: String, default: '' },
    // Fee lines — including the NEGATIVE line our checkout uses to pass a
    // discount to WooCommerce. Not declared before, so Mongoose's strict
    // mode silently dropped it on every save, and an order whose discount
    // lived only there lost it entirely. orderBreakdown() reads it as a
    // fallback when discount_total is empty.
    fee_lines: { type: [mongoose.Schema.Types.Mixed], default: [] },
    coupon_lines: { type: [mongoose.Schema.Types.Mixed], default: [] },
    meta_data: { type: [mongoose.Schema.Types.Mixed], default: [] },

    // Denormalized Pathao linkage + portal flags. DEPRECATED but still
    // populated on every Pathao shipment for back-compat with readers that
    // haven't migrated to `_courier` yet (mirrorReadPathao joins,
    // dashboard stats). New code should prefer `_courier`.
    pathaoConsignmentId: { type: String, default: '' },
    pathaoStatus: { type: String, default: '' },

    // Normalized, courier-agnostic shipment data — populated for every new
    // shipment (Pathao or Steadfast) created through our own ship flow.
    // Historical Pathao orders shipped before this field existed only have
    // `pathaoConsignmentId` set; readers of `_courier` should fall back to
    // `order._courier?.consignmentId || order.pathaoConsignmentId`.
    _courier: {
      type: new mongoose.Schema(
        {
          provider: { type: String, enum: ['pathao', 'steadfast', ''], default: '' },
          consignmentId: { type: String, default: '' },
          status: { type: String, default: '' },
          fee: { type: Number, default: null },
          trackingUrl: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: () => ({}),
    },

    archived: { type: Boolean, default: false },
    createdVia: String,

    isDeleted: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: Date.now },

    // DB-first conflict guard ("our DB wins"). While true the read-sync
    // (Woo → DB) skips this doc so an older Woo value can't overwrite a
    // newer local change. Cleared by the write-back worker once the doc's
    // queued changes are all pushed to Woo.
    pendingWriteback: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// wooId is unique but may be null for not-yet-pushed local orders — a
// partial index keeps the uniqueness guarantee only for real Woo ids
// (multiple nulls would otherwise collide under a plain unique index).
mirrorOrderSchema.index(
  { companyId: 1, wooId: 1 },
  { unique: true, partialFilterExpression: { wooId: { $type: 'number' } } },
);
// Local order numbers (L-…) must be unique per company. Partial so it only
// applies to real local orders — Woo-synced orders have an empty localId and
// would otherwise all collide on "". This is the DB-level guarantee behind
// generateUniqueLocalId in orderWrite.service.js.
mirrorOrderSchema.index(
  { companyId: 1, localId: 1 },
  {
    unique: true,
    partialFilterExpression: { localId: { $type: 'string', $gt: '' } },
  },
);
mirrorOrderSchema.index({ companyId: 1, date_created_gmt: -1 });
mirrorOrderSchema.index({ companyId: 1, pathaoConsignmentId: 1 });
mirrorOrderSchema.index({ companyId: 1, '_courier.consignmentId': 1 });

export const MirrorOrder =
  mongoose.models.MirrorOrder ||
  mongoose.model('MirrorOrder', mirrorOrderSchema);
