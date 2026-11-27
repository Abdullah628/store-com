'use client';

import type { CartLine, CartLineInput } from '@/lib/cart';

/**
 * "Buy Now" bypasses the persistent cart entirely. Instead of adding the
 * product to the cart (which would linger there afterwards), we stash a
 * single one-off line in sessionStorage and send the shopper to
 * /checkout?buynow=1. The checkout page reads THIS line as the order's
 * items and never touches the cart. It's sessionStorage (not localStorage)
 * so it naturally clears when the tab closes and doesn't leak across visits.
 */

const BUYNOW_KEY = 'bb_buynow_v1';

// Reuse the cart's line-normalisation shape so the checkout can treat a
// buy-now line and a cart line identically.
function makeKey(item: CartLineInput): string {
  return [item.productId, item.variantId || 0, item.variantLabel || ''].join('|');
}

export function setBuyNowItem(item: CartLineInput): void {
  if (typeof window === 'undefined') return;
  const line: CartLine = {
    key: makeKey(item),
    productId: item.productId,
    variantId: item.variantId || 0,
    slug: item.slug,
    name: item.name,
    imageSrc: item.imageSrc || '',
    imageAlt: item.imageAlt || item.name,
    unitPrice: item.unitPrice,
    variantLabel: item.variantLabel || '',
    category: item.category || '',
    qty: Math.max(1, item.qty || 1),
  };
  try {
    sessionStorage.setItem(BUYNOW_KEY, JSON.stringify(line));
  } catch {
    /* private mode / quota — ignore */
  }
}

export function getBuyNowItem(): CartLine | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(BUYNOW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.productId && parsed.qty > 0) return parsed as CartLine;
  } catch {
    /* ignore */
  }
  return null;
}

export function clearBuyNowItem(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(BUYNOW_KEY);
  } catch {
    /* ignore */
  }
}
