import mongoose from 'mongoose';

// Local mirror of a WooCommerce product review. Field names match the
// WC REST shape so fetchReviewsForProduct can resolve from the DB.
const mirrorReviewSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    wooId: { type: Number, required: true },
    product_id: { type: Number, index: true },
    reviewer: String,
    rating: { type: Number, default: 0 },
    review: String, // HTML content
    date_created_gmt: String,
    verified: { type: Boolean, default: false },
    reviewer_avatar_urls: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, default: 'approved' },
    isDeleted: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

mirrorReviewSchema.index({ companyId: 1, wooId: 1 }, { unique: true });
mirrorReviewSchema.index({ companyId: 1, product_id: 1, status: 1 });

export const MirrorReview =
  mongoose.models.MirrorReview ||
  mongoose.model('MirrorReview', mirrorReviewSchema);
