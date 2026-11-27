import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { MirrorCategory } from '../../models/mirrorCategory.model.js';
import { MirrorTag } from '../../models/mirrorTag.model.js';
import { MirrorOrder } from '../../models/mirrorOrder.model.js';
import { MirrorReview } from '../../models/mirrorReview.model.js';
import {
  getActiveCompany,
  getActiveCompanyId,
} from '../../utils/tenantContext.js';
import {
  rewriteProductImages,
  rewriteCategoryImage,
  rewriteVariationImage,
} from './imageUrlTransform.service.js';

// Stable negative WC-shaped id for a local (not-yet-in-Woo) order, derived
// from its Mongo _id. MUST match orderWrite.service.js's localWcId so the
// same order has the same id in the list and on write.
function localWcId(mongoId) {
  const n = parseInt(String(mongoId).slice(-6), 16) || 1;
  return -Math.abs(n);
}

// Read side of the mirror. Each function returns data reshaped into
// the EXACT WooCommerce REST field names the existing
// storefront/portal code already consumes (id not wooId,
// regular_price, stock_quantity, meta_data, images[{id,src,alt}],
// date_created_gmt, etc.) — so the read-cutover seam in woo.service
// is a drop-in.
//
// Every query is scoped by getActiveCompanyId(); there is NO
// ORM-level tenant enforcement, so this scoping is mandatory on
// every call to prevent cross-tenant leaks.

function companyId() {
  return getActiveCompanyId();
}
// Image-folder key = the company _id (immutable), matching the write side.
// (Named `slug()` for historical reasons; it now returns the _id.)
function slug() {
  return String(getActiveCompanyId() || 'unknown');
}

// Strip mongo/mirror bookkeeping and surface a WC-shaped product.
function shapeProduct(doc) {
  if (!doc) return null;
  const s = slug();
  let p = {
    id: doc.wooId,
    name: doc.name,
    slug: doc.slug,
    permalink: doc.permalink,
    sku: doc.sku,
    type: doc.type,
    status: doc.status,
    catalog_visibility: doc.catalog_visibility,
    password: doc.password,
    price: doc.price,
    regular_price: doc.regular_price,
    sale_price: doc.sale_price,
    on_sale: doc.on_sale,
    price_html: doc.price_html,
    stock_status: doc.stock_status,
    stock_quantity: doc.stock_quantity,
    manage_stock: doc.manage_stock,
    description: doc.description,
    short_description: doc.short_description,
    images: doc.images || [],
    categories: doc.categories || [],
    tags: doc.tags || [],
    attributes: doc.attributes || [],
    variations: doc.variationIds || [],
    average_rating: doc.average_rating,
    rating_count: doc.rating_count,
    weight: doc.weight,
    dimensions: doc.dimensions,
    meta_data: doc.meta_data || [],
    date_created: doc.date_created_gmt,
    date_created_gmt: doc.date_created_gmt,
    date_modified: doc.date_modified_gmt,
    date_modified_gmt: doc.date_modified_gmt,
  };
  // Rewrite image URLs to local mirror paths where downloaded.
  p = rewriteProductImages(s, p, doc.localImages);
  return p;
}

export async function listProductsFromMirror() {
  const rows = await MirrorProduct.find({
    companyId: companyId(),
    isDeleted: { $ne: true },
  }).lean();
  return rows.map(shapeProduct);
}

export async function getProductFromMirror(id) {
  const doc = await MirrorProduct.findOne({
    companyId: companyId(),
    wooId: Number(id),
    isDeleted: { $ne: true },
  }).lean();
  return shapeProduct(doc);
}

