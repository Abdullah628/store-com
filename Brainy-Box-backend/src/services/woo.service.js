import WooCommerceRestApi from '@woocommerce/woocommerce-rest-api';
import pLimit from 'p-limit';
import axios from 'axios';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { mock } from './mocks.js';
import {
  getActiveCompany,
  getActiveCompanyId,
  getTenantContext,
  wooDisconnected,
} from '../utils/tenantContext.js';
import * as mirrorRead from './mirror/mirrorRead.service.js';

const useMock = () => config.mock.woo;

// Read-cutover gate. When true, the public fetch* functions resolve
// from the local DB mirror instead of hitting WooCommerce live.
// Active only when ALL of:
//   · config.mirror.readFromDb (master switch, default on)
//   · the active company has mirrorEnabled = true
//   · the current async context is NOT a sync job (mirrorBypass)
// The sync engine runs inside runWithTenant({ ..., mirrorBypass:true })
// so its own fetch* calls always hit live WC — otherwise it would
// read the very mirror it's trying to refresh.
function mirrorReadActive() {
  const ctx = getTenantContext();
  if (ctx?.mirrorBypass) return false;
  // Fully disconnected → the mirror is the ONLY source; always read from it
  // regardless of the global readFromDb switch or mirrorEnabled.
  if (wooDisconnected()) return true;
  if (!config.mirror.readFromDb) return false;
  return !!getActiveCompany()?.mirrorEnabled;
}

// Per-company memoized Woo client. Invalidated by services/company.service
// whenever credentials change. Keyed by companyId.
const clientCache = new Map();

function getCreds() {
  const company = getActiveCompany();
  if (!company) {
    throw new Error(
      '[woo] no active company in this request — cannot construct Woo client',
    );
  }
  return company.decryptCreds();
}

function getCompanyKey() {
  return getActiveCompanyId() || '__none__';
}

function getApi() {
  const key = getCompanyKey();
  const cached = clientCache.get(key);
  if (cached) return cached;
  const c = getCreds();
  if (!c.wooUrl || !c.wooConsumerKey || !c.wooConsumerSecret) {
    throw new Error('[woo] active company has no WooCommerce credentials');
  }
  const client = new WooCommerceRestApi.default({
    url: c.wooUrl,
    consumerKey: c.wooConsumerKey,
    consumerSecret: c.wooConsumerSecret,
    version: c.wooVersion || 'wc/v3',
    queryStringAuth: true,
    timeout: 30000,
  });
  clientCache.set(key, client);
  return client;
}

export function invalidateWooClient(companyId) {
  if (companyId == null) clientCache.clear();
  else clientCache.delete(String(companyId));
}

export async function pingWoo() {
  if (useMock()) return true;
  // Disconnected → treat Woo as unreachable so no write path pushes live.
  if (wooDisconnected()) return false;
  if (!getActiveCompany()) return false;
  try {
    await getApi().get('products', { per_page: 1 });
    return true;
  } catch (err) {
    logger.warn(`[woo] ping failed: ${err.message}`);
    return false;
  }
}

// Read Pathao courier fields from a Woo order. We support every known
// plugin meta_key variant plus a regex-based auto-detect fallback for
// orders sent via plugins we don't have on the explicit list (e.g.
// "Pathao Courier for WooCommerce", "WC Pathao Shipping", custom
// integrations). First non-empty match wins.
//
// Auto-detect rules:
//   · consignment ID — any key containing "pathao" plus one of
//     {consign, courier, tracking, shipment} whose value looks like a
//     Pathao tracking code (alphanumeric, 10-20 chars, contains digits).
//     Values like "Pending", "60", "https://..." are rejected.
//   · status — any key containing "pathao" + "status" whose value is a
//     plausible delivery status string.
//   · fee — any key containing "pathao" + "fee" (or "delivery_fee" or
//     "shipping_cost") with a numeric value.
const CONSIGNMENT_META_KEYS = [
  '_pathao_consignment_id',
  'pathao_consignment_id',
  '_wc_pathao_consignment_id',
  'pathao_consignment_no',
  '_pathao_courier_id',
  'pathao_courier_id',
  'pathao_courier_no',
  '_pathao_consignment',
  '_pathao_tracking_code',
  'pathao_tracking_code',
  '_pathao_tracking_id',
  'pathao_tracking_id',
];

