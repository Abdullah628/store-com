'use client';

/**
 * Meta Pixel + TikTok Pixel — loaded directly (their own base scripts,
 * mounted in app/layout.tsx when the tenant has set an ID), independent
 * of whether GTM is configured or working. The same ecommerce moments
 * already tracked for GA4 (lib/ga4.ts) are translated to each platform's
 * own event names/shapes here, so a merchant gets all three (GA4, Meta,
 * TikTok) from one set of call sites — nobody has to build GTM tags to
 * get Meta/TikTok working, though they still can if they prefer routing
 * through GTM instead of the direct pixel IDs.
 *
 * Per-event on/off (configureGa4's `enabledEvents`) applies here too —
 * one toggle per GA4 event name governs all three destinations.
 */

import type { Product, ProductDetail } from './types';
import type { CartLine } from './cart';
import type { Ga4EventName } from './ga4';

let pixelsEnabled: Partial<Record<Ga4EventName, boolean>> = {};
let metaActive = false;
let tiktokActive = false;

export function configurePixels(opts: {
  events: Partial<Record<Ga4EventName, boolean>> | undefined;
  hasMeta: boolean;
  hasTiktok: boolean;
}) {
  pixelsEnabled = opts.events || {};
  metaActive = opts.hasMeta;
  tiktokActive = opts.hasTiktok;
}

function isEnabled(event: Ga4EventName): boolean {
  return pixelsEnabled[event] !== false;
}

function currency() {
  return 'BDT';
}

function effectivePrice(p: { price: string; salePrice: string; onSale: boolean }) {
  const n = p.onSale ? Number(p.salePrice) : Number(p.price);
  return Number.isFinite(n) ? n : 0;
}

function fbq(event: string, params: Record<string, unknown>) {
  if (typeof window === 'undefined' || !window.fbq) return;
  window.fbq('track', event, params);
}

function ttq(event: string, params: Record<string, unknown>) {
  if (typeof window === 'undefined' || !window.ttq) return;
  window.ttq.track(event, params);
}

function dispatch(event: Ga4EventName, meta: () => [string, Record<string, unknown>], tiktok: () => [string, Record<string, unknown>]) {
  if (!isEnabled(event)) return;
  if (metaActive) {
    const [name, params] = meta();
    fbq(name, params);
  }
  if (tiktokActive) {
    const [name, params] = tiktok();
    ttq(name, params);
  }
}

function contentsFromProduct(product: Product | ProductDetail, quantity = 1) {
  return {
    contents: [
      { id: product.sku || String(product.id), quantity, item_price: effectivePrice(product) },
    ],
    content_ids: [product.sku || String(product.id)],
    content_type: 'product',
    value: +(effectivePrice(product) * quantity).toFixed(2),
    currency: currency(),
  };
}

function contentsFromLines(lines: CartLine[]) {
  return {
    contents: lines.map((l) => ({ id: String(l.productId), quantity: l.qty, item_price: l.unitPrice })),
    content_ids: lines.map((l) => String(l.productId)),
    content_type: 'product',
    value: +lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0).toFixed(2),
    currency: currency(),
  };
}

export function pixelPageView() {
  if (!isEnabled('page_view')) return;
  if (metaActive) fbq('PageView', {});
  if (tiktokActive && window.ttq) window.ttq.page();
}

export function pixelViewItemList(products: (Product | ProductDetail)[], listName: string) {
  dispatch(
    'view_item_list',
    () => ['ViewContent', { content_category: listName, contents: products.map((p) => ({ id: p.sku || String(p.id), quantity: 1 })) }],
    () => ['ViewContent', { content_category: listName }],
  );
}

export function pixelViewItem(product: Product | ProductDetail) {
  dispatch(
    'view_item',
    () => ['ViewContent', contentsFromProduct(product)],
    () => ['ViewContent', contentsFromProduct(product)],
  );
}

export function pixelAddToCart(product: Product | ProductDetail, quantity: number) {
  dispatch(
    'add_to_cart',
    () => ['AddToCart', contentsFromProduct(product, quantity)],
    () => ['AddToCart', contentsFromProduct(product, quantity)],
  );
}

export function pixelAddToCartFromLine(line: CartLine, deltaQty: number) {
  dispatch(
    'add_to_cart',
    () => ['AddToCart', contentsFromLines([{ ...line, qty: deltaQty }])],
    () => ['AddToCart', contentsFromLines([{ ...line, qty: deltaQty }])],
  );
}

export function pixelViewCart(lines: CartLine[]) {
  if (!lines.length) return;
  dispatch(
    'view_cart',
    () => ['ViewContent', contentsFromLines(lines)],
    () => ['ViewContent', contentsFromLines(lines)],
  );
}

export function pixelBeginCheckout(lines: CartLine[]) {
  if (!lines.length) return;
  dispatch(
    'begin_checkout',
    () => ['InitiateCheckout', contentsFromLines(lines)],
    () => ['InitiateCheckout', contentsFromLines(lines)],
  );
}

// Meta/TikTok Purchase/CompletePayment events don't take a transaction-id
// param (unlike GA4's purchase.transaction_id) — dedup on their side is
// event-id based, which fbq()/ttq() handle internally.
export function pixelPurchase(lines: CartLine[], total: number) {
  if (!lines.length) return;
  dispatch(
    'purchase',
    () => ['Purchase', { ...contentsFromLines(lines), value: +total.toFixed(2), currency: currency() }],
    () => ['CompletePayment', { ...contentsFromLines(lines), value: +total.toFixed(2), currency: currency() }],
  );
}

// Lead-capture popup — not in the toggleable event set, so this skips
// dispatch()'s isEnabled() gate and fires directly whenever a pixel is
// configured (same "always fires" treatment ga4.ts gives this event via
// push(null, ...)). Meta's standard Lead event and TikTok's standard
// CompleteRegistration event, so both platforms' built-in lead reporting
// picks these up without custom-event setup.
export function pixelLeadCaptured() {
  if (metaActive) fbq('Lead', {});
  if (tiktokActive) ttq('CompleteRegistration', {});
}
