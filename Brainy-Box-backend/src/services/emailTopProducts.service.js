import { fetchAllOrders, fetchAllProducts } from './woo.service.js';
import { fmtBDT, escapeHtml, absoluteAssetUrl } from './templateVars.js';
import { config } from './../config/env.js';
import { logger } from '../utils/logger.js';

// Renders an email-safe "carousel" (a centered row of small product
// tiles) of this month's best-selling, in-stock products. Email clients
// can't run JS, so a horizontal row of linked white cards is the
// portable equivalent.
//
// Result is cached per company for a while — top sellers don't change
// minute to minute, and fetching orders + products on every email send
// would be slow.

const CACHE = new Map(); // companyId -> { at, html }
const TTL_MS = 30 * 60 * 1000; // 30 minutes
const SKIP_ORDER_STATUS = new Set([
  'cancelled',
  'refunded',
  'failed',
  'trash',
  'checkout-draft',
]);

function monthRange() {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: now.toISOString().slice(0, 10),
  };
}

// Customer-facing storefront base for product links (brainyboxbd.com).
function storefrontBase(company) {
  if (process.env.STOREFRONT_PUBLIC_URL) {
    return process.env.STOREFRONT_PUBLIC_URL.replace(/\/+$/, '');
  }
  if (config.tenancy?.baseDomain) {
    return `https://${config.tenancy.baseDomain}`;
  }
  return (company?.wooUrl || '').replace(/\/+$/, '');
}

function productLink(base, p) {
  // Use the product's own permalink — the exact "storefront URL" the
  // portal's product list exposes. Only build a fallback URL if a
  // product has no permalink for some reason.
  if (p.permalink) return p.permalink;
  if (base && p.slug) return `${base}/products/${p.slug}`;
  return base || '#';
}

function tile(p, base) {
  const img = absoluteAssetUrl(p.images?.[0]?.src || p.images?.[0]?.url || '');
  const name = escapeHtml(p.name || 'Product');
  const price = fmtBDT(p.sale_price || p.price || p.regular_price || 0);
  const href = productLink(base, p);
  return `<td valign="top" style="padding:6px;width:112px;">
    <a href="${href}" style="text-decoration:none;display:block;background:#ffffff;border:1px solid #ececec;border-radius:12px;padding:8px;width:104px;">
      ${
        img
          ? `<img src="${img}" width="88" height="88" alt="${name}" style="display:block;width:88px;height:88px;object-fit:cover;border-radius:8px;margin:0 auto 6px;background:#f4f4f4;border:none;" />`
          : `<div style="width:88px;height:88px;border-radius:8px;background:#f4f4f4;margin:0 auto 6px;"></div>`
      }
      <div style="font-family:'Noto Sans Bengali','Poppins',sans-serif;font-size:11px;font-weight:600;color:#232323;line-height:1.3;text-align:center;height:30px;overflow:hidden;">${name}</div>
      <div style="font-family:'Poppins',sans-serif;font-size:12px;font-weight:700;color:#0094B6;text-align:center;margin-top:4px;">${price}</div>
    </a>
  </td>`;
}

async function build(company, { limit }) {
  const { startDate, endDate } = monthRange();
  const orders = await fetchAllOrders({ startDate, endDate });

  // Aggregate units sold per product over this month's real orders.
  const soldQty = new Map();
  for (const o of orders || []) {
    const status = String(o.status || '').toLowerCase();
    if (SKIP_ORDER_STATUS.has(status)) continue;
    for (const it of o.line_items || []) {
      if (!it.product_id) continue;
      soldQty.set(
        it.product_id,
        (soldQty.get(it.product_id) || 0) + (Number(it.quantity) || 0),
      );
    }
  }
  if (soldQty.size === 0) return '';

  // Resolve to live products; keep only in-stock ones, then rank by units.
  const products = await fetchAllProducts();
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const ranked = [...soldQty.entries()]
    .map(([id, qty]) => ({ qty, product: byId.get(id) }))
    .filter(
      (r) =>
        r.product &&
        r.product.status === 'publish' &&
        r.product.stock_status === 'instock',
    )
    .sort((a, b) => b.qty - a.qty)
    .slice(0, limit);

  if (ranked.length === 0) return '';

  const base = storefrontBase(company);
  const cells = ranked.map((r) => tile(r.product, base)).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;">
    <tr><td align="center" style="padding:0;">
      <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${cells}</tr></table>
    </td></tr>
  </table>`;
}

/**
 * Cached HTML for the merchant's `{{topProducts}}` email variable.
 * Returns '' (renders to nothing) on any failure or when there are no
 * qualifying products this month.
 */
export async function getTopSellingProductsHtml(company, { limit = 5 } = {}) {
  const companyId = String(company?._id || '');
  if (!companyId) return '';
  const cached = CACHE.get(companyId);
  if (cached && Date.now() - cached.at < TTL_MS) return cached.html;
  let html = '';
  try {
    html = await build(company, { limit });
  } catch (err) {
    logger.warn(`[email] topProducts build failed: ${err.message}`);
    html = '';
  }
  CACHE.set(companyId, { at: Date.now(), html });
  return html;
}
