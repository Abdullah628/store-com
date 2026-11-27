'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useCart } from '@/lib/cart';
import { fmtPrice } from '@/lib/format';

/**
 * Small floating cart, pinned to the right edge. It stays mostly TUCKED
 * off-screen — only the round cart icon peeks out. It slides fully into
 * view when:
 *   · the pointer hovers it, or
 *   · a product was just added (count increased) — revealed for 4s.
 *
 * Tucked: just the icon. Expanded: item count + running total. Clicking
 * opens the cart drawer. `data-cart-anchor` marks it as the fly target.
 */
export default function StickyCartButton() {
  const { count, subtotal, drawerOpen, openDrawer } = useCart();
  const pathname = usePathname();
  const [revealed, setRevealed] = useState(false);
  const prevCount = useRef(count);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reveal for 4s whenever the item count goes UP (a product was added).
  useEffect(() => {
    if (count > prevCount.current) {
      setRevealed(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setRevealed(false), 4000);
    }
    prevCount.current = count;
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [count]);

  // Not on /cart: the page already is the cart, and on phones this tab sat
  // right on top of the line items' remove buttons.
  if (count === 0 || drawerOpen || pathname === '/cart') return null;

  return (
    <button
      type="button"
      data-cart-anchor
      onClick={openDrawer}
      onMouseEnter={() => setRevealed(true)}
      onMouseLeave={() => setRevealed(false)}
      aria-label={`Open cart — ${count} item${count === 1 ? '' : 's'}, ${fmtPrice(subtotal)}`}
      className={`group fixed right-0 top-1/2 z-40 flex -translate-y-1/2 items-center gap-2.5 rounded-l-2xl bg-brand-primary py-2.5 pl-3 pr-3 text-white shadow-lg ring-1 ring-black/5 transition-transform duration-300 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
        revealed ? 'translate-x-0' : 'translate-x-[calc(100%-2.75rem)]'
      }`}
    >
      {/* Icon (always visible — the part that peeks out when tucked) */}
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center">
        <BagIcon className="h-5 w-5" />
        <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink-900 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-brand-primary">
          {count > 99 ? '99+' : count}
        </span>
      </span>
      {/* Count + total — the revealed portion */}
      <span className="flex flex-col items-start whitespace-nowrap pr-1 leading-tight">
        <span className="text-[10px] font-medium text-white/85">
          {count} Item{count === 1 ? '' : 's'}
        </span>
        <span className="text-xs font-bold">{fmtPrice(subtotal)}</span>
      </span>
    </button>
  );
}

function BagIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8h12l-1 12H7L6 8Z" />
      <path d="M9 8V6a3 3 0 0 1 6 0v2" />
    </svg>
  );
}
