'use client';

import { fmtCount } from '@/lib/format';
import { useEffect, useState } from 'react';
import {
  recordProductView,
  reactToProduct,
  getProductStats,
} from '@/lib/clientApi';

/**
 * Product engagement row: a heart reaction the visitor can toggle (❤ 99)
 * and a "N people viewed this" stat. Fires a one-time view beacon on mount.
 * The reacted state is remembered per-browser (localStorage) so refreshing
 * doesn't double-count and the heart stays filled on return; the server is
 * authoritative and corrects any optimistic drift or ISR-stale seed.
 */
export default function ProductReactions({
  slug,
  className = '',
}: {
  slug: string;
  className?: string;
}) {
  const [views, setViews] = useState<number | null>(null);
  const [reactions, setReactions] = useState<number | null>(null);
  const [reacted, setReacted] = useState(false);
  const [busy, setBusy] = useState(false);

  // On mount: read the local "reacted" flag for instant heart state, then
  // record the view (which returns authoritative counts + reacted). Also
  // fetch stats as a fallback in case the view was already counted.
  useEffect(() => {
    try {
      setReacted(localStorage.getItem(`bb-reacted-${slug}`) === '1');
    } catch {
      /* ignore */
    }
    let alive = true;
    const adopt = (r: { views: number; reactions: number; reacted: boolean } | null) => {
      if (!alive || !r) return;
      setViews(r.views);
      setReactions(r.reactions);
      setReacted(r.reacted);
      try {
        localStorage.setItem(`bb-reacted-${slug}`, r.reacted ? '1' : '0');
      } catch {
        /* ignore */
      }
    };
    recordProductView(slug).then((r) => {
      if (r) adopt(r);
      else getProductStats(slug).then(adopt);
    });
    return () => {
      alive = false;
    };
  }, [slug]);

  async function toggle() {
    if (busy) return;
    setBusy(true);
    const next = !reacted;
    // Optimistic update.
    setReacted(next);
    setReactions((n) => Math.max(0, (n ?? 0) + (next ? 1 : -1)));
    try {
      localStorage.setItem(`bb-reacted-${slug}`, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    const res = await reactToProduct(slug, next);
    if (res) {
      setReactions(res.reactions);
      setReacted(res.reacted);
      try {
        localStorage.setItem(`bb-reacted-${slug}`, res.reacted ? '1' : '0');
      } catch {
        /* ignore */
      }
    }
    setBusy(false);
  }

  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      {/* Heart reaction */}
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={reacted}
        // The visible label is the count, so the accessible name has to
        // start with it — otherwise voice control ("tap 12") can't reach
        // the button, which is what label-content-name-mismatch flags.
        aria-label={`${fmtCount(reactions)} ${
          reacted ? 'likes — remove yours' : 'likes — like this product'
        }`}
        className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition ${
          reacted
            ? 'border-rose-200 bg-rose-50 text-rose-600'
            : 'border-ink-200 bg-white text-ink-600 hover:border-ink-400 hover:text-ink-800'
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className={`h-5 w-5 transition-transform ${reacted ? 'scale-110' : ''}`}
          fill={reacted ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
        </svg>
        {fmtCount(reactions)}
      </button>

      {/* View count — trending-up glyph in the brand-ish purple of the mock */}
      <span className="inline-flex items-center gap-1.5 text-sm text-ink-500">
        <span className="text-[#7C3AED]">
          <TrendingUpIcon />
        </span>
        <span>
          <span className="font-semibold text-ink-700">
            {fmtCount(views)}
          </span>{' '}
          {views === 1 ? 'person' : 'people'} viewed this
        </span>
      </span>
    </div>
  );
}

function TrendingUpIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 17 6-6 4 4 8-8" />
      <path d="M17 7h4v4" />
    </svg>
  );
}
