'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Product } from '@/lib/types';
import SmartImage from '@/components/shared/SmartImage';
import PersistentProductCard from '@/components/shared/PersistentProductCard';

/**
 * "Thoughtfully Designed Toy Packages for Every Stage":
 *
 *   · Photo banner — full-width, plain (no text/CTA overlay). Editable
 *     in the portal; falls back to a generic illustration.
 *   · Filter pills — "All Packages" plus the age-band tabs the merchant
 *     configured (and ordered) in the portal home editor.
 *   · Product grid — 4 across, auto-cycling like a carousel (a page of 4
 *     every few seconds, with prev/next arrows centered below).
 */
const PAGE_SIZE = 4;
const ROTATE_MS = 4500;

export default function StagePackages({
  title,
  products,
  ageTabs,
  card,
}: {
  title: string;
  products: Product[];
  ageTabs: { slug: string; name: string }[];
  card?: {
    image?: string;
  };
}) {
  const [active, setActive] = useState<string>('all');
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);

  const filtered = useMemo(
    () =>
      active === 'all'
        ? products
        : products.filter((p) => p.categories.some((c) => c.slug === active)),
    [active, products],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  // Reset to the first page of 4 whenever the filter changes.
  useEffect(() => setPage(0), [active]);

  // Auto-cycle the grid through pages of 4.
  useEffect(() => {
    if (paused || pageCount <= 1) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = setInterval(() => {
      setPage((p) => (p + 1) % pageCount);
    }, ROTATE_MS);
    return () => clearInterval(id);
  }, [paused, pageCount]);

  if (products.length === 0) return null;

  const start = page * PAGE_SIZE;
  const pageItems = filtered.slice(start, start + PAGE_SIZE);
  const go = (dir: 1 | -1) =>
    setPage((p) => (p + dir + pageCount) % pageCount);

  return (
    <section className="mx-auto max-w-page px-6 py-10 sm:py-[72px] lg:px-10">
      <h2 className="mx-auto max-w-[680px] text-center text-2xl font-semibold tracking-tight text-ink-900 sm:text-4xl">
        {title}
      </h2>
      <p className="mt-3 text-center text-sm font-medium text-ink-500">
        Filter by your child&apos;s age
      </p>

      {/* Photo banner — full width, no text/CTA. Editable in the portal;
          falls back to a generic illustration when no image is set. */}
      <div className="mt-7 overflow-hidden rounded-card bg-[#E5DCC9]">
        <div className="relative aspect-[16/10] w-full sm:aspect-[21/9]">
          {card?.image ? (
            <SmartImage
              src={card.image}
              alt=""
              sizes="(max-width:1024px) 100vw, 1200px"
              quality={75}
            />
          ) : (
            <FamilyIllustration />
          )}
        </div>
      </div>

      {/* Filter chips — white pills on the page, the active one filled */}
      <div className="mx-auto mt-8 max-w-5xl">
        <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
          <Pill active={active === 'all'} onClick={() => setActive('all')} lead>
            All Packages
          </Pill>
          {ageTabs.map((t) => (
            <Pill
              key={t.slug}
              active={active === t.slug}
              onClick={() => setActive(t.slug)}
            >
              {t.name}
            </Pill>
          ))}
        </div>
      </div>

      {/* Product grid — 2x2 on mobile, 4-across on desktop */}
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        {filtered.length === 0 ? (
          <p className="mt-8 rounded-card border border-dashed border-ink-200 py-12 text-center text-sm text-ink-500">
            No packages in this age range yet.
          </p>
        ) : (
          <>
            <div
              key={page}
              className="bb-fade mt-8 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4"
              aria-live="polite"
            >
              {pageItems.map((p) => (
                <PersistentProductCard key={p.id} product={p} />
              ))}
            </div>

            {/* Carousel arrows — centered below the grid */}
            {pageCount > 1 && (
              <div className="mt-6 flex items-center justify-center gap-2">
                <ArrowBtn dir="prev" onClick={() => go(-1)} />
                <ArrowBtn dir="next" onClick={() => go(1)} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function Pill({
  active,
  onClick,
  children,
  lead,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  lead?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        'inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-sm ring-2 ring-[#F4F4F4] transition-all duration-200 sm:px-6 sm:py-2.5 sm:text-base ' +
        (active
          ? 'bg-ink-700 text-white'
          : 'bg-white text-black hover:bg-ink-50')
      }
    >
      {lead && (
        <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5 sm:h-4 sm:w-4">
          <path
            d="M3 6h18M6 12h12M10 18h4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      )}
      {children}
    </button>
  );
}

function ArrowBtn({
  dir,
  onClick,
}: {
  dir: 'prev' | 'next';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir === 'prev' ? 'Previous packages' : 'Next packages'}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-ink-200 text-ink-600 hover:border-ink-400 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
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

function FamilyIllustration() {
  return (
    <svg
      viewBox="0 0 400 250"
      className="h-full w-full"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Family playing on the floor"
    >
      <rect width="400" height="250" fill="#E5DCC9" />
      <rect y="190" width="400" height="60" fill="#D6C8B0" />
      <circle cx="140" cy="120" r="30" fill="#F0CDB8" />
      <rect x="108" y="146" width="64" height="70" rx="14" fill="#E5C5A2" />
      <circle cx="240" cy="140" r="22" fill="#F3D7DC" />
      <rect x="222" y="158" width="36" height="55" rx="12" fill="#D69447" />
      <circle cx="200" cy="220" r="10" fill="#C95A3A" />
      <rect x="220" y="212" width="16" height="16" rx="3" fill="#A8C8B4" />
      <rect x="242" y="214" width="14" height="14" rx="3" fill="#9EC1D0" />
    </svg>
  );
}
