'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { trackAddToCartFromLine, trackRemoveFromCart } from './tracking';
import { getVisitorId, syncCart } from './clientApi';
import { getProfile } from './account';

/**
 * Client-side cart state. Lives in localStorage so it survives reloads
 * and cross-tab opens; React state mirrors it. Phase 2 will sync the
 * cart to the backend on checkout — for now everything is browser-local.
 *
 * Design choices:
 *   · `key` (productId + variantId + sortedOptions) collapses duplicate
 *     line items so adding the same product twice just increments
 *     quantity instead of creating a second row.
 *   · `subtotal()` is plain JS, no derived state, called on render. Tiny
 *     numbers (< 100 items per cart) so recompute is free.
 *   · Drawer open / close state lives here too — that way ANY "Add to
 *     cart" button anywhere on the site can open the drawer just by
 *     calling addItem(...).
 */

export interface CartLineInput {
  productId: number;
  variantId?: number;
  slug: string;
  name: string;
  imageSrc?: string;
  imageAlt?: string;
  unitPrice: number;
  variantLabel?: string; // e.g. "Green", "M / Red"
  qty?: number;
  /** First product category name — carried through for GA4 ecommerce
   *  events (add_to_cart/purchase item_category) so callers don't need
   *  to re-look-up the product later. Optional; blank if unknown. */
  category?: string;
}

export interface CartLine extends Required<Omit<CartLineInput, 'qty'>> {
  key: string;
  qty: number;
}

interface CartContextValue {
  lines: CartLine[];
  count: number;
  subtotal: number;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  addItem: (item: CartLineInput, opts?: { openDrawer?: boolean }) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  clear: () => void;
}

const STORAGE_KEY = 'bb_cart_v1';

const CartContext = createContext<CartContextValue | null>(null);

function makeKey(item: CartLineInput): string {
  return [item.productId, item.variantId || 0, item.variantLabel || ''].join('|');
}

function normalize(item: CartLineInput): CartLine {
  return {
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
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Hydrate from localStorage on mount only — server render starts empty
  // to avoid a SSR/CSR mismatch flicker.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setLines(parsed.filter((l) => l && l.productId && l.qty > 0));
      }
    } catch {
      // ignore — corrupt storage just starts empty
    }
  }, []);

  // Persist on change.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // private mode / quota — silently drop persistence
    }
  }, [lines]);

  // Debounced sync to the backend so the portal's Carts page can see live/
  // abandoned cart activity (see cart.model.js). Skips the very first
  // effect run (mount, before the localStorage-hydration effect above has
  // had a chance to populate `lines`) so a returning visitor's real cart
  // doesn't get briefly overwritten by an empty sync. Best-effort —
  // syncCart() never throws; includes the saved profile's contact info
  // when one exists so an already-recognized shopper shows up identified.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      return;
    }
    const sessionId = getVisitorId();
    if (!sessionId) return;
    const timer = setTimeout(() => {
      const profile = getProfile();
      syncCart(sessionId, lines, {
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [lines]);

  const addItem = useCallback(
    (item: CartLineInput, opts: { openDrawer?: boolean } = {}) => {
      // Default behaviour opens the drawer so the visitor immediately
      // sees feedback that the item was added. Pass openDrawer:false
      // for flows like "Buy Now" where we route straight to checkout
      // and showing the drawer would briefly flash on top.
      const shouldOpen = opts.openDrawer !== false;
      const incoming = normalize(item);
      setLines((prev) => {
        const existing = prev.find((l) => l.key === incoming.key);
        if (existing) {
          return prev.map((l) =>
            l.key === incoming.key ? { ...l, qty: l.qty + incoming.qty } : l,
          );
        }
        return [...prev, incoming];
      });
      if (shouldOpen) setDrawerOpen(true);
      // GA4 add_to_cart — fires for every "Add to cart" click across the
      // site (product cards, buy box, wishlist, reorder, Buy Now) since
      // they all funnel through this one function.
      trackAddToCartFromLine(incoming, incoming.qty);
    },
    [],
  );

  // GA4: quantity going UP is an add_to_cart (of the delta), going DOWN
  // is a remove_from_cart (of the delta) — diffed here since this is the
  // only place that has both the previous and next quantity for a line.
  const setQty = useCallback((key: string, qty: number) => {
    setLines((prev) => {
      const next = prev
        .map((l) => (l.key === key ? { ...l, qty: Math.max(0, qty) } : l))
        .filter((l) => l.qty > 0);
      const before = prev.find((l) => l.key === key);
      const after = next.find((l) => l.key === key);
      if (before) {
        const delta = (after?.qty ?? 0) - before.qty;
        if (delta > 0) trackAddToCartFromLine(before, delta);
        else if (delta < 0) trackRemoveFromCart(before, -delta);
      }
      return next;
    });
  }, []);

  const remove = useCallback((key: string) => {
    setLines((prev) => {
      const line = prev.find((l) => l.key === key);
      if (line) trackRemoveFromCart(line, line.qty);
      return prev.filter((l) => l.key !== key);
    });
  }, []);

  const clear = useCallback(() => setLines([]), []);

  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  // Lock body scroll while the drawer is open.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = drawerOpen ? 'hidden' : prev;
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  // Close on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrawerOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const value = useMemo<CartContextValue>(() => {
    const count = lines.reduce((sum, l) => sum + l.qty, 0);
    const subtotal = lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
    return {
      lines,
      count,
      subtotal,
      drawerOpen,
      openDrawer,
      closeDrawer,
      addItem,
      setQty,
      remove,
      clear,
    };
  }, [lines, drawerOpen, openDrawer, closeDrawer, addItem, setQty, remove, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be called inside <CartProvider>');
  }
  return ctx;
}
