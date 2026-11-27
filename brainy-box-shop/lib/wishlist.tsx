'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Product } from './types';

/**
 * Guest wishlist — saved entirely in localStorage, exactly like the
 * cart. No account needed. Stores a small product summary per item so
 * the wishlist page renders without re-fetching.
 */
export interface WishlistItem {
  id: number;
  slug: string;
  name: string;
  imageSrc?: string;
  imageAlt?: string;
  price: string;
  salePrice?: string;
  regularPrice?: string;
  type?: string;
  stockStatus?: string;
}

interface WishlistContextValue {
  items: WishlistItem[];
  count: number;
  has: (id: number) => boolean;
  toggle: (product: Product) => void;
  add: (product: Product) => void;
  remove: (id: number) => void;
  clear: () => void;
}

const STORAGE_KEY = 'bb_wishlist_v1';
const WishlistContext = createContext<WishlistContextValue | null>(null);

function toItem(p: Product): WishlistItem {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    imageSrc: p.images?.[0]?.src,
    imageAlt: p.images?.[0]?.alt,
    price: p.price,
    salePrice: p.salePrice,
    regularPrice: p.regularPrice,
    type: p.type,
    stockStatus: p.stockStatus,
  };
}

export function WishlistProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>([]);

  // Hydrate from localStorage on mount (empty on server to avoid a
  // hydration mismatch).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setItems(parsed.filter((i) => i && i.id && i.slug));
      }
    } catch {
      // corrupt storage → start empty
    }
  }, []);

  // Persist on change + broadcast so other tabs/components stay in sync.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // private mode / quota — drop persistence silently
    }
  }, [items]);

  const add = useCallback((product: Product) => {
    setItems((prev) =>
      prev.some((i) => i.id === product.id) ? prev : [toItem(product), ...prev],
    );
  }, []);

  const remove = useCallback((id: number) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const toggle = useCallback((product: Product) => {
    setItems((prev) =>
      prev.some((i) => i.id === product.id)
        ? prev.filter((i) => i.id !== product.id)
        : [toItem(product), ...prev],
    );
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<WishlistContextValue>(
    () => ({
      items,
      count: items.length,
      has: (id: number) => items.some((i) => i.id === id),
      toggle,
      add,
      remove,
      clear,
    }),
    [items, toggle, add, remove, clear],
  );

  return (
    <WishlistContext.Provider value={value}>
      {children}
    </WishlistContext.Provider>
  );
}

export function useWishlist(): WishlistContextValue {
  const ctx = useContext(WishlistContext);
  if (!ctx)
    throw new Error('useWishlist must be called inside <WishlistProvider>');
  return ctx;
}
