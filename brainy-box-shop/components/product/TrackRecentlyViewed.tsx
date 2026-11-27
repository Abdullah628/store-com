'use client';

import { useEffect } from 'react';

/**
 * Records the current product as "recently viewed" in localStorage.
 * Rendered (invisibly) on every product detail page. The shop page's
 * <RecentlyViewed> reads this same list to show the visitor the exact
 * products they actually looked at, most-recent first.
 *
 * Storage shape: a plain JSON array of slugs, newest at index 0, capped
 * so it never grows unbounded. localStorage (not a cookie) keeps it off
 * every request and out of the server's hands — this is a pure
 * client-side personalisation.
 */
export const RECENT_KEY = 'bb-recently-viewed';
export const RECENT_MAX = 12;

export default function TrackRecentlyViewed({ slug }: { slug: string }) {
  useEffect(() => {
    if (!slug) return;
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const list: string[] = raw ? JSON.parse(raw) : [];
      // Move this slug to the front, drop any earlier occurrence, cap.
      const next = [slug, ...list.filter((s) => s !== slug)].slice(
        0,
        RECENT_MAX,
      );
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Private-mode / quota / disabled storage — recently-viewed is a
      // nice-to-have, never worth throwing over.
    }
  }, [slug]);

  return null;
}
