'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Product } from '@/lib/types';
import { useAddToCart } from '@/lib/useAddToCart';
import { useWishlist } from '@/lib/wishlist';

/**
 * Hover action bar for product cards: an "Add to Cart" button plus a
 * "Shop" (view) button. Hidden by default; slides up + fades in when
 * the card is hovered or keyboard-focused. Drop it inside the card's
 * image container (which must be `relative`) and put `group` on the
 * card wrapper. Use variant="inline" for an always-visible row (list
 * layouts).
 */
export default function ProductHoverActions({
  product,
  variant = 'overlay',
}: {
  product: Product;
  variant?: 'overlay' | 'inline';
}) {
  const router = useRouter();
  const { addToCart, outOfStock, label } = useAddToCart(product);
  const { has, toggle } = useWishlist();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const inWishlist = mounted && has(product.id);

  function shop(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    router.push(`/products/${product.slug}`);
  }

  function wishlist(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    toggle(product);
  }

  // Out of stock → the primary action becomes "Add to Wishlist" (you
  // can't buy it, but you can save it for when it's restocked).
  const primary = outOfStock ? (
    <button
      type="button"
      onClick={wishlist}
      aria-pressed={inWishlist}
      className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold shadow-md transition ${
        inWishlist
          ? 'bg-rose-500 text-white hover:bg-rose-600'
          : 'bg-ink-900 text-white hover:bg-ink-700'
      }`}
    >
      <HeartIcon filled={inWishlist} />
      <span className="truncate">
        {inWishlist ? 'In Wishlist' : 'Add to Wishlist'}
      </span>
    </button>
  ) : (
    <button
      type="button"
      onClick={addToCart}
      className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1D7C93] px-3 py-2 text-xs font-semibold text-white shadow-md transition hover:bg-[#17697d]"
    >
      <CartIcon />
      <span className="truncate">{label}</span>
    </button>
  );

  const buttons = (
    <>
      {primary}
      <button
        type="button"
        onClick={shop}
        className="flex shrink-0 items-center justify-center rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-ink-900 shadow-md transition hover:bg-ink-100"
      >
        Shop
      </button>
    </>
  );

  if (variant === 'inline') {
    return <div className="flex items-center gap-2">{buttons}</div>;
  }

  // Always visible below `sm:` — there's no hover/focus state on a touch
  // screen, so gating visibility on it made Add to Cart unreachable by tap
  // on phones (the whole card is a <Link>, so a tap just navigates). Only
  // pointer/keyboard users (sm: and up, where hover is meaningful) get the
  // reveal-on-hover treatment.
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex translate-y-0 items-center gap-2 p-2.5 opacity-100 transition duration-200 sm:pointer-events-none sm:translate-y-3 sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:pointer-events-auto sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100">
      {buttons}
    </div>
  );
}

function HeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-3.5 w-3.5 shrink-0"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        d="M12 21s-7-4.35-9.5-9.21C1 8.5 3 4.5 7 4.5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 4 0 6 4 4.5 7.29C19 16.65 12 21 12 21Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CartIcon({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h7.7a1.5 1.5 0 0 0 1.5-1.2L21 8H6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.5" cy="20" r="1.3" fill="currentColor" />
      <circle cx="17.5" cy="20" r="1.3" fill="currentColor" />
    </svg>
  );
}
