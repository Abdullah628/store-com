'use client';

import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import ProductCarousel from '@/components/home/ProductCarousel';
import { RECENT_KEY } from './TrackRecentlyViewed';

/**
 * "Related Products" on the product page, minus anything the visitor has
 * recently viewed — those already have their own row right below, so the
 * two rows never show the same product.
 *
 * The server sends a few more candidates than are shown (`limit`) so the
 * row stays full after the recently-viewed ones drop out. The server
 * render (what crawlers and first-time visitors get) is simply the first
 * `limit`; the history lives in localStorage, so the filtering happens
 * after mount.
 */
export default function RelatedProducts({
  products,
  currentSlug,
  limit = 6,
  title,
}: {
  products: Product[];
  currentSlug: string;
  limit?: number;
  title: string;
}) {
  const [shown, setShown] = useState(() =>
    products.filter((p) => p.slug !== currentSlug).slice(0, limit),
  );

  useEffect(() => {
    let recent: string[] = [];
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      recent = raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      /* private mode — nothing to leave out */
    }
    const skip = new Set([currentSlug, ...recent]);
    setShown(products.filter((p) => !skip.has(p.slug)).slice(0, limit));
  }, [products, currentSlug, limit]);

  if (shown.length === 0) return null;

  return <ProductCarousel products={shown} title={title} hideOutOfStock={false} />;
}
