'use client';

import { useState } from 'react';
import Link from 'next/link';
import SmartImage from '@/components/shared/SmartImage';
import RemoveFromCartConfirm from '@/components/cart/RemoveFromCartConfirm';
import { useCart } from '@/lib/cart';
import { fmtPrice } from '@/lib/format';

/**
 * Cart modal that opens after "Add to Cart" or when the visitor
 * clicks the cart icon in the header. Centered card (per Figma —
 * not a right-edge slide-over). Backdrop dims and click-closes.
 *
 * Markup:
 *   1. "Your cart" title + close (×)
 *   2. Free-shipping progress message
 *   3. Line item card(s) — image / name / variant / qty stepper / trash / line price
 *   4. Dark "Estimated total" panel with View Cart + Check Out buttons
 *
 * Empty state shows a gentle message + Continue Shopping button.
 */
export default function CartDrawer() {
  const cart = useCart();

  if (!cart.drawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close cart"
        onClick={cart.closeDrawer}
        className="absolute inset-0 cursor-default bg-black/50"
      />

      <div
        role="dialog"
        aria-label="Your cart"
        className="relative z-10 flex max-h-[90vh] w-full max-w-[560px] flex-col overflow-hidden rounded-card bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between px-6 py-5">
          <h2 className="text-2xl font-bold text-ink-900">Your cart</h2>
          <button
            type="button"
            onClick={cart.closeDrawer}
            aria-label="Close cart"
            className="flex h-9 w-9 items-center justify-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-900"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
              <path
                d="m6 6 12 12M18 6 6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 pb-6">
          {cart.lines.length === 0 ? (
            <EmptyCart onContinue={cart.closeDrawer} />
          ) : (
            <>
              <ul className="space-y-3">
                {cart.lines.map((line) => (
                  <LineItem key={line.key} line={line} />
                ))}
              </ul>

              <SummaryPanel
                subtotal={cart.subtotal}
                onContinue={cart.closeDrawer}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function LineItem({
  line,
}: {
  line: ReturnType<typeof useCart>['lines'][number];
}) {
  const cart = useCart();
  const lineTotal = line.unitPrice * line.qty;
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  return (
    <li className="flex items-stretch gap-4 rounded-card border border-ink-100 p-3">
      {confirmingRemove && (
        <RemoveFromCartConfirm
          line={line}
          onCancel={() => setConfirmingRemove(false)}
          onConfirm={() => {
            setConfirmingRemove(false);
            cart.remove(line.key);
          }}
        />
      )}
      <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-card bg-ink-100">
        {line.imageSrc ? (
          <SmartImage
            src={line.imageSrc}
            alt={line.imageAlt}
            fit="contain"
            sizes="80px"
          />
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/products/${line.slug}`}
              onClick={cart.closeDrawer}
              className="block truncate text-base font-semibold text-ink-900 hover:text-ink-700"
            >
              {line.name}
            </Link>
            {line.variantLabel && (
              <p className="mt-0.5 text-sm text-ink-500">{line.variantLabel}</p>
            )}
          </div>
          <p className="shrink-0 text-base font-bold text-ink-900">
            {fmtPrice(lineTotal)}
          </p>
        </div>

        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <div className="flex items-center rounded-full border border-ink-200 px-2">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() =>
                line.qty <= 1
                  ? setConfirmingRemove(true)
                  : cart.setQty(line.key, line.qty - 1)
              }
              className="flex h-8 w-8 items-center justify-center text-ink-700 hover:text-ink-900"
            >
              −
            </button>
            <span className="min-w-[2rem] text-center text-sm font-semibold text-ink-900">
              {line.qty}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => cart.setQty(line.key, line.qty + 1)}
              className="flex h-8 w-8 items-center justify-center text-ink-700 hover:text-ink-900"
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={() => setConfirmingRemove(true)}
            aria-label={`Remove ${line.name}`}
            className="flex h-9 w-9 items-center justify-center text-ink-500 hover:text-rose-500"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m-7 0v12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V7"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>
    </li>
  );
}

function SummaryPanel({
  subtotal,
  onContinue,
}: {
  subtotal: number;
  onContinue: () => void;
}) {
  return (
    <div className="mt-6 rounded-card bg-ink-900 p-5 text-white">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-ink-200">Estimated total</p>
          <p className="mt-1 text-2xl font-bold sm:text-3xl">
            {fmtPrice(subtotal)}
          </p>
        </div>
        <p className="max-w-[200px] pt-1 text-right text-xs text-ink-300">
          Taxes and shipping calculated at checkout.
        </p>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        <Link
          href="/cart"
          onClick={onContinue}
          className="flex h-11 items-center justify-center rounded-full border border-white/30 text-sm font-semibold text-white hover:bg-white/10"
        >
          View Cart
        </Link>
        <Link
          href="/checkout"
          onClick={onContinue}
          className="flex h-11 items-center justify-center rounded-full bg-white text-sm font-semibold text-ink-900 hover:bg-ink-100"
        >
          Check Out
        </Link>
      </div>
    </div>
  );
}

function EmptyCart({ onContinue }: { onContinue: () => void }) {
  return (
    <div className="flex flex-col items-center gap-5 py-12 text-center">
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
        <p className="text-lg font-semibold text-ink-900">Your cart is empty</p>
        <p className="mt-1 text-sm text-ink-500">
          Add a few toys to get started.
        </p>
      </div>
      <button
        type="button"
        onClick={onContinue}
        className="rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white hover:bg-ink-700"
      >
        Continue shopping
      </button>
    </div>
  );
}
