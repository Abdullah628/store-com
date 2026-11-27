import mongoose from 'mongoose';

// Per-product engagement counters — how many people viewed a product and
// how many "reacted" (tapped the heart) on the storefront. Products live
// in WooCommerce, so (like productSeo / productVideoReview) we store this
// metadata ourselves, keyed by the (companyId, productId) compound key.
// `productId` is the numeric WooCommerce id, so the storefront (which
// resolves slug → product.id) and the portal drawer (which knows the WC id
// directly) both agree on the same row.
//
// Mirrors the blog engagement model (blogPost.model.js views/reactions):
//   · reactions — reaction count; `lovedBy` is the AUTHORITATIVE set of
//     hashed visitor tokens. Its size == reactions; toggling flips it.
//   · views — unique-ish view count; `viewedBy` is a ROLLING, CAPPED set of
//     hashed visitor tokens used to dedupe refreshes within the window.
//
// Visitor tokens are SHA-256 hashed before storage (no plaintext cross-
// product identifier), and both arrays are `select:false` so normal reads
// never ship them.
export const VIEWER_TOKEN_CAP = 5000;

const productEngagementSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    productId: { type: Number, required: true },
    productSlug: { type: String, default: '' },

    views: { type: Number, default: 0, min: 0 },
    reactions: { type: Number, default: 0, min: 0 },
    // Real impressions (product card shown in a list). Products didn't have
    // this before; blog did. Kept for parity + the fake overlay.
    impressions: { type: Number, default: 0, min: 0 },

    // ── Fake / social-proof overlay ──────────────────────────────
    // Merchant-controlled inflated numbers ADDED to the real counts on the
    // storefront + portal. Each product gets its own randomly-seeded numbers
    // (see ensureFakeSeed). `fakeEnabled` defaults on; set the numbers to 0
    // or toggle off to show only real counts. `fakeSeeded` marks that the
    // random seed has been applied once so we don't reseed.
    fakeEnabled: { type: Boolean, default: true },
    fakeSeeded: { type: Boolean, default: false },
    fakeViews: { type: Number, default: 0, min: 0 },
    fakeImpressions: { type: Number, default: 0, min: 0 },
    fakeReactions: { type: Number, default: 0, min: 0 },

    // Hashed visitor tokens — not shipped on ordinary reads.
    viewedBy: { type: [String], default: [], select: false },
    lovedBy: { type: [String], default: [], select: false },
  },
  { timestamps: true },
);

productEngagementSchema.index(
  { companyId: 1, productId: 1 },
  { unique: true },
);
productEngagementSchema.index({ companyId: 1, productSlug: 1 });

export const ProductEngagement =
  mongoose.models.ProductEngagement ||
  mongoose.model('ProductEngagement', productEngagementSchema);