const STATUS_META_KEYS = [
  '_pathao_status',
  'pathao_status',
  '_pathao_courier_status',
  'pathao_courier_status',
  '_pathao_order_status',
  'pathao_order_status',
];

const FEE_META_KEYS = [
  '_pathao_delivery_fee',
  'pathao_delivery_fee',
  '_pathao_courier_delivery_fee',
  'pathao_courier_delivery_fee',
  '_pathao_fee',
  'pathao_fee',
];

// Pathao consignment IDs are alphanumeric and typically 10-20 chars
// with at least one digit (e.g. "DB130126668ZXC"). This rules out
// values like "Pending", "true", a URL, or a phone number that may
// appear on meta keys mentioning "pathao".
const CONSIGNMENT_VALUE_PATTERN = /^[A-Z0-9]{8,24}$/i;
function looksLikeConsignmentId(v) {
  if (v == null) return false;
  const s = String(v).trim();
  if (!s) return false;
  if (!CONSIGNMENT_VALUE_PATTERN.test(s)) return false;
  return /\d/.test(s); // must contain at least one digit
}

// Pathao tracking IDs have an extremely distinctive shape: literal
// "DB" prefix (case-insensitive), then 10-20 alphanumeric characters
// containing at least one digit. Examples: DB130126668ZXC,
// DB151025DBQRKT. False positives are practically impossible — no
// other identifier in a WooCommerce order meta_data block follows
// this pattern. This lets us recover the consignment even when the
// plugin stored it under a non-obvious key like `_courier_id` or
// `_shipment_tracking_number` that doesn't mention "pathao" at all.
const PATHAO_DB_PATTERN = /^DB[A-Z0-9]{10,22}$/i;
function isPathaoDbId(v) {
  if (v == null) return false;
  const s = String(v).trim();
  return PATHAO_DB_PATTERN.test(s) && /\d/.test(s);
}

// Plausible Pathao status values (loose check — we just need to filter
// out obvious non-statuses like numbers or empty strings).
function looksLikeStatusValue(v) {
  if (v == null) return false;
  const s = String(v).trim();
  if (!s) return false;
  if (s.length > 60) return false;
  // status strings are letters / spaces / hyphens, never pure numeric.
  return /^[A-Za-z][A-Za-z0-9\s\-_/]{1,59}$/.test(s);
}

function metaIndex(order) {
  const out = new Map();
  for (const m of order?.meta_data || []) {
    if (!m?.key) continue;
    // Multiple values for the same key — keep the first non-empty one.
    if (out.has(m.key) && (m.value == null || m.value === '')) continue;
    out.set(m.key, m.value);
  }
  return out;
}

export function readPathaoConsignmentId(order) {
  if (!order?.meta_data) return null;
  const idx = metaIndex(order);
  const company = getActiveCompany();
  const configured =
    company?.pathaoConsignmentMetaKey ||
    config.woo.pathaoConsignmentMetaKey ||
    null;
  // Pass 1 — known keys (configured + hardcoded list).
  for (const key of [configured, ...CONSIGNMENT_META_KEYS].filter(Boolean)) {
    const v = idx.get(key);
    if (v) return String(v).trim();
  }
  // Pass 2 — name-aware auto-detect: scan every meta key containing
  // "pathao" or a courier-related noun with a value shaped like a
  // tracking code. Catches plugins we don't have on the hardcoded list
  // but that still use sensible key naming.
  for (const [k, v] of idx) {
    const lk = k.toLowerCase();
    const looksLikeTrackingKey =
      lk.includes('pathao') ||
      lk.includes('consign') ||
      lk.includes('courier') ||
      lk.includes('tracking') ||
      lk.includes('shipment');
    if (!looksLikeTrackingKey) continue;
    if (lk.includes('status') || lk.includes('fee') || lk.includes('cost'))
      continue;
    if (looksLikeConsignmentId(v)) return String(v).trim();
  }
  // Pass 3 — value-only detect: scan EVERY meta key for a value that
  // matches Pathao's distinctive "DB" + 10-22 alphanumerics pattern.
  // This is the safety net for plugins that store the tracking code
  // under an opaque key (e.g. `_courier_id`, `_tracking_number`,
  // `_shipment_no`) with no hint in the key name. The pattern is
  // strict enough that false positives are effectively impossible —
  // no other WC identifier looks like a Pathao DB-prefix code.
  for (const [, v] of idx) {
    if (isPathaoDbId(v)) return String(v).trim();
  }
  return null;
}

