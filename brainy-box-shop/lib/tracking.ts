'use client';

/**
 * Single entry point every call site uses — fires GA4 (via GTM's
 * dataLayer) AND the Meta/TikTok pixels (direct) for the same commerce
 * moment, so product cards / cart / checkout only need one import instead
 * of coordinating 3 tracking modules individually.
 */

import type { Product, ProductDetail } from './types';
import type { CartLine } from './cart';
import * as ga4 from './ga4';
import * as pixels from './pixels';
import { hashEmail, hashPhone, hashText } from './trackingHash';

export type { Ga4EventName } from './ga4';

let enhancedConversionsOn = false;

/** Called once from the root layout alongside configureGa4()/configurePixels(). */
export function configureTracking(opts: { enhancedConversions: boolean }) {
  enhancedConversionsOn = opts.enhancedConversions;
}

export function trackPageView(path: string, title?: string) {
  ga4.trackPageView(path, title);
  pixels.pixelPageView();
}

export function trackViewItemList(products: Product[], list: { id: string; name: string }) {
  ga4.trackViewItemList(products, list);
  pixels.pixelViewItemList(products, list.name);
}

export function trackViewItem(product: Product | ProductDetail) {
  ga4.trackViewItem(product);
  pixels.pixelViewItem(product);
}

export function trackAddToCart(product: Product | ProductDetail, quantity: number, variantLabel?: string) {
  ga4.trackAddToCart(product, quantity, variantLabel);
  pixels.pixelAddToCart(product, quantity);
}

export function trackAddToCartFromLine(line: CartLine, deltaQty: number) {
  ga4.trackAddToCartFromLine(line, deltaQty);
  pixels.pixelAddToCartFromLine(line, deltaQty);
}

export function trackRemoveFromCart(line: CartLine, deltaQty: number) {
  ga4.trackRemoveFromCart(line, deltaQty);
  // Meta/TikTok have no standard "remove from cart" event — GA4-only.
}

export function trackViewCart(lines: CartLine[], subtotal: number) {
  ga4.trackViewCart(lines, subtotal);
  pixels.pixelViewCart(lines);
}

export function trackBeginCheckout(lines: CartLine[], value: number) {
  ga4.trackBeginCheckout(lines, value);
  pixels.pixelBeginCheckout(lines);
}

export function trackAddPaymentInfo(lines: CartLine[], value: number, paymentType: string) {
  ga4.trackAddPaymentInfo(lines, value, paymentType);
  // Meta/TikTok have no standard "add payment info" event — GA4-only.
}

// Lead-capture popup (add to cart → discount for email/phone).
export function trackLeadPopupShown() {
  ga4.trackLeadPopupShown();
  // Meta/TikTok have no standard "form shown" event — GA4-only.
}

export function trackLeadCaptured() {
  ga4.trackLeadCaptured();
  pixels.pixelLeadCaptured();
}

/**
 * purchase — the one event Enhanced Conversions attaches hashed
 * customer data to. Hashing is async (Web Crypto), so this function is
 * async too; callers await it right after a successful order (already
 * an async flow in checkout, so this doesn't change call-site shape).
 *
 * user_data carries both the plain-text and SHA-256 hashed form of each
 * customer field (name/email), plus our own Mongo customer/order ids as
 * separate custom fields — none of this is gated behind the Enhanced
 * Conversions toggle (that toggle only controls whether Google Ads reads
 * the *_hash fields for ad matching); we always send it when the data is
 * available so any GTM tag can use it.
 */
export async function trackPurchase(params: {
  orderId: string;
  lines: CartLine[];
  shipping: number;
  total: number;
  customer?: { email?: string; phone?: string; firstName?: string; lastName?: string };
  customerId?: string | null;
  mongoOrderId?: string | null;
}) {
  const { orderId, lines, shipping, total, customer, customerId, mongoOrderId } = params;
  let userData: ga4.Ga4PurchaseUserData | undefined;
  if (enhancedConversionsOn && customer) {
    const [emailHash, phoneHash, firstNameHash, lastNameHash] = await Promise.all([
      hashEmail(customer.email),
      hashPhone(customer.phone),
      hashText(customer.firstName),
      hashText(customer.lastName),
    ]);
    if (emailHash || phoneHash || firstNameHash || lastNameHash) {
      userData = {
        ...(emailHash ? { email_hash: emailHash } : {}),
        ...(phoneHash ? { phone_hash: phoneHash } : {}),
        ...(firstNameHash ? { first_name_hash: firstNameHash } : {}),
        ...(lastNameHash ? { last_name_hash: lastNameHash } : {}),
        ...(customer.email ? { email: customer.email } : {}),
        ...(customer.firstName ? { first_name: customer.firstName } : {}),
        ...(customer.lastName ? { last_name: customer.lastName } : {}),
      };
    }
  }
  ga4.trackPurchase({ orderId, lines, shipping, total, userData, customerId, mongoOrderId });
  pixels.pixelPurchase(lines, total);
}