export async function getProductVariationsFromMirror(productId) {
  const doc = await MirrorProduct.findOne({
    companyId: companyId(),
    wooId: Number(productId),
  }).lean();
  if (!doc?.variations?.length) return [];
  const s = slug();
  return doc.variations.map((v) =>
    rewriteVariationImage(
      s,
      {
        id: v.id,
        sku: v.sku,
        price: v.price,
        regular_price: v.regular_price,
        sale_price: v.sale_price,
        on_sale: v.on_sale,
        stock_status: v.stock_status,
        stock_quantity: v.stock_quantity,
        image: v.image,
        attributes: v.attributes || [],
      },
      v.localImage,
    ),
  );
}

export async function listCategoriesFromMirror() {
  const rows = await MirrorCategory.find({
    companyId: companyId(),
    isDeleted: { $ne: true },
  }).lean();
  const s = slug();
  return rows.map((c) =>
    rewriteCategoryImage(
      s,
      {
        id: c.wooId,
        name: c.name,
        slug: c.slug,
        parent: c.parent,
        description: c.description,
        count: c.count,
        image: c.image,
      },
      c.localImage,
    ),
  );
}

export async function listTagsFromMirror() {
  const rows = await MirrorTag.find({
    companyId: companyId(),
    isDeleted: { $ne: true },
  }).lean();
  return rows.map((t) => ({
    id: t.wooId,
    name: t.name,
    slug: t.slug,
    count: t.count,
  }));
}

export async function listOrdersFromMirror({ startDate, endDate, status } = {}) {
  const q = { companyId: companyId(), isDeleted: { $ne: true } };
  if (status) q.status = status;
  // date_created_gmt is an ISO-ish string; lexical compare works for
  // ISO 8601. Use string range filters to mirror WC's after/before.
  if (startDate) {
    q.date_created_gmt = q.date_created_gmt || {};
    q.date_created_gmt.$gte = new Date(startDate).toISOString();
  }
  if (endDate) {
    const e = new Date(endDate);
    if (typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      e.setUTCHours(23, 59, 59, 999);
    }
    q.date_created_gmt = q.date_created_gmt || {};
    q.date_created_gmt.$lte = e.toISOString();
  }
  const rows = await MirrorOrder.find(q).sort({ date_created_gmt: -1 }).lean();
  return rows.map((o) => ({
    // Local orders (no Woo id yet, e.g. standalone mode) get a stable
    // negative id derived from their _id so the portal can address them
    // (archive / edit / open). `localId` carries the human "L-…" number.
    id: o.wooId || localWcId(o._id),
    localId: o.localId || '',
    number: o.number,
    status: o.status,
    currency: o.currency,
    total: o.total,
    date_created: o.date_created_gmt,
    date_created_gmt: o.date_created_gmt,
    date_modified: o.date_modified_gmt,
    date_modified_gmt: o.date_modified_gmt,
    billing: o.billing || {},
    shipping: o.shipping || {},
    line_items: o.line_items || [],
    // Delivery charge — surfaces on the invoice / emails / order modal.
    shipping_lines: o.shipping_lines || [],
    shipping_total: o.shipping_total ?? '',
    // Discount + coupon — fetchAllOrders() feeds status-change automation
    // emails, the Pathao/Steadfast sync emails and analytics from here, so
    // leaving these out made every one of them lose the discount.
    discount_total: o.discount_total ?? '',
    coupon_code: o.coupon_code ?? '',
    fee_lines: o.fee_lines || [],
    coupon_lines: o.coupon_lines || [],
    meta_data: o.meta_data || [],
    created_via: o.createdVia,
  }));
}

export async function listReviewsFromMirror(productId, { status = 'approved' } = {}) {
  const rows = await MirrorReview.find({
    companyId: companyId(),
    product_id: Number(productId),
    status,
    isDeleted: { $ne: true },
  }).lean();
  return rows.map((r) => ({
    id: r.wooId,
    product_id: r.product_id,
    reviewer: r.reviewer,
    rating: r.rating,
    review: r.review,
    date_created: r.date_created_gmt,
    date_created_gmt: r.date_created_gmt,
    verified: r.verified,
    reviewer_avatar_urls: r.reviewer_avatar_urls || {},
    status: r.status,
  }));
}