export function readPathaoStatus(order) {
  if (!order?.meta_data) return null;
  const idx = metaIndex(order);
  for (const key of STATUS_META_KEYS) {
    const v = idx.get(key);
    if (v) return String(v).trim();
  }
  // Auto-detect — any meta key containing both "pathao" and "status".
  for (const [k, v] of idx) {
    const lk = k.toLowerCase();
    if (!lk.includes('pathao') || !lk.includes('status')) continue;
    if (looksLikeStatusValue(v)) return String(v).trim();
  }
  return null;
}

export function readPathaoDeliveryFee(order) {
  if (!order?.meta_data) return null;
  const idx = metaIndex(order);
  const toNum = (v) => {
    const n = Number(String(v ?? '').replace(/[^\d.\-]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  for (const key of FEE_META_KEYS) {
    if (idx.has(key)) {
      const n = toNum(idx.get(key));
      if (n != null) return n;
    }
  }
  // Auto-detect — any meta key containing "pathao" + "fee"/"cost".
  for (const [k, v] of idx) {
    const lk = k.toLowerCase();
    if (!lk.includes('pathao')) continue;
    if (!lk.includes('fee') && !lk.includes('cost') && !lk.includes('charge'))
      continue;
    if (lk.includes('cod')) continue; // COD fee is a separate column
    const n = toNum(v);
    if (n != null) return n;
  }
  return null;
}

// Attach a normalised `_pathao` block to a Woo order so downstream
// callers (frontend Orders page, analytics, automation) don't all need
// to re-implement the meta-key probing dance. Mutates in place and
// returns the order for chaining.
export function enrichOrderPathaoMeta(order) {
  if (!order) return order;
  const consignmentId = readPathaoConsignmentId(order);
  const status = readPathaoStatus(order);
  const deliveryFee = readPathaoDeliveryFee(order);
  order._pathao = {
    consignmentId: consignmentId || null,
    status: status || null,
    deliveryFee: deliveryFee != null ? deliveryFee : null,
    // Where the data came from — useful for the operator to know
    // whether the order was sent via the portal or directly from WP.
    source: consignmentId
      ? order.meta_data?.some(
          (m) => m.key === '_brainybox_created_via_portal',
        )
        ? 'portal'
        : 'wp-meta'
      : null,
  };
  return order;
}

/**
 * Fetch every page of a WooCommerce list endpoint in parallel (after the
 * first request reveals X-WP-TotalPages). Returns the flat array.
 */
async function fetchAllPaginated(endpoint, params = {}) {
  const api = getApi();
  const perPage = config.woo.pageSize;
  const first = await api.get(endpoint, { ...params, per_page: perPage, page: 1 });
  const totalPages = parseInt(first.headers['x-wp-totalpages'] || '1', 10);
  if (totalPages <= 1) return first.data;

  const limit = pLimit(4); // be polite to the upstream
  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      limit(() =>
        api
          .get(endpoint, { ...params, per_page: perPage, page: i + 2 })
          .then((r) => r.data)
          .catch((err) => {
            logger.warn(`[woo] page ${i + 2} failed: ${err.message}`);
            return [];
          }),
      ),
    ),
  );

  return first.data.concat(...rest);
}

export async function fetchAllOrders({ startDate, endDate, status } = {}) {
  if (mirrorReadActive())
    return mirrorRead.listOrdersFromMirror({ startDate, endDate, status });
  if (useMock()) return mock.orders({ startDate, endDate, status });
  const params = {};
  if (startDate) {
    // YYYY-MM-DD is treated as start-of-day (00:00 UTC). Full ISO strings
    // are passed through as-is.
    params.after = new Date(startDate).toISOString();
  }
  if (endDate) {
    // YYYY-MM-DD is treated as END-of-day (23:59:59.999 UTC) so orders
    // placed *today* aren't excluded by Woo's strict `before` filter.
    const e = new Date(endDate);
    if (typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      e.setUTCHours(23, 59, 59, 999);
    }
    params.before = e.toISOString();
  }
  if (status) params.status = status;
  return fetchAllPaginated('orders', params);
}

export async function fetchAllProducts() {
  if (mirrorReadActive()) return mirrorRead.listProductsFromMirror();
  if (useMock()) return mock.products();
  return fetchAllPaginated('products', {});
}

export async function updateOrder(id, payload) {
  if (useMock()) return { id, ...payload };
  const { data } = await getApi().put(`orders/${id}`, payload);
  return data;
}

export async function fetchProduct(id) {
  if (mirrorReadActive()) return mirrorRead.getProductFromMirror(id);
  if (useMock()) return mock.product(id);
  const { data } = await getApi().get(`products/${id}`);
  return data;
}

export async function fetchProductVariations(productId) {
  if (mirrorReadActive())
    return mirrorRead.getProductVariationsFromMirror(productId);
  if (useMock()) return [];
  return fetchAllPaginated(`products/${productId}/variations`, {});
}

export async function updateProduct(id, payload) {
  if (useMock()) return mock.updateProduct(id, payload);
  const { data } = await getApi().put(`products/${id}`, payload);
  return data;
}

export async function createProduct(payload) {
  if (useMock()) {
    const list = mock.products();
    const next = {
      id: 9000 + list.length,
      name: payload.name || 'New Product',
      sku: payload.sku || `BB-${9000 + list.length}`,
      price: String(payload.regular_price || '0'),
      regular_price: String(payload.regular_price || '0'),
      stock_quantity: Number(payload.stock_quantity || 0),
      manage_stock: true,
      stock_status: Number(payload.stock_quantity || 0) > 0 ? 'instock' : 'outofstock',
      images: payload.images || [],
      categories: [],
      meta_data: [],
      date_created: new Date().toISOString(),
    };
    list.push(next);
    return next;
  }
  // Hard-enforce the storefront-visibility fields so the single product
  // page resolves immediately, even if the caller forgot one. WC will
  // silently save a product as `draft` when required fields look wrong
  // (e.g. price missing on a simple product) — that draft then renders
  // the theme's 404 template on the storefront. Forcing these up-front
  // closes that gap.
  const enforced = {
    type: payload.type || 'simple',
    catalog_visibility: payload.catalog_visibility || 'visible',
    ...payload,
    // Always last so they can't be overridden by the spread above.
    status: 'publish',
  };
  const { data } = await getApi().post('products', enforced);

  // Verify post-create. If WP / WC coerced the product to draft (or
  // any non-publish status) we immediately PUT status=publish back on
  // it. Without this, the product exists in the DB but its slug 404s
  // for visitors. Two-step approach because Woo's POST validation can
  // accept the payload, save the row, and still mark it draft.
  if (data?.id && data?.status && data.status !== 'publish') {
    try {
      const { data: republished } = await getApi().put(`products/${data.id}`, {
        status: 'publish',
      });
      return republished || data;
    } catch (err) {
      // Surface as a soft warning — the caller still gets the product
      // back so the UI can show the new row. The slug will 404 until
      // someone publishes it manually, but that's better than failing
      // the create entirely.
      logger.warn(
        `[woo] product ${data.id} stuck on status=${data.status}: ${err.message}`,
      );
    }
  }
  return data;
}

export async function deleteProduct(id, { force = true } = {}) {
  if (useMock()) {
    return { id, deleted: true };
  }
  const { data } = await getApi().delete(`products/${id}`, { force });
  return data;
}

/**
 * Upload an image to the WordPress Media Library and return its URL.
 * Uses /wp-json/wp/v2/media — this endpoint requires a real WordPress user
 * authenticated via Application Password. Woo consumer keys are NOT accepted
 * here.
 */
export async function uploadMedia({ buffer, filename, mimetype }) {
  if (useMock()) {
    return {
      id: Date.now(),
      source_url: `https://picsum.photos/seed/${Date.now()}/600/600`,
    };
  }

  const c = getCreds();
  if (!c.wpUsername || !c.wpAppPassword) {
    throw new Error(
      'Image upload requires WP credentials on the active company (Application Password).',
    );
  }

  const url = `${c.wooUrl.replace(/\/$/, '')}/wp-json/wp/v2/media`;
  const auth = Buffer.from(`${c.wpUsername}:${c.wpAppPassword}`).toString(
    'base64',
  );
  const { data } = await axios.post(url, buffer, {
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': mimetype,
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
    maxBodyLength: 25 * 1024 * 1024,
    maxContentLength: 25 * 1024 * 1024,
    timeout: 60000,
  });
  return data;
}

// Categories
export async function fetchAllCategories() {
  if (mirrorReadActive()) return mirrorRead.listCategoriesFromMirror();
  if (useMock()) {
    return [
      { id: 1, name: 'Toys', slug: 'toys', count: 5 },
      { id: 2, name: 'STEM', slug: 'stem', count: 3 },
      { id: 3, name: 'Books', slug: 'books', count: 2 },
    ];
  }
  return fetchAllPaginated('products/categories', {});
}
export async function createCategory(payload) {
  if (useMock()) return { id: Date.now(), ...payload };
  const { data } = await getApi().post('products/categories', payload);
  return data;
}
export async function updateCategory(id, payload) {
  if (useMock()) return { id, ...payload };
  const { data } = await getApi().put(`products/categories/${id}`, payload);
  return data;
}
export async function deleteCategory(id) {
  if (useMock()) return { id, deleted: true };
  // WC refuses to delete a term without force.
  const { data } = await getApi().delete(`products/categories/${id}`, {
    params: { force: true },
  });
  return data;
}

// Tags
export async function fetchAllTags() {
  if (mirrorReadActive()) return mirrorRead.listTagsFromMirror();
  if (useMock()) {
    return [
      { id: 11, name: 'Bestseller', slug: 'bestseller', count: 4 },
      { id: 12, name: 'New Arrival', slug: 'new-arrival', count: 7 },
    ];
  }
  return fetchAllPaginated('products/tags', {});
}
export async function createTag(payload) {
  if (useMock()) return { id: Date.now(), ...payload };
  const { data } = await getApi().post('products/tags', payload);
  return data;
}

/**
 * Reviews — fetch + create. Pulls only `approved` reviews so the
 * storefront never shows unmoderated comments. WC's review endpoint
 * returns one page per request; we paginate up to maxPages.
 */
export async function fetchReviewsForProduct(productId, { maxPages = 5 } = {}) {
  if (mirrorReadActive()) return mirrorRead.listReviewsFromMirror(productId);
  if (useMock()) return [];
  const all = [];
  for (let page = 1; page <= maxPages; page++) {
    const { data, headers } = await getApi().get('products/reviews', {
      product: productId,
      status: 'approved',
      per_page: 50,
      page,
    });
    all.push(...(data || []));
    const totalPages = parseInt(headers['x-wp-totalpages'] || '1', 10);
    if (page >= totalPages) break;
  }
  return all;
}

/**
 * Create a review. WC immediately sets status='hold' when the site
 * is configured to moderate comments — we forward the WC response
 * verbatim so the controller can surface "pending moderation" to
 * the visitor.
 */
export async function createProductReview(payload) {
  if (useMock())
    return { id: Date.now(), status: 'hold', date_created: new Date().toISOString(), ...payload };
  const { data } = await getApi().post('products/reviews', payload);
  return data;
}

// Update a WooCommerce product review by its WC id.
export async function updateProductReview(reviewId, payload) {
  if (useMock()) return { id: reviewId, ...payload };
  const { data } = await getApi().put(`products/reviews/${reviewId}`, payload);
  return data;
}

// Delete a WooCommerce product review by its WC id (force=true = permanent).
export async function deleteProductReview(reviewId) {
  if (useMock()) return { id: reviewId, deleted: true };
  const { data } = await getApi().delete(`products/reviews/${reviewId}`, {
    force: true,
  });
  return data;
}

/**
 * Read product cost from configured meta key (Cost of Goods plugin etc.)
 */
export function readProductCost(product) {
  const company = getActiveCompany();
  const key =
    company?.costMetaKey || config.woo.costMetaKey || '_wc_cog_cost';
  const meta = product?.meta_data?.find((m) => m.key === key);
  const n = parseFloat(meta?.value);
  return Number.isFinite(n) ? n : 0;
}
