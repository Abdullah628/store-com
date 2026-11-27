'use client';

import { useEffect } from 'react';
import Link from 'next/link';

/**
 * Post-order confirmation modal. Shown after a successful checkout instead
 * of routing away — reassures the shopper the order landed and that the
 * store will call to confirm. Includes the company name and (when known)
 * the order/tracking token.
 */
export default function OrderThankYouModal({
  open,
  companyName,
  orderToken,
  onClose,
}: {
  open: boolean;
  companyName: string;
  orderToken?: string;
  onClose: () => void;
}) {
  // Lock body scroll + close on Escape while open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const store = companyName?.trim() || 'our store';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="thankyou-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Celebratory header band */}
        <div className="relative flex flex-col items-center gap-3 bg-gradient-to-br from-emerald-500 to-teal-600 px-6 pb-8 pt-10 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-lg">
            <svg viewBox="0 0 24 24" className="h-9 w-9 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m4 12 5 5L20 6" />
            </svg>
          </span>
          <h2 id="thankyou-title" className="text-2xl font-extrabold text-white">
            Thank you! 🎉
          </h2>
          <p className="text-sm font-medium text-white/90">
            Your order has been received
          </p>
        </div>

        {/* Body */}
        <div className="px-6 py-6 text-center">
          <p className="text-base leading-relaxed text-ink-700">
            Thank you for shopping with{' '}
            <span className="font-bold text-ink-900">{store}</span>!
          </p>
          <p className="mt-3 flex items-start justify-center gap-2 rounded-2xl bg-ink-50 px-4 py-3 text-sm leading-relaxed text-ink-700">
            <PhoneGlyph />
            <span>
              Our representative will <strong className="text-ink-900">call you shortly</strong> to
              confirm your order and delivery details. Please keep your phone reachable.
            </span>
          </p>

          {orderToken && (
            <p className="mt-4 text-xs text-ink-500">
              Order reference:{' '}
              <span className="font-mono font-semibold text-ink-700">{orderToken}</span>
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <Link
              href="/shop"
              onClick={onClose}
              className="inline-flex flex-1 items-center justify-center rounded-full bg-ink-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-ink-700"
            >
              Continue Shopping
            </Link>
            {orderToken && (
              <Link
                href="/account"
                onClick={onClose}
                className="inline-flex flex-1 items-center justify-center rounded-full border border-ink-200 px-5 py-3 text-sm font-semibold text-ink-700 transition hover:border-ink-400 hover:text-ink-900"
              >
                View Order
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PhoneGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.7a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.4-1.1a2 2 0 0 1 2.1-.45c.9.3 1.8.5 2.7.6a2 2 0 0 1 1.7 2Z" />
    </svg>
  );
}
