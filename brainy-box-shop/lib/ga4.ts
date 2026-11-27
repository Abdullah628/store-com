'use client';

/**
 * GA4 ecommerce events, pushed to `window.dataLayer` for Google Tag
 * Manager to pick up (via a GA4 Event tag on a matching Custom Event
 * trigger — one trigger per event name below). This file has NO
 * dependency on whether GTM is actually configured for the current
 * tenant: `window.dataLayer` always exists once the root layout's GTM
 * bootstrap script has run, but pushes are safe even before that (the
 * array queues; GTM drains it once it loads). If a tenant has no GTM ID
 * set at all, the bootstrap script never renders (see app/layout.tsx),
 * so these pushes just accumulate in an array nobody reads — harmless.
 *
 * Every push follows Google's own recommended GTM ecommerce pattern:
 * clear the previous `ecommerce` object before pushing the next one, so
 * GTM's variable layer doesn't inherit stale fields from the last event.
 * https://developers.google.com/tag-platform/tag-manager/datalayer
 *
 * Item shape mirrors the GA4 "Item-scoped" schema:
 * https://developers.google.com/analytics/devguides/collection/ga4/ecommerce
 */

import type { Product, ProductDetail } from './types';
import type { CartLine } from './cart';

export const GA4_EVENT_NAMES = [
  'page_view',
  'view_item_list',
  'view_item',
  'add_to_cart',
  'remove_from_cart',
  'view_cart',
  'begin_checkout',
  'add_payment_info',
  'purchase',
] as const;

export type Ga4EventName = (typeof GA4_EVENT_NAMES)[number];

// Per-tenant event on/off, set once via configureGa4() from the root
// layout (which has the tenant's storefrontTracking.events from the
// backend). Defaults to every event ON — matches the Company model's
// own per-event default(true), and covers events not yet configured
// (older tenants, or a key the backend hasn't sent).
let enabledEvents: Partial<Record<Ga4EventName, boolean>> = {};

export function configureGa4(events: Partial<Record<Ga4EventName, boolean>> | undefined) {
  enabledEvents = events || {};
}

function isEnabled(event: Ga4EventName): boolean {
  return enabledEvents[event] !== false;
}

export interface Ga4Item {
  item_id: string;
  item_name: string;
  price: number;
  quantity?: number;
  item_brand?: string;
  item_category?: string;
  item_variant?: string;
  item_list_id?: string;
  item_list_name?: string;
  index?: number;
  discount?: number;
}

// `event` is checked against the per-tenant toggles set by configureGa4().
// Pass null for events that aren't user-toggleable (e.g. select_item,
// add_shipping_info — extra GA4-spec events beyond the configurable set)
// so they always fire.
function push(event: Ga4EventName | null, payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  if (event && !isEnabled(event)) return;
  window.dataLayer = window.dataLayer || [];
  // Reset the ecommerce object first — GTM's own documented pattern —
  // so fields from a previous event (e.g. a prior page's item list)
  // can't leak into this one via variable inheritance.
  window.dataLayer.push({ ecommerce: null });
  window.dataLayer.push(payload);
}

