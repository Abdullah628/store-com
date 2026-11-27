import mongoose from 'mongoose';

// Per-product SEO overrides. Stored separately from the product
// itself because products live in WooCommerce — we only own this
// metadata. The (companyId, wooProductId) compound key keeps each
// tenant's overrides isolated.
//
// All fields are optional. Empty strings mean "use the auto-generated
// fallback from the product's own name / description / tenant defaults"
// — the storefront merges this doc with the product to produce final
// SEO output (see storefrontProduct.service.js → applySeoOverrides).
const productSeoSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // WooCommerce product id. We don't validate it against WC at write
    // time — merchants might pre-populate SEO before publishing the
    // product. The storefront just keys the merge by this id at read.
    wooProductId: { type: Number, required: true, index: true },
    // Optional slug copy. Lets us look the doc up by slug too without
    // an extra round trip when the storefront has the slug but not
    // the wooProductId yet.
    productSlug: { type: String, default: '' },

    // Override fields. ≤ Google's typical truncation lengths.
    seoTitle: { type: String, default: '', maxlength: 70 },
    seoDescription: { type: String, default: '', maxlength: 180 },
    focusKeyword: { type: String, default: '', maxlength: 80 },
    // Comma-separated extra keywords. We split on commas at read time.
    keywords: { type: String, default: '', maxlength: 400 },
    ogImageUrl: { type: String, default: '' },

    // Schema.org Product enrichment. These map directly to JSON-LD
    // fields that improve rich-snippet quality.
    gtin: { type: String, default: '' }, // EAN / UPC / ISBN
    mpn: { type: String, default: '' }, // manufacturer part number
    brand: { type: String, default: '' }, // overrides tenant name
    googleProductCategory: { type: String, default: '' },

    // Free-form FAQ for the product page → emits FAQPage JSON-LD too.
    // Cap of 12 entries is generous; Google ignores more than ~8 anyway.
    faqs: [
      {
        question: { type: String, maxlength: 200 },
        answer: { type: String, maxlength: 1500 },
      },
    ],

    // Robots directive — most products want index,follow but the
    // merchant can mark seasonal / outdated ones as noindex without
    // taking them offline entirely.
    robots: {
      type: String,
      enum: ['index,follow', 'noindex,follow', 'noindex,nofollow'],
      default: 'index,follow',
    },

    // Custom JSON-LD markup the merchant pastes in (e.g. from a schema
    // generator). Stored as raw JSON text; the storefront validates it
    // and injects it as an extra <script type="application/ld+json"> in
    // the product page's <head>, ON TOP OF the auto-generated Product /
    // FAQ / Breadcrumb markup. Capped to keep the doc small.
    customJsonLd: { type: String, default: '', maxlength: 20000 },
  },
  { timestamps: true },
);

productSeoSchema.index({ companyId: 1, wooProductId: 1 }, { unique: true });
productSeoSchema.index({ companyId: 1, productSlug: 1 });

export const ProductSeo =
  mongoose.models.ProductSeo ||
  mongoose.model('ProductSeo', productSeoSchema);
