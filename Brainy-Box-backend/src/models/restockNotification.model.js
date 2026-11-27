import mongoose from 'mongoose';

// Back-in-stock notification requests. A guest enters their email on an
// out-of-stock product; when the product returns to stock (detected by
// the mirror sync) we email everyone waiting, then mark them notified.
const restockNotificationSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    productId: { type: Number, required: true }, // Woo product id
    productSlug: { type: String, required: true },
    productName: { type: String, default: '' },
    email: { type: String, required: true, lowercase: true, trim: true },
    notified: { type: Boolean, default: false, index: true },
    notifiedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// One pending request per (company, product, email) — re-submitting
// just refreshes the row instead of duplicating.
restockNotificationSchema.index(
  { companyId: 1, productId: 1, email: 1 },
  { unique: true },
);
restockNotificationSchema.index({ companyId: 1, productId: 1, notified: 1 });

export const RestockNotification = mongoose.model(
  'RestockNotification',
  restockNotificationSchema,
);
