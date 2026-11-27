'use client';

/**
 * Lightweight, privacy-first "My Account" for guest shoppers.
 *
 * There's no password login. Instead, after each successful checkout we
 * save that order's TOKEN (+ a small summary) in this browser, plus a saved
 * profile (name/phone/address) for faster re-checkout. "My Account" then
 * lists only the orders placed FROM THIS BROWSER and looks up their latest
 * status by token — so nobody can see another person's orders, and no data
 * leaves the device except the token lookup the shopper already owns.
 */

const ORDERS_KEY = 'bb_orders_v1';
const PROFILE_KEY = 'bb_profile_v1'; // shared with the account page's profile form

export interface SavedProfile {
  fullName: string;
  email: string;
  phone: string;
  district: string;
  address: string;
}

export interface SavedOrder {
  token: string;
  number: string;
  placedAt: string; // ISO
  total: string;
  itemCount: number;
  firstItem?: string;
}

// ─── Order tokens ──────────────────────────────────────────────────

export function saveOrderToken(order: SavedOrder): void {
  if (typeof window === 'undefined') return;
  try {
    const list = getSavedOrders();
    // De-dupe by token, newest first.
    const next = [order, ...list.filter((o) => o.token !== order.token)].slice(0, 50);
    localStorage.setItem(ORDERS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

export function getSavedOrders(): SavedOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearSavedOrders(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(ORDERS_KEY);
  } catch {
    /* ignore */
  }
}

// ─── Saved profile ("logged in" identity) ──────────────────────────

const EMPTY_PROFILE: SavedProfile = {
  fullName: '',
  email: '',
  phone: '',
  district: '',
  address: '',
};

export function getProfile(): SavedProfile {
  if (typeof window === 'undefined') return { ...EMPTY_PROFILE };
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? { ...EMPTY_PROFILE, ...JSON.parse(raw) } : { ...EMPTY_PROFILE };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export function saveProfile(p: Partial<SavedProfile>): void {
  if (typeof window === 'undefined') return;
  try {
    const merged = { ...getProfile(), ...p };
    localStorage.setItem(PROFILE_KEY, JSON.stringify(merged));
    // Notify same-tab listeners (the header) that the identity changed.
    window.dispatchEvent(new Event('bb-account-changed'));
  } catch {
    /* ignore */
  }
}

export function clearProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PROFILE_KEY);
    window.dispatchEvent(new Event('bb-account-changed'));
  } catch {
    /* ignore */
  }
}

// "Logged in" = we have a saved name or phone from a past checkout.
export function isSignedIn(): boolean {
  const p = getProfile();
  return !!(p.fullName?.trim() || p.phone?.trim());
}

// ─── Active coupon (from the lead-capture popup) ────────────────────
// Additive to the account concept above: a personal single-use code
// issued after a popup signup (see lib/clientApi.ts's captureLead()).
// Kept separate from SavedProfile so it can be cleared independently
// once used/expired without touching the shopper's saved identity.

const ACTIVE_COUPON_KEY = 'bb_active_coupon_v1';

export interface ActiveCoupon {
  code: string;
  type: 'percentage' | 'fixed' | 'free_shipping';
  value: number;
}

export function saveActiveCoupon(coupon: ActiveCoupon | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (coupon) localStorage.setItem(ACTIVE_COUPON_KEY, JSON.stringify(coupon));
    else localStorage.removeItem(ACTIVE_COUPON_KEY);
    window.dispatchEvent(new Event('bb-account-changed'));
  } catch {
    /* ignore */
  }
}

export function getActiveCoupon(): ActiveCoupon | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVE_COUPON_KEY);
    return raw ? (JSON.parse(raw) as ActiveCoupon) : null;
  } catch {
    return null;
  }
}

// ─── Popup offer already taken ─────────────────────────────────────
// Once the shopper has claimed the popup's coupon, applied a coupon at
// checkout, or ordered with one, the offer is not advertised to them any
// more — no popup, no "% OFF" badge or offer strip on product pages.

// Set by the lead-capture popup when the shopper submits the form.
export const LEAD_CAPTURED_KEY = 'bb_lead_captured_v1';
const OFFER_USED_KEY = 'bb_offer_used_v1';

export function markOfferUsed(): void {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(OFFER_USED_KEY)) return;
    localStorage.setItem(OFFER_USED_KEY, '1');
    window.dispatchEvent(new Event('bb-account-changed'));
  } catch {
    /* ignore */
  }
}

export function hasUsedOffer(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!(
      localStorage.getItem(OFFER_USED_KEY) ||
      localStorage.getItem(LEAD_CAPTURED_KEY) ||
      getActiveCoupon()
    );
  } catch {
    return false;
  }
}

// Clears the whole local identity (profile + order history). Used by the
// header "Log out" control.
export function signOut(): void {
  clearProfile();
  clearSavedOrders();
}

// ─── Server order lookup (by token) ────────────────────────────────

export interface OrderStatus {
  token: string;
  number: string;
  status: string;
  date: string | null;
  total: string;
  // Same breakdown as the order emails and invoice. Optional so an older
  // API response without it still renders (the card falls back to total).
  money?: {
    subtotal: number;
    discount: number;
    couponCode: string;
    delivery: number;
    freeDelivery: boolean;
    fees: number;
    tax?: number;
    total: number;
  };
  currency: string;
  itemCount: number;
  items: {
    name: string;
    quantity: number;
    total: string;
    image?: string;
    productId: number;
    variationId: number;
    unitPrice: number;
  }[];
  phone: string;
  consignmentId: string;
  shipped: boolean;
  pathaoStatus: string;
}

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

// Fetch the latest status for a batch of order tokens (the ones saved in
// this browser). Missing / cancelled orders are simply omitted.
export async function fetchOrderStatuses(
  tokens: string[],
): Promise<OrderStatus[]> {
  if (!tokens.length) return [];
  try {
    const res = await fetch('/api/public/storefront/orders', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ tokens }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.items) ? (data.items as OrderStatus[]) : [];
  } catch {
    return [];
  }
}

// Build the public Pathao tracking URL for a shipped order.
export function trackingUrl(
  companyId: string,
  consignmentId: string,
  phone: string,
): string {
  const p = phone ? `?phone=${encodeURIComponent(phone)}` : '';
  return `/api/public/${encodeURIComponent(companyId)}/track/${encodeURIComponent(
    consignmentId,
  )}${p}`;
}
