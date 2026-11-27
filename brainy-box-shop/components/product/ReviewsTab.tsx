'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { Camera, ChevronDown, Image as ImageIcon, Mic, Send, X } from 'lucide-react';
import SmartImage from '@/components/shared/SmartImage';
import type {
  ProductReview,
  ReviewBuckets,
  ReviewSummary,
} from '@/lib/types';
import { postProductReview } from '@/lib/clientApi';

/**
 * "Rating & Reviews" panel. Layout follows the storefront design:
 *
 *   1. Summary header — big average + a quality pill (Delightful…Poor) and
 *      a star row + "N Ratings" on the left; a 5→1 star distribution chart
 *      (amber bars + counts) on the right, split by a vertical rule.
 *   2. Toolbar — Clear · Photos · star-count chips (5 4 3 2 1) filter the
 *      list; a "Sort By" dropdown reorders it.
 *   3. Compact review rows separated by hairlines — stars + name, a
 *      relative "N days ago" on the right, the comment beneath.
 *   4. Numbered pagination (prev · pages · next), active page in brand.
 *   5. A comment composer to submit a new review.
 *
 * Submission posts JSON to the storefront's same-origin /api proxy which
 * forwards to the backend with tenant headers attached.
 */

// Average → quality label shown in the header pill.
function qualityLabel(avg: number): string {
  if (avg >= 4.5) return 'Delightful';
  if (avg >= 4) return 'Great';
  if (avg >= 3) return 'Good';
  if (avg >= 2) return 'Fair';
  if (avg > 0) return 'Poor';
  return 'No ratings';
}

// Compact relative time — "1 days ago" / "23 days ago" / "5 months ago",
// matching the design's phrasing.
function relativeTime(iso: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
  const mins = Math.floor(secs / 60);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  const months = Math.floor(days / 30);
  const years = Math.floor(days / 365);
  if (years >= 1) return `${years} year${years === 1 ? '' : 's'} ago`;
  if (months >= 1) return `${months} month${months === 1 ? '' : 's'} ago`;
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'} ago`;
  if (hours >= 1) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  if (mins >= 1) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  return 'just now';
}

// A review "has a photo" if its HTML content embeds an <img>. (Reviews
// don't carry a structured photo field yet — this keeps the Photos filter
// meaningful for any that do.)
function hasPhoto(review: ProductReview): boolean {
  return /<img\b/i.test(review.content || '');
}

type SortKey = 'default' | 'newest' | 'highest' | 'lowest';
const SORT_LABEL: Record<SortKey, string> = {
  default: 'Default',
  newest: 'Newest',
  highest: 'Highest rated',
  lowest: 'Lowest rated',
};

const PAGE_SIZE = 5;

