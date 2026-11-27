'use client';

import { fmtCount } from '@/lib/format';
import { useEffect, useState } from 'react';
import {
  recordBlogView,
  reactToBlogPost,
  recordBlogImpressions,
} from '@/lib/clientApi';

/**
 * Love button + view counter for a blog post. Fires a one-time view
 * beacon on mount and lets the visitor toggle a "love" reaction. The
 * loved state is remembered per-browser (localStorage) so refreshing
 * doesn't double-count, and so the heart stays filled on return.
 */
export function BlogReactions({
  slug,
  initialViews,
  initialLove,
}: {
  slug: string;
  initialViews: number;
  initialLove: number;
}) {
  const [views, setViews] = useState(initialViews);
  const [love, setLove] = useState(initialLove);
  const [loved, setLoved] = useState(false);
  const [busy, setBusy] = useState(false);

  // On mount: optimistically read the local "loved" flag for instant UI,
  // then fire the view beacon. The server is authoritative — it returns
  // the true views / loveCount (correcting any stale ISR-cached initial
  // numbers) AND whether THIS visitor has an active love, so the heart
  // state stays correct across refreshes, cleared storage, and devices.
  useEffect(() => {
    try {
      setLoved(localStorage.getItem(`bb-loved-${slug}`) === '1');
    } catch {
      /* ignore */
    }
    recordBlogView(slug).then((r) => {
      if (!r) return;
      setViews(r.views);
      setLove(r.loveCount);
      if (typeof r.youLoved === 'boolean') {
        setLoved(r.youLoved);
        try {
          localStorage.setItem(`bb-loved-${slug}`, r.youLoved ? '1' : '0');
        } catch {
          /* ignore */
        }
      }
    });
  }, [slug]);

  async function toggleLove() {
    if (busy) return;
    setBusy(true);
    const next = !loved;
    // Optimistic update.
    setLoved(next);
    setLove((n) => Math.max(0, n + (next ? 1 : -1)));
    try {
      localStorage.setItem(`bb-loved-${slug}`, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    // Server reconciles to the truth (idempotent per visitor) — adopt its
    // authoritative count + love state so optimistic drift self-corrects.
    const res = await reactToBlogPost(slug, next ? 1 : -1);
    if (res) {
      setLove(res.loveCount);
      if (typeof res.youLoved === 'boolean') {
        setLoved(res.youLoved);
        try {
          localStorage.setItem(`bb-loved-${slug}`, res.youLoved ? '1' : '0');
        } catch {
          /* ignore */
        }
      }
    }
    setBusy(false);
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={toggleLove}
        disabled={busy}
        aria-pressed={loved}
        aria-label={loved ? 'Remove love' : 'Love this post'}
        className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition ${
          loved
            ? 'border-rose-200 bg-rose-50 text-rose-600'
            : 'border-ink-200 bg-white text-ink-700 hover:border-ink-400'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill={loved ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
        </svg>
        {fmtCount(love)}
      </button>
      <span className="inline-flex items-center gap-1.5 text-sm text-ink-500">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
        {fmtCount(views)} views
      </span>
    </div>
  );
}

/**
 * Invisible beacon: records impressions for the post cards shown on a
 * list page. Fires once on mount with the visible slugs.
 */
export function BlogImpressionBeacon({ slugs }: { slugs: string[] }) {
  useEffect(() => {
    recordBlogImpressions(slugs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
