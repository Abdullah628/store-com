'use client';

import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import { uiT } from '@/lib/ui-i18n';
import { RECENT_KEY } from '@/components/product/TrackRecentlyViewed';
import { fetchProductPool } from '@/lib/clientApi';
import ProductCarousel from '@/components/home/ProductCarousel';

/**
 * "Recently Viewed Products" carousel — the shop page, and the product
 * page (which leaves out the product being viewed).
 *
 * Shows ONLY the visitor's REAL recently-viewed products, most-recent
 * first — read from localStorage (written by TrackRecentlyViewed on each
 * product page). Those slugs are matched against the catalogue, fetched
 * in the browser only when there is something to match (see
 * fetchProductPool). A viewed product that's no longer in the catalogue
 * simply drops out; if the visitor has viewed nothing, the section
 * renders nothing and nothing is fetched.
 *
 * The shop page renders it through the same <ProductCarousel
 * cardVariant="newArrival"> the home page's New Arrivals row uses; the
 * product page keeps its own card style next to Related Products.
 *
 * Renders nothing until mounted so SSR/hydration stay identical; the
 * personalised list only appears client-side.
 */
export default function RecentlyViewed({
  lang = 'en',
  limit = 12,
  excludeSlug,
  cardVariant = 'newArrival',
}: {
  lang?: 'en' | 'bn';
  limit?: number;
  /** The product page's own product — not "recently viewed" from itself. */
  excludeSlug?: string;
  cardVariant?: 'default' | 'newArrival';
}) {
  const t = uiT(lang);
  const [recent, setRecent] = useState<Product[]>([]);

  useEffect(() => {
    let recentSlugs: string[] = [];
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      recentSlugs = raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      recentSlugs = [];
    }
    recentSlugs = recentSlugs.filter((slug) => slug !== excludeSlug);

    if (recentSlugs.length === 0) return;

    let cancelled = false;
    fetchProductPool().then((pool) => {
      if (cancelled) return;
      const bySlug = new Map(pool.map((p) => [p.slug, p]));

      // ONLY the products the visitor actually viewed, in most-recent
      // order, that still exist in the catalogue. No filler products.
      const out: Product[] = [];
      const used = new Set<string>();
      for (const slug of recentSlugs) {
        const p = bySlug.get(slug);
        if (p && !used.has(slug)) {
          out.push(p);
          used.add(slug);
        }
      }

      setRecent(out.slice(0, limit));
    });
    return () => {
      cancelled = true;
    };
  }, [limit, excludeSlug]);

  if (recent.length === 0) return null;

  return (
    <ProductCarousel
      products={recent}
      title={t('recentlyViewed')}
      cardVariant={cardVariant}
      hideOutOfStock={false}
    />
  );
}
