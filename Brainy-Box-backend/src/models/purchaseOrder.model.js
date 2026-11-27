import mongoose from 'mongoose';

// State machine:
//   draft     — manager is editing
//   pending   — submitted, awaiting owner approval
//   approved  — owner approved; ready to receive
//   receiving — partial receive recorded; further qty expected
//   closed    — fully received (with or without refund for shortage)
//   rejected  — owner rejected; manager may revise into a new PO
const STATUS = ['draft', 'pending', 'approved', 'receiving', 'closed', 'rejected'];

// Tracking stage — separate from the approval state machine above. Lets
// the operator track WHERE the parcel is after the PO has been approved
// (and the order placed with the vendor). Mostly informational; auto-
// promoted from `pending` → `ordered` once the order date arrives.
const TRACKING_STAGES = [
  'pending',       // no order placed yet (default)
  'ordered',       // order placed with the vendor
  'shipping',      // in transit
  'on_warehouse',  // arrived at the warehouse, awaiting receive
  'delivered',     // received into inventory
];
export const PO_TRACKING_STAGES = TRACKING_STAGES;

const itemSchema = new mongoose.Schema(
  {
    productId: { type: Number, required: true },
    variationId: { type: Number, default: null },
    productName: { type: String, default: '' },
    productSku: { type: String, default: '' },
    productImage: { type: String, default: '' },
    // Per-unit weight in the same unit WooCommerce uses (typically kg).
    // Cached at PO creation time so the receive flow can allocate
    // PO-level shipping across line items by weight share — without
    // having to make N WooCommerce API calls at receive time. 0 (or
    // missing on any line) → receive falls back to quantity-share
    // allocation so we never divide by zero.
    productWeight: { type: Number, default: 0, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
    quantityReceived: { type: Number, default: 0, min: 0 },
    unitCost: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: true },
);

const documentSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true }, // disk filename
    originalName: { type: String, default: '' },
    mime: { type: String, default: '' },
    size: { type: Number, default: 0 },
    uploadedAt: { type: Date, default: Date.now },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // 'manual' = uploaded by a user; 'approval_certificate' = auto-generated
    // PDF stamped on approval (with the owner's signature embedded).
    kind: {
      type: String,
      enum: ['manual', 'approval_certificate'],
      default: 'manual',
    },
  },
  { _id: true },
);

const refundSchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    amount: { type: Number, required: true, min: 0 },
    items: [
      {
        productId: Number,
        variationId: { type: Number, default: null },
        shortQty: Number,
        lineRefund: Number,
      },
    ],
    requestedAt: { type: Date, default: Date.now },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedAt: { type: Date, default: null },
    decidedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    rejectionReason: { type: String, default: '' },
  },
  { _id: false },
);

const purchaseOrderSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    poNumber: { type: String, required: true, index: true },
    vendorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Vendor',
      default: null,
    },
    vendorName: { type: String, default: '' }, // snapshot for history

    status: { type: String, enum: STATUS, default: 'draft', index: true },

    items: { type: [itemSchema], default: [] },
    subtotal: { type: Number, default: 0 },
    shippingCost: { type: Number, default: 0 },
    // Vendor discount on this PO. Stored as the absolute amount (৳)
    // even when the operator typed a percentage in the UI — there's
    // exactly one source of truth so re-renders, server-side recalcs,
    // and the receive-time per-unit deduction can't disagree. The
    // amount is allocated across line items at receive time the same
    // way shipping is (weight-share → qty-share fallback) and
    // SUBTRACTED from each lot's landed unit cost.
    discountAmount: { type: Number, default: 0, min: 0 },
    total: { type: Number, default: 0 },

    // ─── Payment status ──────────────────────────────────────────
    // What portion of the PO has actually left the merchant's bank.
    // Drives the in-transit calculation: only money the merchant has
    // ALREADY paid is locked up in the supply chain (the rest is
    // still sitting in cash, available for other use).
    //
    //   full_paid    → entire PO total is in-transit cash (default;
    //                   matches the pre-feature behaviour)
    //   partial_paid → only `partialPaidAmount` is in-transit
    //   not_paid     → nothing is in-transit yet
    paymentStatus: {
      type: String,
      enum: ['full_paid', 'partial_paid', 'not_paid'],
      default: 'full_paid',
      index: true,
    },
    // Only meaningful when paymentStatus === 'partial_paid'. Clamped
    // to [0, total] at controller time so a partial payment never
    // claims more than the PO itself.
    partialPaidAmount: { type: Number, default: 0, min: 0 },

    notes: { type: String, default: '' },
    documents: { type: [documentSchema], default: [] },

    submittedAt: { type: Date, default: null },
    submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approvalSignature: { type: String, default: '' }, // typed name OR data URL
    approvalSignatureType: {
      type: String,
      enum: ['typed', 'drawn', null],
      default: null,
    },

    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    rejectionReason: { type: String, default: '' },

    receivedAt: { type: Date, default: null },
    receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // Tracking — when the order will be / was placed with the vendor, when
    // the goods are expected, and the current parcel stage. All optional.
    orderDate: { type: Date, default: null },
    expectedArrivalDate: { type: Date, default: null },
    trackingStage: {
      type: String,
      enum: TRACKING_STAGES,
      default: 'pending',
      index: true,
    },
    // Cron / auto-advance audit — last time the stage was auto-flipped
    // based on orderDate. Stops the cron from re-doing the same work.
    trackingAutoAdvancedAt: { type: Date, default: null },

    refund: { type: refundSchema, default: null },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

purchaseOrderSchema.index({ companyId: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ companyId: 1, status: 1, createdAt: -1 });

purchaseOrderSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const PurchaseOrder = mongoose.model(
  'PurchaseOrder',
  purchaseOrderSchema,
);
