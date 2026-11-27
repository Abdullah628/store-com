/**
 * Client-side API helpers. Anything callable from a 'use client'
 * component lives here so it doesn't drag lib/api.ts (which uses
 * next/headers and is server-only) into the client bundle.
 *
 * Requests go through the storefront's own Next.js host (same-origin,
 * proxied to the backend). Because the storefront host's subdomain
 * isn't always the company slug, we also forward the tenant slug
 * (rendered into a <meta> by the layout) via X-Tenant-Slug so the
 * backend resolves the right tenant.
 */

import type { Product } from './types';

// JSON POST headers including the tenant slug from the page <meta>.
function jsonHeaders(): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof document !== 'undefined') {
    const slug = document
      .querySelector('meta[name="x-tenant-slug"]')
      ?.getAttribute('content');
    if (slug) h['X-Tenant-Slug'] = slug;
  }
  return h;
}

// A stable, anonymous per-browser id. Persisted in localStorage so the
// backend can dedup views and make "love" a true once-per-visitor
// toggle. It's not personally identifying — just a random uuid — and the
// server only ever stores a hash of it.
export function getVisitorId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let id = localStorage.getItem('bb-visitor-id');
    if (!id) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `v_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      localStorage.setItem('bb-visitor-id', id);
    }
    return id;
  } catch {
    return '';
  }
}

export async function postProductReview(
  slug: string,
  payload: {
    reviewer: string;
    email: string;
    rating: number;
    content: string;
  },
): Promise<{ approved: boolean; message: string }> {
  const res = await fetch(
    `/api/public/storefront/products/${encodeURIComponent(slug)}/reviews`,
    {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Failed to submit review.');
  return data;
}

// ─── Product engagement (views + heart reactions) ───────────────────
export interface ProductEngagement {
  views: number;
  reactions: number;
  reacted: boolean;
}

// Record one product view (fire-and-forget on the product page). Sends the
// stable visitor id so the backend counts one view per browser. Returns the
// authoritative counts so the UI can correct any ISR-stale seed.
export async function recordProductView(
  slug: string,
): Promise<ProductEngagement | null> {
  try {
    const res = await fetch(
      `/api/public/storefront/products/${encodeURIComponent(slug)}/view`,
      {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ visitorId: getVisitorId() }),
      },
    );
    if (!res.ok) return null;
    return (await res.json()) as ProductEngagement;
  } catch {
    return null;
  }
}

// Toggle the visitor's heart reaction. `react` sets the direction
// explicitly (true = react, false = un-react).
export async function reactToProduct(
  slug: string,
  react: boolean,
): Promise<ProductEngagement | null> {
  try {
    const res = await fetch(
      `/api/public/storefront/products/${encodeURIComponent(slug)}/react`,
      {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ react, visitorId: getVisitorId() }),
      },
    );
    if (!res.ok) return null;
    return (await res.json()) as ProductEngagement;
  } catch {
    return null;
  }
}

// Read current counts + whether THIS visitor already reacted.
export async function getProductStats(
  slug: string,
): Promise<ProductEngagement | null> {
  try {
    const vid = encodeURIComponent(getVisitorId());
    const res = await fetch(
      `/api/public/storefront/products/${encodeURIComponent(slug)}/stats?visitorId=${vid}`,
      { headers: jsonHeaders() },
    );
    if (!res.ok) return null;
    return (await res.json()) as ProductEngagement;
  } catch {
    return null;
  }
}

export interface PlaceOrderPayload {
  customer: {
    fullName: string;
    phoneNumber: string;
    email?: string;
    address: string;
    cityArea: string;
    orderNote?: string;
  };
  items: { productId: number; quantity: number; variationId?: number }[];
  paymentMethod: 'cod' | 'other';
  baby?: { name?: string; gender?: string; dob?: string };
  /** District-based delivery charge computed on the client. The backend
   *  re-derives it from the district as the source of truth, but we send it
   *  so the order total matches what the shopper saw. */
  deliveryCharge?: number;
  /** First-touch order source (referrer / UTM). Stamped by the backend as
   *  WooCommerce order-attribution meta so the portal's Origin column works. */
  attribution?: {
    source_type: string;
    referrer?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    landing?: string;
    at?: string;
  };
  /** A validated coupon code (see validateCoupon()). The backend re-validates
   *  it server-side as the source of truth — this is just what the shopper
   *  applied at checkout. */
  couponCode?: string;
  /** This browser's anonymous cart-sync session id (getVisitorId()) — lets
   *  the backend flip the matching Cart row to 'ordered' (see cart.model.js). */
  sessionId?: string;
}

export interface PlaceOrderResult {
  ok: boolean;
  orderId: number;
  orderNumber: string;
  /** Mongo ObjectId of our internal order record — null if unavailable
   *  (tenant has no DB-first writeback, or the order went straight to Woo). */
  mongoOrderId: string | null;
  /** Mongo ObjectId of the matched/created Customer record — null if no
   *  customer could be resolved from the order's phone number. */
  customerId: string | null;
  token: string;
  pendingWoo: boolean;
}

// Guest checkout — creates the order via the backend (DB-first; the backend
// writes our DB immediately and syncs to WooCommerce in the background).
/**
 * A checkout failure that carries the backend's machine-readable reason.
 * `code: 'coupon_rejected'` means the coupon was valid when the shopper
 * applied it but not at order time (e.g. it's first-order-only and the
 * phone they entered belongs to a returning customer) — the order was NOT
 * created, so the checkout can drop the coupon and let them confirm the
 * corrected total.
 */
export class CheckoutError extends Error {
  code?: string;
  couponCode?: string;
  total?: number;
  constructor(message: string, extra: { code?: string; couponCode?: string; total?: number } = {}) {
    super(message);
    this.name = 'CheckoutError';
    Object.assign(this, extra);
  }
}

export async function placeOrder(
  payload: PlaceOrderPayload,
): Promise<PlaceOrderResult> {
  const res = await fetch('/api/public/orders', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CheckoutError(
      data?.error || 'Could not place your order. Please try again.',
      { code: data?.code, couponCode: data?.couponCode, total: data?.total },
    );
  }
  return data;
}

// Debounced cart sync so the portal can see live/abandoned cart activity
// (see backend cart.model.js / carts.controller.js). Fire-and-forget by
// design — never throws, mirrors the resilience posture of the existing
// view/impression beacons in this file.
export async function syncCart(
  sessionId: string,
  lines: unknown,
  identity?: { fullName?: string; email?: string; phone?: string },
): Promise<void> {
  try {
    await fetch('/api/public/storefront/cart/sync', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ sessionId, lines, identity }),
    });
  } catch {
    // best-effort — a failed sync must never surface to the shopper
  }
}

export interface LeadCaptureResult {
  ok: boolean;
  coupon: { code: string; type: 'percentage' | 'fixed' | 'free_shipping'; value: number } | null;
  customer: { fullName: string; email: string; phone: string };
}

// Submits the discount popup's email+phone. On success the backend also
// sets a scoped session cookie (see backend's customerSession.service.js)
// — nothing further to do here for "login" beyond what the caller does
// with the returned coupon/customer (saveProfile/saveActiveCoupon in
// lib/account.ts).
export async function captureLead(
  email: string,
  phone: string,
  fullName?: string,
  campaignId?: string,
): Promise<LeadCaptureResult> {
  const res = await fetch('/api/public/storefront/lead-capture', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ email, phone, fullName, sessionId: getVisitorId(), campaignId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || 'Could not submit — try again.');
  }
  return data;
}

export interface SessionInfo {
  signedIn: boolean;
  customer?: { fullName: string; email: string; phone: string; district: string; address: string };
  activeCoupon?: { code: string; type: 'percentage' | 'fixed' | 'free_shipping'; value: number } | null;
}

// Resyncs the scoped session on load (see CustomerSessionBootstrap) —
// defensive: the cookie may have survived a localStorage clear, or vice
// versa. Never throws; a failed check just means "not signed in" as far
// as the UI is concerned.
export async function getSession(): Promise<SessionInfo> {
  try {
    const res = await fetch('/api/public/storefront/session/me', {
      headers: jsonHeaders(),
    });
    if (!res.ok) return { signedIn: false };
    return await res.json();
  } catch {
    return { signedIn: false };
  }
}

export interface CouponValidationResult {
  eligible: boolean;
  reason: string;
  discountAmount: number;
}

// Validates a coupon code against the current cart. Never throws on an
// ineligible/not-found code — that's a normal `{eligible:false, reason}`
// result the caller shows inline, not an error state.
export async function validateCoupon(
  code: string,
  subtotal: number,
  contact?: { email?: string; phone?: string },
): Promise<CouponValidationResult> {
  const res = await fetch('/api/public/coupons/validate', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({
      code,
      subtotal,
      email: contact?.email,
      phone: contact?.phone,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { eligible: false, reason: data?.reason || 'Could not check this code.', discountAmount: 0 };
  }
  return {
    eligible: !!data.eligible,
    reason: data.reason || '',
    discountAmount: Number(data.discountAmount) || 0,
  };
}

export async function postContactMessage(payload: {
  name: string;
  email: string;
  phone?: string;
  orderNumber?: string;
  country?: string;
  message: string;
}): Promise<{ ok: boolean; message: string }> {
  const res = await fetch('/api/public/storefront/contact', {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Failed to send message.');
  return data;
}

export async function postBlogComment(
  slug: string,
  payload: { name: string; email: string; content: string },
): Promise<{ approved: boolean; message: string }> {
  const res = await fetch(
    `/api/public/storefront/blog/${encodeURIComponent(slug)}/comments`,
    {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Failed to post comment.');
  return data;
}

// Count one article-detail view (fire-and-forget on the post page).
// Sends the stable visitor id so the backend only counts one view per
// browser and can tell us whether this visitor already loved the post.
export async function recordBlogView(
  slug: string,
): Promise<{ views: number; loveCount: number; youLoved?: boolean } | null> {
  try {
    const res = await fetch(
      `/api/public/storefront/blog/${encodeURIComponent(slug)}/view`,
      {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ visitorId: getVisitorId() }),
      },
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Count card impressions for the posts shown in a list.
export async function recordBlogImpressions(slugs: string[]): Promise<void> {
  if (!slugs.length) return;
  try {
    await fetch('/api/public/storefront/blog/impressions', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ slugs }),
      keepalive: true,
    });
  } catch {
    /* best-effort */
  }
}

// Count product-card impressions for a batch of products shown in a list.
// Fire-and-forget; not deduped (every render of the card row counts once).
export async function recordProductImpressions(
  productIds: number[],
): Promise<void> {
  const ids = productIds.filter((n) => Number.isFinite(n) && n !== 0);
  if (!ids.length) return;
  try {
    await fetch('/api/public/storefront/products/impressions', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ productIds: ids }),
      keepalive: true,
    });
  } catch {
    /* best-effort */
  }
}

// Toggle a love reaction. delta is +1 (love) or -1 (un-love). Sends the
// visitor id so the reaction is idempotent per browser — the count can't
// be inflated by repeat taps or a second device. Returns the server's
// authoritative loveCount + whether this visitor now has a love.
export async function reactToBlogPost(
  slug: string,
  delta: 1 | -1,
): Promise<{ loveCount: number; youLoved?: boolean } | null> {
  try {
    const res = await fetch(
      `/api/public/storefront/blog/${encodeURIComponent(slug)}/react`,
      {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ delta, visitorId: getVisitorId() }),
      },
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ─── Topbar search autocomplete ──────────────────────────────────────
export interface SearchSuggestItem {
  id: number;
  name: string;
  slug: string;
  price: string;
  regularPrice: string;
  salePrice: string;
  onSale: boolean;
  stockStatus: string;
  stockQuantity: number | null;
  image: { src: string; alt: string } | null;
}

// Catalogue lookup for the shop page's "Recently Viewed" row. Fetched in
// the browser, and only once we know the visitor has viewed something —
// shipping it inside every /shop HTML response cost ~70 KB (100 products)
// on the page's critical path, for a row most visitors (fresh ad clicks)
// never see.
export async function fetchProductPool(limit = 100): Promise<Product[]> {
  try {
    const res = await fetch(`/api/public/storefront/products?perPage=${limit}`, {
      headers: jsonHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

// Live-typing suggestions for the topbar search box. Results already
// come back relevance-ranked (closest match first) from the backend —
// this just fetches and caps to a small payload for fast round-trips.
export async function fetchSearchSuggestions(
  q: string,
  signal?: AbortSignal,
): Promise<SearchSuggestItem[]> {
  const query = q.trim();
  if (!query) return [];
  try {
    const res = await fetch(
      `/api/public/storefront/search/suggest?q=${encodeURIComponent(query)}&limit=8`,
      { headers: jsonHeaders(), signal },
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.items) ? data.items : [];
  } catch {
    return [];
  }
}

export async function notifyRestock(
  slug: string,
  email: string,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(
    `/api/public/storefront/products/${encodeURIComponent(slug)}/notify-restock`,
    {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ email }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Could not save your request.');
  return data;
}
