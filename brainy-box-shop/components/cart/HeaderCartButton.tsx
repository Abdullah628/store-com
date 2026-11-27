'use client';

import { useCart } from '@/lib/cart';

/**
 * Client-only cart trigger in the site header. Clicking opens the
 * cart drawer instead of navigating away — drops the visitor straight
 * into the cart UI without leaving the page they're shopping on.
 *
 * Shows a small count badge over the icon when the cart has at least
 * one item. Hidden until the first cart line is added.
 */
export default function HeaderCartButton() {
  const cart = useCart();
  return (
    <button
      type="button"
      onClick={cart.openDrawer}
      aria-label={`Open cart${cart.count ? ` (${cart.count} item${cart.count === 1 ? '' : 's'})` : ''}`}
      className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink-700 hover:bg-ink-100 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
        <path
          d="M5 7h14l-1.4 9.2a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8L5 7Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M9 7V5a3 3 0 1 1 6 0v2" stroke="currentColor" strokeWidth="1.5" />
      </svg>
      {cart.count > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-ink-900 px-1 text-[10px] font-bold text-white">
          {cart.count > 99 ? '99+' : cart.count}
        </span>
      )}
    </button>
  );
}
