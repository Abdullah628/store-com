'use client';

import { useEffect, useState } from 'react';
import type { Product } from '@/lib/types';
import { useWishlist } from '@/lib/wishlist';

/**
 * Heart toggle that saves/removes a product from the wishlist. Two
 * looks:
 *   · variant="corner" — a small floating circle for the top corner of
 *     a product image (default).
 *   · variant="inline" — a labelled button for the product detail page.
 *
 * Stops event propagation so it works inside a card that is itself a
 * link. SSR-safe: reads wishlist state on the client only.
 */
export default function WishlistButton({
  product,
  variant = 'corner',
  className = '',
  addLabel = 'Save',
  savedLabel = 'Saved',
}: {
  product: Product;
  variant?: 'corner' | 'inline';
  className?: string;
  addLabel?: string;
  savedLabel?: string;
}) {
  const { has, toggle } = useWishlist();
  const [mounted, setMounted] = useState(false);
  // Avoid a hydration flash: render the neutral (not-saved) state until
  // the client has mounted and read localStorage.
  useEffect(() => setMounted(true), []);
  const saved = mounted && has(product.id);

  function onClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    toggle(product);
  }

  if (variant === 'inline') {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={saved}
        className={`inline-flex items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-sm font-semibold transition ${
          saved
            ? 'border-rose-300 bg-rose-50 text-rose-600'
            : 'border-ink-200 text-ink-800 hover:border-ink-400'
        } ${className}`}
      >
        <Heart filled={saved} className="h-4 w-4" />
        {saved ? savedLabel : addLabel}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={saved ? 'Remove from wishlist' : 'Add to wishlist'}
      aria-pressed={saved}
      className={`absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 shadow-sm backdrop-blur transition hover:bg-white ${
        saved ? 'text-rose-500' : 'text-ink-500'
      } ${className}`}
    >
      <Heart filled={saved} className="h-4 w-4" />
    </button>
  );
}

function Heart({ filled, className }: { filled: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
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
