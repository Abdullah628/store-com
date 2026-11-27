import mongoose from 'mongoose';

// Blog posts. One row per article. Per-tenant (companyId-scoped) so
// each store owns its own content surface. Posts live in our DB
// (not WC) because WC's posts feature is intentionally separate and
// merchants typically don't want the WordPress admin overhead.
//
// Editorial workflow:
//   · status === 'draft' — invisible to public storefront
//   · status === 'published' — appears on the blog index AND in the
//     sitemap. publishedAt timestamps when it first went live.
//
// SEO fields are optional overrides; the storefront falls back to
// computed title / description from the article body. Same pattern
// as the per-product SEO model.
const blogPostSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // URL slug. Unique per company so two tenants can have the same
    // slug (their storefronts are different hosts anyway).
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 160,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    excerpt: { type: String, default: '', maxlength: 400 },

    // TipTap-produced HTML, same pipeline the email editor + product
    // descriptions use. The output is already sanitised by the
    // editor, so the storefront can dangerouslySetInnerHTML safely.
    body: { type: String, default: '' },

    heroImageUrl: { type: String, default: '' },

    // Categories are free-form strings the merchant defines. We index
    // them so the blog index can filter without table scans.
    category: { type: String, default: '', maxlength: 80, index: true },

    // Author meta. Stays editable so the merchant can attribute posts
    // to writers without creating user accounts for each one.
    authorName: { type: String, default: '', maxlength: 120 },
    authorAvatarUrl: { type: String, default: '' },

    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'draft',
      index: true,
    },
    publishedAt: { type: Date, default: null, index: true },

    // Engagement metrics, surfaced to the merchant in the portal.
    //   · views        — counted once per article-detail open
    //   · impressions  — counted when a post card is shown in a list
    //   · reactions.love — visitor "love" reactions (toggled client-side)
    views: { type: Number, default: 0, min: 0 },
    impressions: { type: Number, default: 0, min: 0 },
    reactions: {
      love: { type: Number, default: 0, min: 0 },
    },
    // ── Fake / social-proof overlay (merchant-controlled) ─────────
    // Inflated numbers ADDED to the real counts on the storefront + portal.
    // Randomly seeded per post; `fakeEnabled` defaults on. Mirrors the product
    // engagement overlay.
    fakeEnabled: { type: Boolean, default: true },
    fakeSeeded: { type: Boolean, default: false },
    fakeViews: { type: Number, default: 0, min: 0 },
    fakeImpressions: { type: Number, default: 0, min: 0 },
    fakeReactions: { type: Number, default: 0, min: 0 },
    // Per-visitor de-duplication. The storefront generates a stable
    // anonymous visitor id (stored in the browser's localStorage) and
    // sends a SHA-256 hash of it. We record the hash so a repeat view
    // from the same browser doesn't re-increment `views`, and `love` is
    // a true idempotent toggle (a visitor can only ever count once).
    //   · viewedBy — hashes that have already counted a view (capped)
    //   · lovedBy  — hashes that currently have an active love reaction
    // `reactions.love` is kept in sync with `lovedBy.length`.
    viewedBy: { type: [String], default: [], select: false },
    lovedBy: { type: [String], default: [], select: false },

    // SEO overrides — empty values fall back to computed defaults at
    // read time (see storefrontBlog.service). heroImageAlt drives the
    // hero image's alt text for image SEO + accessibility.
    heroImageAlt: { type: String, default: '', maxlength: 160 },
    seo: {
      title: { type: String, default: '', maxlength: 70 },
      description: { type: String, default: '', maxlength: 180 },
      keywords: { type: String, default: '', maxlength: 400 },
      ogImageUrl: { type: String, default: '' },
    },
  },
  { timestamps: true },
);

blogPostSchema.index({ companyId: 1, slug: 1 }, { unique: true });
blogPostSchema.index({ companyId: 1, status: 1, publishedAt: -1 });

// Auto-stamp publishedAt the first time a post is saved with
// status='published'. Saves the controller from threading that
// detail through every update path.
blogPostSchema.pre('save', function setPublishedAt(next) {
  if (this.status === 'published' && !this.publishedAt) {
    this.publishedAt = new Date();
  }
  next();
});

export const BlogPost =
  mongoose.models.BlogPost || mongoose.model('BlogPost', blogPostSchema);
