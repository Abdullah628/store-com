import { MirrorOrder } from '../models/mirrorOrder.model.js';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import { MirrorConsignment } from '../models/mirrorConsignment.model.js';
import {
  readPathaoConsignmentId,
  readPathaoStatus,
} from '../services/woo.service.js';
import { rewriteProductImages } from '../services/mirror/imageUrlTransform.service.js';
import { absoluteAssetUrl } from './templateVars.js';
import { orderBreakdown } from '../utils/orderMoney.js';

// Public order lookup for the storefront "My Account" page. Given an order
// TOKEN (the Woo id for live orders, or the local `L-xxxx` id for orders born
// before they reached Woo) return a customer-safe summary: status, items,
// total, and — if the order has been shipped via Pathao — the consignment id
// so the storefront can offer a tracking link. Otherwise the order is still
// "on review".
//
// This is keyed only by the token the shopper received at checkout (which the
// storefront stores locally), so it never exposes other customers' orders.

// A short, customer-safe order shape.
function shapeOrder(doc, consignmentId, pathaoStatus) {
  const items = (doc.line_items || []).map((li) => {
    const quantity = Number(li.quantity) || 1;
    const lineTotal = Number(li.total) || 0;
    return {
      name: li.name || '',
      quantity,
      total: String(li.total ?? ''),
      image: li.image?.src || li.image || '',
      // Enough to rebuild a cart line for "Reorder".
      productId: Number(li.product_id) || 0,
      variationId: Number(li.variation_id) || 0,
      unitPrice: quantity > 0 ? Math.round((lineTotal / quantity) * 100) / 100 : lineTotal,
    };
  });
  const phone = doc.billing?.phone || '';
  return {
    token: doc.wooId ? String(doc.wooId) : doc.localId || '',
    number: doc.number || String(doc.wooId || doc.localId || ''),
    status: doc.status || 'pending',
    date: doc.date_created_gmt || doc.createdAt || null,
    total: String(doc.total ?? ''),
    // The same breakdown the emails and invoice print, so what the shopper
    // sees under My Account matches what they were sent.
    money: (() => {
      const m = orderBreakdown(doc);
      return {
        subtotal: m.itemsSubtotal,
        discount: m.discount,
        couponCode: m.couponCode,
        delivery: m.delivery,
        freeDelivery: m.freeDelivery,
        fees: m.fees,
        tax: m.tax,
        total: m.total,
      };
    })(),
    currency: doc.currency || 'BDT',
    itemCount: items.reduce((s, it) => s + it.quantity, 0),
    items,
    phone,
    // Tracking: a consignment id means it's shipped via Pathao and trackable
    // (the public tracking endpoint needs consignmentId + phone). No
    // consignment → the order is still being reviewed / prepared.
    consignmentId: consignmentId || '',
    shipped: !!consignmentId,
    pathaoStatus: pathaoStatus || '',
  };
}

// Replace each item's image with the product's CURRENT locally-hosted copy
// (/api/uploads/…). Orders may have stored the original WordPress URL, which
// is dead once Woo/WP is disconnected → broken thumbnails on My Account.
async function enrichItemImages(companyId, shaped) {
  const ids = [
    ...new Set((shaped.items || []).map((i) => Number(i.productId)).filter(Boolean)),
  ];
  if (ids.length === 0) return shaped;
  const products = await MirrorProduct.find({
    companyId,
    wooId: { $in: ids },
    isDeleted: { $ne: true },
  })
    .select('wooId slug images localImages')
    .lean();
  const imgById = new Map();
  for (const p of products) {
    const rw = rewriteProductImages(p.slug, p, p.localImages);
    const src = rw?.images?.[0]?.src || '';
    // rewriteProductImages returns a relative /api/uploads/... path. This
    // response is consumed directly by the storefront's My Account page,
    // which has no guaranteed same-origin /api proxy (custom domains,
    // Next.js dev tunnels) — same reasoning as absolutizeUploads() in
    // publicStorefront.controller.js. Absolutize before handing it out.
    if (src) imgById.set(Number(p.wooId), absoluteAssetUrl(src));
  }
  shaped.items = (shaped.items || []).map((it) => {
    const fresh = imgById.get(Number(it.productId));
    // Prefer the fresh local image; keep a stored local one; drop dead WP URLs.
    const current = it.image || '';
    const keepCurrent = current.includes('/api/uploads/');
    return { ...it, image: keepCurrent ? current : fresh || '' };
  });
  return shaped;
}

// Find the mirror order for this company by token (numeric Woo id, local id,
// or human order number). Exported so other lookup surfaces (e.g. the
// agent API in agentOrderLookup.service.js) reuse the exact same matching
// rules instead of re-implementing them.
export async function findOrderDoc(companyId, token) {
  const t = String(token || '').trim();
  if (!t) return null;
  const or = [{ localId: t }, { number: t }];
  const asNum = Number(t);
  if (Number.isFinite(asNum) && /^\d+$/.test(t)) or.unshift({ wooId: asNum });
  return MirrorOrder.findOne({ companyId, isDeleted: { $ne: true }, $or: or }).lean();
}

/**
 * Look up one order (customer-safe) by its checkout token.
 * @returns the shaped order or null if not found for this company.
 */
export async function getPublicOrderByToken(companyId, token) {
  const doc = await findOrderDoc(companyId, token);
  if (!doc) return null;

  // Resolve a Pathao consignment id. Prefer the denormalized field the sync
  // stamps on the mirror doc; otherwise fall back to the robust meta probe
  // the portal uses (handles every meta-key variant), then to the mirrored
  // consignment joined on the order number.
  let consignmentId = doc.pathaoConsignmentId || readPathaoConsignmentId(doc) || '';
  const pathaoStatus = doc.pathaoStatus || readPathaoStatus(doc) || '';
  if (!consignmentId) {
    const con = await MirrorConsignment.findOne({
      companyId,
      merchantOrderId: doc.number || String(doc.wooId || ''),
    })
      .select('consignmentId')
      .lean();
    if (con?.consignmentId) consignmentId = String(con.consignmentId);
  }

  const shaped = shapeOrder(doc, consignmentId, pathaoStatus);
  return enrichItemImages(companyId, shaped);
}

/**
 * Batch lookup: given many tokens, return the found orders (order preserved,
 * missing ones skipped). Used by the account page which holds a local list of
 * tokens from this browser's past checkouts.
 */
export async function getPublicOrdersByTokens(companyId, tokens) {
  const list = (Array.isArray(tokens) ? tokens : [])
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .slice(0, 50); // cap
  const out = [];
  for (const token of list) {
    // eslint-disable-next-line no-await-in-loop
    const o = await getPublicOrderByToken(companyId, token);
    if (o) out.push(o);
  }
  return out;
}
