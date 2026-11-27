import mongoose from 'mongoose';

// Per-tenant policy pages: refund, terms, privacy, disclaimer, etc.
// One model covers every policy surface — each policy is identified
// by its URL slug (e.g. 'refund-return', 'terms-conditions',
// 'privacy', 'disclaimer', 'benefits', 'shipping'). Merchants can
// add new ones from the portal without code changes.
//
// status drives visibility:
//   · 'draft' — only visible inside the portal preview
//   · 'published' — served on the storefront + sitemap
const policySchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 80,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },

    // Optional intro paragraph shown above the body — separated so the
    // merchant can set a "We Thank You for Choosing X" lead-in without
    // styling it inside the rich editor.
    intro: { type: String, default: '', maxlength: 600 },

    // TipTap-produced HTML body, same pipeline as blog posts.
    body: { type: String, default: '' },

    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'draft',
      index: true,
    },
    publishedAt: { type: Date, default: null },

    seo: {
      title: { type: String, default: '', maxlength: 70 },
      description: { type: String, default: '', maxlength: 180 },
      keywords: { type: String, default: '', maxlength: 400 },
    },
  },
  { timestamps: true },
);

policySchema.index({ companyId: 1, slug: 1 }, { unique: true });
policySchema.index({ companyId: 1, status: 1 });

policySchema.pre('save', function setPublishedAt(next) {
  if (this.status === 'published' && !this.publishedAt) {
    this.publishedAt = new Date();
  }
  next();
});

export const Policy =
  mongoose.models.Policy || mongoose.model('Policy', policySchema);
