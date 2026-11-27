'use client';

import { useEffect, useRef } from 'react';
import { fmtPrice } from '@/lib/format';
import { useUiT } from '@/lib/useLang';
import { setBottomBarHeight } from '@/lib/bottomBar';

/**
 * Add to Cart + Buy Now, pinned to the bottom of the screen on phones.
 *
 * On a phone the buttons used to scroll away with the price, leaving a
 * shopper half-way down the description with no way to buy without
 * scrolling back. Here they are always one thumb-reach away, which is
 * also where a phone's thumb already rests.
 *
 * Shown on mobile only — on a wider screen the buttons in the panel are
 * visible next to the gallery anyway, so a bar would just cover content.
 *
 * It publishes its measured height so the floating WhatsApp / Call
 * buttons lift above it instead of covering it (lib/bottomBar.ts), and
 * pads the page by the same amount so the last of the page can still be
 * scrolled clear of the bar.
 */
export default function ProductStickyBar({
  price,
  onAddToCart,
  onBuyNow,
  offerLabel = '',
}: {
  price: string;
  onAddToCart: (e?: React.MouseEvent) => void;
  onBuyNow: () => void;
  /** The popup campaign's coupon, advertised on the Add to Cart button. */
  offerLabel?: string;
}) {
  const t = useUiT();
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;

    const publish = () => {
      // Zero while the bar is hidden by CSS on sm+. Note `offsetParent`
      // is null for ANY fixed element, so it can't answer this — read the
      // computed display instead.
      const hidden = window.getComputedStyle(el).display === 'none';
      const height = hidden ? 0 : Math.round(el.getBoundingClientRect().height);
      setBottomBarHeight(height);
      // Pad the page by the bar's height so the end of the page can be
      // scrolled clear of it. Extending the page doesn't move anything
      // that is already laid out, so this costs no layout shift.
      document.body.style.paddingBottom = height ? `${height}px` : '';
    };

    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    window.addEventListener('resize', publish);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', publish);
      setBottomBarHeight(0);
      document.body.style.paddingBottom = '';
    };
  }, []);

  return (
    <div
      ref={barRef}
      data-product-sticky-bar
      className="fixed inset-x-0 bottom-0 z-40 border-t border-ink-100 bg-white/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur sm:hidden"
    >
      <div className="flex items-center gap-2.5">
        {/* The price is a nicety; the buttons are the point. Below 400px
            (and in Bangla, whose labels are longer) it would squeeze them,
            so it only shows when there is room. */}
        {price && (
          <div className="hidden shrink-0 pl-1 text-base font-bold leading-tight text-ink-900 min-[400px]:block">
            {fmtPrice(price)}
          </div>
        )}
        <div className="relative flex min-w-0 flex-1 gap-2">
          <button
            type="button"
            onClick={onAddToCart}
            className="bb-shine relative flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 overflow-hidden rounded-full bg-[#1B7B91] px-2 text-[13px] font-bold text-white transition hover:bg-[#166779] active:scale-[0.98] min-[400px]:text-sm"
          >
            <CartIcon className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{t('addToCart')}</span>
          </button>
          {offerLabel && (
            <span
              aria-hidden
              className="pointer-events-none absolute -top-2 left-2 z-10 max-w-[60%] truncate rounded-full bg-[#15803D] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-sm ring-2 ring-white"
            >
              {offerLabel}
            </span>
          )}
          <button
            type="button"
            onClick={onBuyNow}
            className="flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-ink-900 px-2 text-[13px] font-bold text-white transition hover:bg-ink-800 active:scale-[0.98] min-[400px]:text-sm"
          >
            <BoltIcon className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">{t('buyNow')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 5h2l2.4 10.2a2 2 0 0 0 2 1.8h7.3a2 2 0 0 0 2-1.6L20 8H6" />
      <circle cx="10" cy="20" r="1.4" />
      <circle cx="17" cy="20" r="1.4" />
    </svg>
  );
}

function BoltIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12L13 2z" />
    </svg>
  );
}
