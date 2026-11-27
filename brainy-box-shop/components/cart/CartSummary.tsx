'use client';

import Link from 'next/link';
import { useCart } from '@/lib/cart';
import { fmtPrice } from '@/lib/format';

/**
 * Right-side totals panel on the /cart page. Beige rounded card with
 * a hairline divider between groups and a CTA pill at the bottom.
 *
 * Shipping rates today are flat-rate (we don't have a rates service
 * yet) — `flatRate` is configurable but defaults to 150৳ which matches
 * the Figma. Phase 2 will swap this for a real Pathao rate lookup
 * based on the visitor's selected delivery zone.
 */
const FLAT_RATE = 150;
const DEFAULT_SHIPPING_CITY = 'Dhaka';

export default function CartSummary() {
  const cart = useCart();
  // Flat delivery charge whenever there's anything in the cart. No
  // free-shipping threshold.
  const shipping = cart.subtotal > 0 ? FLAT_RATE : 0;
  const total = cart.subtotal + shipping;

  return (
    <aside className="lg:sticky lg:top-24">
      <div className="rounded-card bg-[#FBF6EC] p-6 lg:p-8">
        <Row label="Subtotal" value={fmtPrice(cart.subtotal)} />

        <Divider />

        <div className="space-y-3">
          <p className="text-sm font-semibold text-ink-900">Shipment:</p>
          <div className="flex items-baseline justify-between">
            <p className="text-sm text-ink-700">Flat rate:</p>
            <p className="text-sm font-semibold text-ink-900">
              {fmtPrice(shipping)}
            </p>
          </div>
          <p className="text-sm text-ink-700">
            Shipping to <span className="font-semibold">{DEFAULT_SHIPPING_CITY}.</span>
          </p>
        </div>

        <Divider />

        <Row
          label="Total"
          value={fmtPrice(total)}
          emphasis
        />

        <Link
          href="/checkout"
          aria-disabled={cart.subtotal === 0}
          onClick={(e) => {
            if (cart.subtotal === 0) e.preventDefault();
          }}
          className={`mt-6 inline-flex w-full items-center justify-between gap-2 rounded-full px-6 py-3 text-sm font-semibold text-white transition ${
            cart.subtotal === 0
              ? 'cursor-not-allowed bg-ink-300'
              : 'bg-ink-900 hover:bg-ink-700'
          }`}
        >
          Proceed to checkout
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-900">
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M6 7h12l-1.2 11.2A2 2 0 0 1 14.81 20H9.2a2 2 0 0 1-1.99-1.8L6 7Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path d="M9 7V5a3 3 0 1 1 6 0v2" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </span>
        </Link>
      </div>
    </aside>
  );
}

function Row({
  label,
  value,
  emphasis,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between">
      <p
        className={
          emphasis
            ? 'text-base font-semibold text-ink-900'
            : 'text-sm font-semibold text-ink-900'
        }
      >
        {label}
      </p>
      <p
        className={
          emphasis
            ? 'text-lg font-bold text-ink-900'
            : 'text-base font-semibold text-ink-900'
        }
      >
        {value}
      </p>
    </div>
  );
}

function Divider() {
  return <hr className="my-5 border-t border-dashed border-ink-200" />;
}