export default function ReviewsTab({
  productSlug,
  initialSummary,
  initialReviews,
}: {
  productSlug: string;
  initialSummary: ReviewSummary;
  initialReviews: ProductReview[];
}) {
  const [summary, setSummary] = useState(initialSummary);
  const [reviews, setReviews] = useState(initialReviews);
  // Relative times depend on "now", which differs between the SSR render
  // and the client — gate them behind mount to avoid a hydration mismatch.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Toolbar state — a star filter (null = all), a photos-only toggle, sort,
  // and the current page. Any filter/sort change resets to page 1.
  const [starFilter, setStarFilter] = useState<number | null>(null);
  const [photosOnly, setPhotosOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('default');
  const [sortOpen, setSortOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [form, setForm] = useState({
    reviewer: '',
    email: '',
    rating: 0,
    content: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const reviewerFieldId = useId();
  const emailFieldId = useId();
  const contentFieldId = useId();
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'ok'; message: string }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  // Keep state in sync if the parent re-renders with new server props
  // (e.g. visitor revisits the tab after submitting a new review).
  useEffect(() => setSummary(initialSummary), [initialSummary]);
  useEffect(() => setReviews(initialReviews), [initialReviews]);

  const buckets = [5, 4, 3, 2, 1] as Array<keyof ReviewBuckets>;
  const maxBucket = Math.max(1, ...buckets.map((b) => summary.buckets[b]));
  const anyPhotos = useMemo(() => reviews.some(hasPhoto), [reviews]);

  // Apply filters + sort. Reset to page 1 whenever the inputs change.
  const filtered = useMemo(() => {
    let list = reviews;
    if (starFilter != null) list = list.filter((r) => Math.round(r.rating) === starFilter);
    if (photosOnly) list = list.filter(hasPhoto);
    const sorted = [...list];
    if (sort === 'newest') {
      sorted.sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    } else if (sort === 'highest') {
      sorted.sort((a, b) => b.rating - a.rating);
    } else if (sort === 'lowest') {
      sorted.sort((a, b) => a.rating - b.rating);
    }
    return sorted;
  }, [reviews, starFilter, photosOnly, sort]);

  useEffect(() => setPage(1), [starFilter, photosOnly, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasFilter = starFilter != null || photosOnly;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (
      !form.reviewer.trim() ||
      !form.email.trim() ||
      !form.content.trim() ||
      form.rating === 0
    ) {
      setStatus({
        kind: 'error',
        message: 'Please pick a rating and fill name, email, and a comment.',
      });
      return;
    }
    setSubmitting(true);
    setStatus({ kind: 'idle' });
    try {
      const out = await postProductReview(productSlug, form);
      setStatus({ kind: 'ok', message: out.message });
      // Optimistic add if WC auto-approved. Otherwise we just clear
      // the form and tell the visitor it's pending moderation.
      if (out.approved) {
        const optimistic: ProductReview = {
          id: Math.floor(Math.random() * 1e9),
          productId: 0,
          reviewer: form.reviewer.trim(),
          rating: form.rating,
          content: form.content.trim(),
          createdAt: new Date().toISOString(),
          verified: false,
          avatarUrl: '',
        };
        setReviews((r) => [optimistic, ...r]);
        setSummary((s) => {
          const newBuckets = { ...s.buckets };
          newBuckets[form.rating as keyof ReviewBuckets] += 1;
          const newTotal = s.total + 1;
          const newAvg =
            Math.round(((s.average * s.total + form.rating) / newTotal) * 10) / 10;
          return { total: newTotal, average: newAvg, buckets: newBuckets };
        });
      }
      setForm({ reviewer: '', email: '', rating: 0, content: '' });
    } catch (err) {
      setStatus({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'Could not submit review.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* ── Summary header ── */}
      <div className="grid gap-8 md:grid-cols-[minmax(0,0.9fr)_auto_minmax(0,1.6fr)] md:items-center">
        {/* Left: average + quality pill + stars + count */}
        <div>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-bold text-ink-900">
              {summary.average.toFixed(2)}/5
            </span>
            {summary.total > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                <SolidStar className="h-3.5 w-3.5" /> {qualityLabel(summary.average)}
              </span>
            )}
          </div>
          <StarRow value={summary.average} className="mt-2" />
          <p className="mt-2 text-sm text-ink-500">
            {summary.total} {summary.total === 1 ? 'Rating' : 'Ratings'}
          </p>
        </div>

        {/* Vertical divider (desktop only) */}
        <span aria-hidden className="hidden h-24 w-px self-center bg-ink-100 md:block" />

        {/* Right: distribution bars 5→1 */}
        <div className="space-y-2">
          {buckets.map((b) => (
            <div key={b} className="flex items-center gap-3">
              <StarRow value={b} className="shrink-0" size="sm" />
              <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-ink-100">
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-amber-400"
                  style={{ width: `${(summary.buckets[b] / maxBucket) * 100}%` }}
                />
              </span>
              <span className="w-4 shrink-0 text-right text-sm text-ink-600">
                {summary.buckets[b]}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Toolbar: filter chips + sort ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-5">
        <div className="flex flex-wrap items-center gap-2">
          <Chip
            active={false}
            disabled={!hasFilter}
            onClick={() => {
              setStarFilter(null);
              setPhotosOnly(false);
            }}
          >
            <X className="h-3.5 w-3.5" /> Clear
          </Chip>
          <Chip
            active={photosOnly}
            disabled={!anyPhotos}
            onClick={() => setPhotosOnly((v) => !v)}
          >
            <Camera className="h-3.5 w-3.5" /> Photos
          </Chip>
          {[5, 4, 3, 2, 1].map((s) => (
            <Chip
              key={s}
              active={starFilter === s}
              onClick={() => setStarFilter((cur) => (cur === s ? null : s))}
            >
              <SolidStar className="h-3.5 w-3.5" /> {s}
            </Chip>
          ))}
        </div>

        <div className="relative flex items-center gap-2">
          <span className="text-sm text-ink-500">Sort By:</span>
          <button
            type="button"
            onClick={() => setSortOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-ink-900 hover:bg-ink-50"
          >
            {SORT_LABEL[sort]}
            <ChevronDown className="h-4 w-4 text-ink-500" />
          </button>
          {sortOpen && (
            <>
              <button
                type="button"
                aria-hidden
                tabIndex={-1}
                className="fixed inset-0 z-10 cursor-default"
                onClick={() => setSortOpen(false)}
              />
              <div className="absolute right-0 top-9 z-20 w-44 overflow-hidden rounded-lg border border-ink-100 bg-white py-1 shadow-lg">
                {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setSort(k);
                      setSortOpen(false);
                    }}
                    className={`block w-full px-3 py-2 text-left text-sm hover:bg-ink-50 ${
                      sort === k ? 'font-semibold text-brand' : 'text-ink-700'
                    }`}
                  >
                    {SORT_LABEL[k]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Review rows ── */}
      <div>
        {filtered.length === 0 ? (
          <p className="rounded-card border border-dashed border-ink-200 py-10 text-center text-sm text-ink-500">
            {reviews.length === 0
              ? 'No reviews yet — be the first to write one.'
              : 'No reviews match this filter.'}
          </p>
        ) : (
          <div className="divide-y divide-ink-100">
            {pageItems.map((r) => (
              <ReviewRow key={r.id} review={r} showRelative={mounted} />
            ))}
          </div>
        )}

        {/* Pagination */}
        {pageCount > 1 && (
          <div className="mt-6 flex items-center justify-end gap-2">
            <PageArrow
              dir="prev"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            />
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPage(n)}
                aria-current={n === safePage}
                className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold transition ${
                  n === safePage
                    ? 'bg-brand text-white'
                    : 'text-ink-700 hover:bg-ink-100'
                }`}
              >
                {n}
              </button>
            ))}
            <PageArrow
              dir="next"
              disabled={safePage >= pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            />
          </div>
        )}
      </div>

      {/* ── Composer ── */}
      <form
        onSubmit={submit}
        className="space-y-4 rounded-card border border-ink-100 p-4"
      >
        <p className="text-sm font-semibold text-ink-900">Write a review</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={reviewerFieldId} className="sr-only">
              Your name
            </label>
            <input
              id={reviewerFieldId}
              type="text"
              placeholder="Your name"
              value={form.reviewer}
              onChange={(e) => setForm((f) => ({ ...f, reviewer: e.target.value }))}
              className="h-10 w-full rounded-full border border-ink-200 px-4 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
              required
            />
          </div>
          <div>
            <label htmlFor={emailFieldId} className="sr-only">
              Email (kept private)
            </label>
            <input
              id={emailFieldId}
              type="email"
              placeholder="Email (kept private)"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="h-10 w-full rounded-full border border-ink-200 px-4 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
              required
            />
          </div>
        </div>

        <StarPicker
          value={form.rating}
          onChange={(rating) => setForm((f) => ({ ...f, rating }))}
        />

        <div className="flex items-center gap-3 rounded-card border border-ink-200 px-4 py-3">
          <span className="flex items-center gap-2 text-ink-500">
            <Camera className="h-4 w-4" aria-hidden />
            <ImageIcon className="h-4 w-4" aria-hidden />
            <Mic className="h-4 w-4" aria-hidden />
          </span>
          <label htmlFor={contentFieldId} className="sr-only">
            Leave a comment
          </label>
          <input
            id={contentFieldId}
            type="text"
            placeholder="Leave Comment"
            value={form.content}
            onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
            className="flex-1 rounded-md bg-transparent text-sm placeholder:text-ink-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink-400"
            required
          />
          <button
            type="submit"
            disabled={submitting}
            aria-label="Submit review"
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink-700 hover:text-ink-900 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>

        {status.kind === 'ok' && (
          <p className="text-sm text-emerald-600">{status.message}</p>
        )}
        {status.kind === 'error' && (
          <p className="text-sm text-rose-600">{status.message}</p>
        )}
      </form>
    </div>
  );
}

/* Compact review row — stars + name on the left, relative time on the
   right, the comment beneath. Hairline dividers separate rows. */
function ReviewRow({
  review,
  showRelative,
}: {
  review: ProductReview;
  showRelative: boolean;
}) {
  // Absolute date on the server (stable across hydration), swapping to the
  // "N days ago" phrasing once mounted on the client.
  const absolute = review.createdAt
    ? new Date(review.createdAt).toLocaleDateString('en-GB', {
        // Pinned: the server runs in UTC, shoppers' browsers in Dhaka
        // (UTC+6). Without it a review posted after 18:00 UTC reads one
        // day on the server and the next in the browser — a hydration
        // mismatch on every product page that shows it.
        timeZone: 'Asia/Dhaka',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';
  return (
    <article className="py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StarRow value={review.rating} size="sm" />
          <span className="text-sm font-semibold text-brand">
            {review.reviewer}
          </span>
        </div>
        <time className="shrink-0 text-xs text-ink-500">
          {showRelative ? relativeTime(review.createdAt) : absolute}
        </time>
      </div>
      <div
        className="prose prose-sm mt-1.5 max-w-none text-sm text-ink-800"
        dangerouslySetInnerHTML={{ __html: review.content }}
      />
    </article>
  );
}

function Chip({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? 'border-brand bg-brand/10 text-brand'
          : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-ink-50'
      }`}
    >
      {children}
    </button>
  );
}

function PageArrow({
  dir,
  disabled,
  onClick,
}: {
  dir: 'prev' | 'next';
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === 'prev' ? 'Previous page' : 'Next page'}
      className="flex h-10 w-10 items-center justify-center rounded-full bg-ink-100 text-ink-700 transition hover:bg-ink-200 disabled:opacity-40"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
        <path
          d={dir === 'prev' ? 'm14 6-6 6 6 6' : 'm10 6 6 6-6 6'}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function SolidStar({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="currentColor">
      <path d="M10 1.5 12.4 7l5.6.6-4.2 3.8 1.3 5.5L10 14l-5.1 2.9 1.3-5.5L2 7.6 7.6 7Z" />
    </svg>
  );
}

function StarRow({
  value,
  className = '',
  size = 'md',
}: {
  value: number;
  className?: string;
  size?: 'sm' | 'md';
}) {
  // Renders 5 stars with the integer ones filled, and a half-star
  // wedge for the fractional part. Pure SVG so it scales cleanly.
  const stars = [1, 2, 3, 4, 5];
  const dim = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`}>
      {stars.map((s) => {
        const fillRatio = Math.max(0, Math.min(1, value - (s - 1)));
        return <Star key={s} fillRatio={fillRatio} dim={dim} />;
      })}
    </span>
  );
}

function Star({ fillRatio, dim }: { fillRatio: number; dim: string }) {
  // useId, not a random id: the reviews are server-rendered now, and the
  // gradient id must match between the server HTML and the client.
  const id = `star-${useId().replace(/:/g, '')}`;
  return (
    <svg viewBox="0 0 20 20" className={dim}>
      <defs>
        <linearGradient id={id} x1="0" x2="1">
          <stop offset={`${fillRatio * 100}%`} stopColor="#F5B335" />
          <stop offset={`${fillRatio * 100}%`} stopColor="#E5E5E5" />
        </linearGradient>
      </defs>
      <path
        d="M10 1.5 12.4 7l5.6.6-4.2 3.8 1.3 5.5L10 14l-5.1 2.9 1.3-5.5L2 7.6 7.6 7Z"
        fill={`url(#${id})`}
        stroke="#F5B335"
        strokeWidth="0.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StarPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-ink-500" id="star-picker-label">
        Your rating
      </span>
      <span
        className="flex items-center gap-1"
        role="group"
        aria-labelledby="star-picker-label"
      >
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onChange(s)}
            aria-label={`Rate ${s} star${s === 1 ? '' : 's'}`}
            className="text-amber-400 hover:scale-110"
          >
            <svg viewBox="0 0 20 20" className="h-5 w-5">
              <path
                d="M10 1.5 12.4 7l5.6.6-4.2 3.8 1.3 5.5L10 14l-5.1 2.9 1.3-5.5L2 7.6 7.6 7Z"
                fill={s <= value ? 'currentColor' : '#E5E5E5'}
                stroke="currentColor"
                strokeWidth="0.6"
              />
            </svg>
          </button>
        ))}
      </span>
    </div>
  );
}
