import mongoose from 'mongoose';

// Per-tenant editable page content. ONE document per page slug per
// tenant. Stores the merchant's overrides for the static content
// (titles / subtitles / hero copy / images / CTA labels) of every
// public storefront page, plus header / footer chrome.
//
// Two flavors share the same document shape:
//
//   1. KNOWN pages (home, about, contact, gifting, shop, blog,
//      404, header, footer, plus each policy slug). These have
//      a FIXED schema that the portal exposes as a set of named
//      sections with named fields. `sections` is a map keyed by
//      section id; values are objects of arbitrary scalar fields.
//
//      Example for the home page:
//        sections: {
//          hero: {
//            title: "Play with Purpose",
//            subtitle: "Learn with Joy",
//            ctaLabel: "Shop Now",
//            ctaHref: "/shop",
//            imageUrl: "https://..."
//          },
//          shopByAge: {
//            title: "Shop by Age",
//            ...
//          },
//          ...
//        }
//
//   2. CUSTOM merchant-created pages (e.g. /pages/shipping,
//      /pages/faq). These use the `blocks` array for a flexible
//      ordered list of arbitrary block instances. Each block has
//      a type ("heroBanner" | "richText" | "imageCard" | ...) and
//      data shaped per block type.
//
// `kind: 'fixed'` vs `kind: 'custom'` keeps the two clearly
// distinguishable so the portal renders the right editor.
//
// The storefront merges a known page's fixed-schema default with
// the merchant's sections, so newly added schema fields stay
// usable on pages saved long ago.

const blockSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, maxlength: 60 },
    data: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { _id: true },
);

const pageContentSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },

    // URL slug for the page. For known pages we use the canonical
    // route slug (e.g. 'home', 'about', 'contact', 'header',
    // 'footer', 'refund-return'). For custom pages, the merchant
    // chooses (slugified server-side).
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 80,
    },

    kind: {
      type: String,
      enum: ['fixed', 'custom'],
      default: 'fixed',
      required: true,
    },

    // Human-readable name shown in the portal grid. For known
    // pages this is auto-filled from the schema registry; for
    // custom pages the merchant sets it.
    title: { type: String, required: true, trim: true, maxlength: 120 },

    // Where the page lives on the storefront. Known pages use
    // their canonical route; custom pages default to
    // /pages/<slug>.
    routePath: { type: String, default: '', maxlength: 200 },

    // Tells the portal which icon / category to use when grouping
    // the page cards (home, content, system, policy, custom).
    category: {
      type: String,
      enum: ['home', 'content', 'system', 'policy', 'custom', 'chrome'],
      default: 'content',
    },

    // FIXED-mode content. Mixed because each known page has its
    // own field set, validated at the portal layer against the
    // schema registry rather than in Mongoose.
    sections: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },

    // Bangla (bn) variant of `sections` — SAME shape, parallel map.
    // English stays in `sections`; the merchant fills Bangla here (often
    // AI-generated SEO copy from the English). The storefront merges this
    // over `sections` when the visitor picks বাংলা, falling back to the
    // English value per-field when a Bangla value is blank. Kept separate
    // so existing English content is never touched.
    sectionsBn: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },

    // CUSTOM-mode content. Empty for fixed pages.
    blocks: { type: [blockSchema], default: [] },

    // Per-page SEO override. Storefront falls back to the default
    // generated from the section content when these are blank.
    seo: {
      title: { type: String, default: '', maxlength: 70 },
      description: { type: String, default: '', maxlength: 180 },
      keywords: { type: String, default: '', maxlength: 400 },
      ogImageUrl: { type: String, default: '' },
      // Custom JSON-LD markup pasted by the merchant. Validated +
      // injected into this page's <head> by the storefront, on top of
      // the auto-generated markup.
      customJsonLd: { type: String, default: '', maxlength: 20000 },
    },

    status: {
      type: String,
      enum: ['draft', 'published'],
      default: 'published',
      index: true,
    },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

pageContentSchema.index({ companyId: 1, slug: 1 }, { unique: true });
pageContentSchema.index({ companyId: 1, kind: 1, status: 1 });

pageContentSchema.pre('save', function setPublishedAt(next) {
  if (this.status === 'published' && !this.publishedAt) {
    this.publishedAt = new Date();
  }
  next();
});

export const PageContent =
  mongoose.models.PageContent ||
  mongoose.model('PageContent', pageContentSchema);
