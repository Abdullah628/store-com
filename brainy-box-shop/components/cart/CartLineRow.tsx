'use client';

import { useState } from 'react';
import Link from 'next/link';
import SmartImage from '@/components/shared/SmartImage';
import RemoveFromCartConfirm from '@/components/cart/RemoveFromCartConfirm';
import { useCart, type CartLine } from '@/lib/cart';
import { fmtPrice } from '@/lib/format';

/**
 * Single line item row on the /cart page. Wider and flatter than the
 * one in the drawer — the page can afford the breathing room.
 *
 *   image · name + variant · qty stepper · line total · trash
 *
 * Mobile: the row stacks vertically (image+title on top, controls
 * below). Desktop: single row, with the trash icon all the way right.
 */
export default function CartLineRow({ line }: { line: CartLine }) {
  const cart = useCart();
  const lineTotal = line.unitPrice * line.qty;
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  return (
    <li className="flex flex-col gap-4 border-b border-ink-100 py-6 sm:flex-row sm:items-center">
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
      <div className="flex items-center gap-4 sm:flex-1">
        <Link
          href={`/products/${line.slug}`}
          className="relative block h-24 w-24 shrink-0 overflow-hidden rounded-card bg-ink-100"
        >
          {line.imageSrc ? (
            <SmartImage
              src={line.imageSrc}
              alt={line.imageAlt}
              fit="contain"
              sizes="96px"
            />
          ) : null}
        </Link>
        <div className="min-w-0 flex-1">
          <Link
            href={`/products/${line.slug}`}
            className="text-base font-semibold text-ink-900 hover:text-ink-700"
          >
            {line.name}
          </Link>
          {line.variantLabel && (
            <p className="mt-1 text-sm text-ink-500">{line.variantLabel}</p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-6">
        <div className="flex items-center rounded-full border border-ink-200 px-2">
          <button
            type="button"
            aria-label="Decrease quantity"
            onClick={() =>
              line.qty <= 1
                ? setConfirmingRemove(true)
                : cart.setQty(line.key, line.qty - 1)
            }
            className="flex h-9 w-9 items-center justify-center text-ink-700 hover:text-ink-900"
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
            className="flex h-9 w-9 items-center justify-center text-ink-700 hover:text-ink-900"
          >
            +
          </button>
        </div>

        <p className="w-28 text-right text-base font-semibold text-ink-900">
          {fmtPrice(lineTotal)}
        </p>

        <button
          type="button"
          onClick={() => setConfirmingRemove(true)}
          aria-label={`Remove ${line.name}`}
          className="flex h-9 w-9 items-center justify-center text-ink-500 hover:text-rose-500"
        >
          <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
            <path
              d="M4 7h16M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m-7 0v12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V7"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
    </li>
  );
}
