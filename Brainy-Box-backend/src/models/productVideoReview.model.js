import mongoose from 'mongoose';

// Per-product video feedbacks. Stored independently of WooCommerce
// because WC has no native video review surface. Each row is one
// short vertical video (typically a TikTok / Instagram-style
// portrait clip) that the merchant has either uploaded themselves
// or accepted from a customer submission.
//
// The (companyId, wooProductId) index lets us list / count by
// product fast. status drives moderation — only `approved` rows
// reach the public storefront.
const productVideoReviewSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    wooProductId: { type: Number, required: true, index: true },
    productSlug: { type: String, default: '' },

    // Display fields shown on the storefront card.
    title: { type: String, default: '', maxlength: 120 },
    reviewer: { type: String, default: '', maxlength: 80 },

    // Video source — we accept either:
    //   · a direct .mp4 URL (CDN-hosted, easy)
    //   · or a hosted-platform URL (YouTube/Vimeo/TikTok) — storefront
    //     embeds via an iframe.
    // posterUrl is the still frame shown before play.
    videoUrl: { type: String, required: true, maxlength: 600 },
    posterUrl: { type: String, default: '' },
    durationSeconds: { type: Number, default: 0 },

    rating: { type: Number, default: 0, min: 0, max: 5 },

    // Moderation. Defaults to `pending` so user submissions don't
    // appear on the storefront until reviewed; merchant uploads
    // through the portal default to `approved` (the controller sets
    // that explicitly).
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },

    // Submitted-by identity. Email is kept private (we don't surface
    // it on the public endpoint), used for support / dedupe.
    submitterEmail: { type: String, default: '' },
  },
  { timestamps: true },
);

productVideoReviewSchema.index({ companyId: 1, wooProductId: 1, status: 1 });

export const ProductVideoReview =
  mongoose.models.ProductVideoReview ||
  mongoose.model('ProductVideoReview', productVideoReviewSchema);
