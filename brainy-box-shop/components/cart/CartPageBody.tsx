'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useCart } from '@/lib/cart';
import { trackViewCart } from '@/lib/tracking';
import CartLineRow from './CartLineRow';
import CartSummary from './CartSummary';

/**
 * Cart page body — split into the title row, left line-item list,
 * and right CartSummary panel. Empty state shown when the cart has
 * no lines.
 *
 * Wrapped in a client component because every section reads from
 * the cart context. The route file (app/cart/page.tsx) stays a
 * server component for SEO and just renders <CartPageBody />.
 */
export default function CartPageBody() {
  const cart = useCart();

  // GA4 view_cart — once per page visit, once the cart has hydrated
  // from localStorage (cart starts empty on the server render).
  const fired = useRef(false);
  useEffect(() => {
    if (fired.current || cart.lines.length === 0) return;
    fired.current = true;
    trackViewCart(cart.lines, cart.subtotal);
  }, [cart.lines, cart.subtotal]);

  return (
    <section className="mx-auto max-w-page px-6 py-10">
      <h1 className="text-3xl font-bold text-ink-900 sm:text-4xl">Your cart</h1>

      {cart.lines.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="mt-8 grid gap-10 lg:grid-cols-[1.6fr_1fr]">
          <ul className="border-t border-ink-100">
            {cart.lines.map((line) => (
              <CartLineRow key={line.key} line={line} />
            ))}
          </ul>
          <CartSummary />
        </div>
      )}
    </section>
  );
}

function EmptyState() {
  return (
    <div className="mt-12 flex flex-col items-center gap-5 rounded-card border border-dashed border-ink-200 bg-white py-16 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-ink-50 text-ink-500">
        <svg viewBox="0 0 24 24" fill="none" className="h-7 w-7">
          <path
            d="M3 6h2l2 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1.5-9H7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <div>
        <p className="text-lg font-semibold text-ink-900">
          Your cart is empty
        </p>
        <p className="mt-1 text-sm text-ink-500">
          Browse the catalogue and add a few toys to get started.
        </p>
      </div>
      <Link
        href="/shop"
        className="rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white hover:bg-ink-700"
      >
        Continue shopping
      </Link>
    </div>
  );
}
