'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from '@/lib/types';
import ShopProductCard from '@/components/shop/ShopProductCard';
import NewArrivalCard from '@/components/home/NewArrivalCard';

/**
 * New-arrivals / top-sellers product strip. Compact cards (the shared
 * shop card, so real Hot / Best Seller / New tags + cut-price show), 4
 * visible per screen on desktop, horizontally scrollable with prev/next
 * arrows + gentle auto-advance.
 *
 * `hideOutOfStock` (default true) filters sold-out products so the strip
 * only shows things people can actually buy.
 */
export default function ProductCarousel({
  products,
  hideOutOfStock = true,
  title,
  cardVariant = 'default',
}: {
  products: Product[];
  hideOutOfStock?: boolean;
  /** Optional heading (used on the product page's related/recent rows). */
  title?: string;
  /**
   * 'default' — the standard shop card. 'newArrival' — the floating-overlay
   * card (thumb + name + price + cart/Shop bar) used by the New Arrivals row.
   */
  cardVariant?: 'default' | 'newArrival';
}) {
  const list = hideOutOfStock
    ? products.filter((p) => p.stockStatus !== 'outofstock')
    : products;

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setAtStart(el.scrollLeft <= 4);
    setAtEnd(el.scrollLeft >= max - 4);
  }, []);

  useEffect(() => {
    update();
    const el = scrollerRef.current;
    if (!el) return;
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [update]);

  function scrollByCard(dir: 'prev' | 'next') {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: el.clientWidth * 0.8 * (dir === 'next' ? 1 : -1),
      behavior: 'smooth',
    });
  }

  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || list.length <= 4) return;
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const id = setInterval(() => {
      const el = scrollerRef.current;
      if (!el) return;
      const max = el.scrollWidth - el.clientWidth;
      if (el.scrollLeft >= max - 4) {
        el.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        el.scrollBy({ left: el.clientWidth * 0.5, behavior: 'smooth' });
      }
    }, 3500);
    return () => clearInterval(id);
  }, [paused, list.length]);

  if (list.length === 0) return null;

  return (
    <section className="mx-auto mt-8 max-w-page px-6">
      {title && (
        <h2 className="mb-6 text-2xl font-bold text-ink-900">{title}</h2>
      )}
      <div
        ref={scrollerRef}
        onScroll={update}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        className="-mx-1 flex snap-x snap-mandatory gap-4 overflow-x-auto px-1 pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {list.map((p) => (
          // 2 per screen on mobile, 3 on tablet, 4 on desktop.
          <div
            key={p.id}
            className="w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[23.2%]"
          >
            {cardVariant === 'newArrival' ? (
              <NewArrivalCard product={p} />
            ) : (
              <ShopProductCard product={p} />
            )}
          </div>
        ))}
      </div>

      {list.length > 4 && (
        <div className="mt-6 flex items-center justify-end gap-2">
          <NavBtn dir="prev" disabled={atStart} onClick={() => scrollByCard('prev')} />
          <NavBtn dir="next" disabled={atEnd} onClick={() => scrollByCard('next')} />
        </div>
      )}
    </section>
  );
}

function NavBtn({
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
      aria-label={dir === 'prev' ? 'Previous' : 'Next'}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-700 transition hover:border-ink-400 hover:text-ink-900 disabled:opacity-30"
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