// Effective unit price — sale price when on sale, else regular/price.
function effectivePrice(p: { price: string; salePrice: string; onSale: boolean }) {
  const n = p.onSale ? Number(p.salePrice) : Number(p.price);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Product / ProductDetail → GA4 item. Used for view_item_list, view_item,
 * add_to_cart (when adding straight from a product card/detail page).
 */
export function productToItem(
  product: Product | ProductDetail,
  opts: { index?: number; listId?: string; listName?: string; quantity?: number } = {},
): Ga4Item {
  return {
    item_id: String(product.id),
    item_name: product.name,
    price: effectivePrice(product),
    quantity: opts.quantity,
    item_category: product.categories?.[0]?.name || undefined,
    item_list_id: opts.listId,
    item_list_name: opts.listName,
    index: opts.index,
    discount:
      product.onSale && Number(product.regularPrice) > 0
        ? +(Number(product.regularPrice) - Number(product.salePrice)).toFixed(2)
        : undefined,
  };
}

/** CartLine → GA4 item. Used for add_to_cart/remove_from_cart from cart
 *  mutations, and for begin_checkout/purchase (built from the cart). */
export function cartLineToItem(line: CartLine, quantity?: number): Ga4Item {
  return {
    item_id: String(line.productId),
    item_name: line.name,
    price: line.unitPrice,
    quantity: quantity ?? line.qty,
    item_category: line.category || undefined,
    item_variant: line.variantLabel || undefined,
  };
}

function currency() {
  return 'BDT';
}

export function trackPageView(path: string, title?: string) {
  push('page_view', { event: 'page_view', page_path: path, page_title: title });
}

export function trackViewItemList(
  products: Product[],
  list: { id: string; name: string },
) {
  if (!products.length) return;
  push('view_item_list', {
    event: 'view_item_list',
    ecommerce: {
      item_list_id: list.id,
      item_list_name: list.name,
      items: products.map((p, i) =>
        productToItem(p, { index: i, listId: list.id, listName: list.name }),
      ),
    },
  });
}

// select_item isn't one of the toggleable events (not in the required
// set) — always fires when called, same as add_shipping_info below.
export function trackSelectItem(
  product: Product,
  list: { id: string; name: string },
  index?: number,
) {
  push(null, {
    event: 'select_item',
    ecommerce: {
      item_list_id: list.id,
      item_list_name: list.name,
      items: [productToItem(product, { index, listId: list.id, listName: list.name })],
    },
  });
}

export function trackViewItem(product: Product | ProductDetail) {
  const item = productToItem(product, { quantity: 1 });
  push('view_item', {
    event: 'view_item',
    ecommerce: {
      currency: currency(),
      value: item.price,
      items: [item],
    },
  });
}

export function trackAddToCart(
  product: Product | ProductDetail,
  quantity: number,
  variantLabel?: string,
) {
  const item = productToItem(product, { quantity });
  if (variantLabel) item.item_variant = variantLabel;
  push('add_to_cart', {
    event: 'add_to_cart',
    ecommerce: {
      currency: currency(),
      value: +(item.price * quantity).toFixed(2),
      items: [item],
    },
  });
}

/** For cart-line based add/remove (qty stepper, reorder, wishlist). */
export function trackAddToCartFromLine(line: CartLine, deltaQty: number) {
  const item = cartLineToItem(line, deltaQty);
  push('add_to_cart', {
    event: 'add_to_cart',
    ecommerce: {
      currency: currency(),
      value: +(line.unitPrice * deltaQty).toFixed(2),
      items: [item],
    },
  });
}

export function trackRemoveFromCart(line: CartLine, deltaQty: number) {
  const item = cartLineToItem(line, deltaQty);
  push('remove_from_cart', {
    event: 'remove_from_cart',
    ecommerce: {
      currency: currency(),
      value: +(line.unitPrice * deltaQty).toFixed(2),
      items: [item],
    },
  });
}

export function trackViewCart(lines: CartLine[], subtotal: number) {
  if (!lines.length) return;
  push('view_cart', {
    event: 'view_cart',
    ecommerce: {
      currency: currency(),
      value: +subtotal.toFixed(2),
      items: lines.map((l) => cartLineToItem(l)),
    },
  });
}

export function trackBeginCheckout(lines: CartLine[], value: number) {
  if (!lines.length) return;
  push('begin_checkout', {
    event: 'begin_checkout',
    ecommerce: {
      currency: currency(),
      value: +value.toFixed(2),
      items: lines.map((l) => cartLineToItem(l)),
    },
  });
}

export function trackAddPaymentInfo(
  lines: CartLine[],
  value: number,
  paymentType: string,
) {
  if (!lines.length) return;
  push('add_payment_info', {
    event: 'add_payment_info',
    ecommerce: {
      currency: currency(),
      value: +value.toFixed(2),
      payment_type: paymentType,
      items: lines.map((l) => cartLineToItem(l)),
    },
  });
}

// add_shipping_info isn't one of the toggleable events (not in the
// required set) — always fires when called.
export function trackAddShippingInfo(
  lines: CartLine[],
  value: number,
  shippingTier: string,
) {
  if (!lines.length) return;
  push(null, {
    event: 'add_shipping_info',
    ecommerce: {
      currency: currency(),
      value: +value.toFixed(2),
      shipping_tier: shippingTier,
      items: lines.map((l) => cartLineToItem(l)),
    },
  });
}

// Lead-capture popup (add to cart → discount for email/phone). Neither
// event is in the toggleable set (GA4_EVENT_NAMES) — same "always fires"
// treatment as trackAddShippingInfo above. generate_lead is GA4's
// STANDARD lead-event name, so it lights up GA4's built-in lead reports
// without any custom-event configuration on the merchant's end.
export function trackLeadPopupShown() {
  push(null, { event: 'lead_popup_shown' });
}

export function trackLeadCaptured() {
  push(null, { event: 'generate_lead' });
}

export interface Ga4PurchaseUserData {
  /** SHA-256 hashed — set when Enhanced Conversions is on for the tenant.
   *  See lib/trackingHash.ts. */
  email_hash?: string;
  phone_hash?: string;
  first_name_hash?: string;
  last_name_hash?: string;
  /** Plain-text mirrors of the hashed fields above — sent alongside the
   *  hashes (not a Google Enhanced Conversions field; a custom addition
   *  for tenants doing their own dataLayer-based CRM/analytics matching).
   *  Enhanced Conversions itself only reads the *_hash fields. */
  email?: string;
  first_name?: string;
  last_name?: string;
}

export function trackPurchase(params: {
  orderId: string;
  lines: CartLine[];
  shipping: number;
  total: number;
  userData?: Ga4PurchaseUserData;
  /** Our own Mongo identifiers — custom fields, not part of the GA4 spec,
   *  for cross-referencing a dataLayer purchase event back to the exact
   *  MongoDB order/customer record. Omitted when unavailable. */
  customerId?: string | null;
  mongoOrderId?: string | null;
}) {
  const { orderId, lines, shipping, total, userData, customerId, mongoOrderId } = params;
  if (!lines.length) return;
  push('purchase', {
    event: 'purchase',
    ecommerce: {
      transaction_id: orderId,
      currency: currency(),
      value: +total.toFixed(2),
      shipping: +shipping.toFixed(2),
      tax: 0,
      items: lines.map((l) => cartLineToItem(l)),
    },
    // Enhanced Conversions — GTM's "Google tag: Enhanced conversions"
    // setting reads user_data off the dataLayer event in this shape.
    ...(userData ? { user_data: userData } : {}),
    ...(customerId ? { customer_id: customerId } : {}),
    ...(mongoOrderId ? { mongo_order_id: mongoOrderId } : {}),
  });
}
