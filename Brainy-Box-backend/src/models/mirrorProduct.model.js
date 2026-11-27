import mongoose from 'mongoose';

// Local mirror of a WooCommerce product. ONE doc per (companyId, wooId).
// Field names deliberately match the WooCommerce REST shape (snake_case,
// `images[{id,src,alt}]`, `meta_data[]`, etc.) so the read-cutover layer
// (mirrorRead.service) can reshape a doc back into the exact JSON the
// existing storefront/portal code already consumes — zero controller
// changes.
//
// `localImages` maps each WC image id → the relative path of the file we
// downloaded under uploads/<slug>/products/<wooId>/. The image-URL
// transform rewrites images[].src to /api/uploads/... at read time,
// falling back to the original WC URL until the download completes.
//
// Variations are embedded (a product's variations are always fetched
// together and bounded in count) so fetchProductVariations can resolve
// from a single doc with no join.

const imageSchema = new mongoose.Schema(
  { id: Number, src: String, alt: String },
  { _id: false },
);

const variationSchema = new mongoose.Schema(
  {
    id: Number, // WC variation id
    sku: String,
    price: String,
    regular_price: String,
    sale_price: String,
    on_sale: Boolean,
    stock_status: String,
    stock_quantity: { type: Number, default: null },
    image: { type: imageSchema, default: null },
    localImage: { type: String, default: '' }, // relative local path
    attributes: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const mirrorProductSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    wooId: { type: Number, required: true },

    name: String,
    slug: String,
    permalink: String,
    sku: String,
    type: { type: String, default: 'simple' },
    status: { type: String, default: 'publish' },
    catalog_visibility: { type: String, default: 'visible' },
    password: { type: String, default: '' },

    price: String,
    regular_price: String,
    sale_price: String,
    on_sale: Boolean,
    price_html: String,

    stock_status: { type: String, default: 'instock' },
    stock_quantity: { type: Number, default: null },
    manage_stock: Boolean,

    description: String,
    short_description: String,

    images: { type: [imageSchema], default: [] },
    // wooImageId -> relative local path under uploads/<slug>/products/...
    localImages: {
      type: [{ wooId: Number, localPath: String }],
      default: [],
    },

    categories: { type: [mongoose.Schema.Types.Mixed], default: [] },
    tags: { type: [mongoose.Schema.Types.Mixed], default: [] },
    attributes: { type: [mongoose.Schema.Types.Mixed], default: [] },
    variationIds: { type: [Number], default: [] },
    variations: { type: [variationSchema], default: [] },

    average_rating: { type: String, default: '0' },
    rating_count: { type: Number, default: 0 },
    weight: String,
    dimensions: { type: mongoose.Schema.Types.Mixed, default: null },

    meta_data: { type: [mongoose.Schema.Types.Mixed], default: [] },

    date_created_gmt: String,
    date_modified_gmt: String,

    // Tombstone: set true when a full reconcile finds this wooId no
    // longer present in WC (hard-deleted). Reads filter these out.
    isDeleted: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: Date.now },

    // DB-first conflict guard ("our DB wins"). Set true when a local write
    // has been made that hasn't yet been pushed to Woo. While true, the
    // read-sync (Woo → DB) SKIPS this doc so an older Woo value can't
    // overwrite our newer local change. Cleared by the write-back worker
    // once every queued change for this doc has been pushed to Woo.
    pendingWriteback: { type: Boolean, default: false },
  },
  { timestamps: true },
);

mirrorProductSchema.index({ companyId: 1, wooId: 1 }, { unique: true });
mirrorProductSchema.index({ companyId: 1, slug: 1 });
mirrorProductSchema.index({ companyId: 1, isDeleted: 1, status: 1 });

export const MirrorProduct =
  mongoose.models.MirrorProduct ||
  mongoose.model('MirrorProduct', mirrorProductSchema);
