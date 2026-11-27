import mongoose from 'mongoose';

// Local mirror of a Pathao consignment (delivery). One doc per
// (companyId, consignmentId). `merchantOrderId` is the WC order
// number used to join back to MirrorOrder. The embedded `events`
// array is an append-only delivery timeline (from Pathao timeline
// API + webhooks).
const eventSchema = new mongoose.Schema(
  {
    at: Date,
    status: String,
    description: String,
    location: String,
    courierName: String,
    source: { type: String, default: 'sync' }, // sync|timeline|webhook|csv
  },
  { _id: false },
);

const mirrorConsignmentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    consignmentId: { type: String, required: true },
    merchantOrderId: { type: String, default: '', index: true },

    orderStatus: String,
    paymentStatus: String,

    orderAmount: Number,
    deliveryFee: Number,
    codFee: Number,
    totalFee: Number,
    discount: Number,
    collectedAmount: Number,
    collectableAmount: Number,

    recipient: { type: mongoose.Schema.Types.Mixed, default: {} },
    itemType: String,
    quantity: Number,
    weight: Number,
    itemDescription: String,
    storeId: String,
    deliveryType: String,
    orderType: String,

    orderCreatedAt: Date,
    statusUpdatedAt: Date,

    events: { type: [eventSchema], default: [] },
    localPodPath: { type: String, default: '' },

    raw: { type: mongoose.Schema.Types.Mixed, default: null },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mirrorConsignmentSchema.index(
  { companyId: 1, consignmentId: 1 },
  { unique: true },
);

export const MirrorConsignment =
  mongoose.models.MirrorConsignment ||
  mongoose.model('MirrorConsignment', mirrorConsignmentSchema);
