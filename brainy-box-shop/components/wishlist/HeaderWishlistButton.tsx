'use client';

import Link from 'next/link';
import { useWishlist } from '@/lib/wishlist';

/**
 * Header wishlist link with a live count badge. Links to /wishlist.
 * Badge appears once at least one product is saved.
 */
export default function HeaderWishlistButton() {
  const { count } = useWishlist();
  return (
    <Link
      href="/wishlist"
      aria-label={`Wishlist${count ? ` (${count})` : ''}`}
      className="relative flex h-9 w-9 items-center justify-center rounded-full text-ink-700 hover:bg-ink-100 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
        <path
          d="M12 21s-7-4.35-9.5-9.21C1 8.5 3 4.5 7 4.5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 4 0 6 4 4.5 7.29C19 16.65 12 21 12 21Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      {count > 0 && (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
