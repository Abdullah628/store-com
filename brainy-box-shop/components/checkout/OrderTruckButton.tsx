'use client';

import { useRef, useState } from 'react';
import styles from './OrderTruckButton.module.css';

/**
 * The animated "Complete Order" button (delivery-truck animation, ported
 * from the CodePen by AceNKL). On click it:
 *   1. runs the ~10s truck animation, and
 *   2. in parallel fires `onPlaceOrder()` (the real order request).
 * On success it lets the animation reach the "Order Placed ✓" state, then
 * calls `onSuccess()` (which opens the thank-you modal). If the order
 * fails, the animation stops early and `onError(message)` is called so the
 * page can show the error inline.
 *
 * `label` overrides the resting text (defaults to "Complete Order").
 */
const ANIM_MS = 3200; // matches the (shortened) CSS animation length

export default function OrderTruckButton({
  onPlaceOrder,
  onSuccess,
  onError,
  disabled,
  label = 'Complete Order',
  className = '',
}: {
  onPlaceOrder: () => Promise<unknown>;
  onSuccess: () => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  const [animating, setAnimating] = useState(false);
  const timerRef = useRef<number | null>(null);

  async function handleClick() {
    if (animating || disabled) return;
    setAnimating(true);

    // Kick off the real order alongside the animation.
    let ok = false;
    let errMsg = '';
    try {
      await onPlaceOrder();
      ok = true;
    } catch (err) {
      errMsg = err instanceof Error ? err.message : 'Could not place your order.';
    }

    if (!ok) {
      // Fail fast — drop the animation and report the error.
      setAnimating(false);
      onError?.(errMsg);
      return;
    }

    // Success — let the truck finish, then open the thank-you modal and
    // reset the button.
    timerRef.current = window.setTimeout(() => {
      setAnimating(false);
      onSuccess();
    }, ANIM_MS);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || animating}
      aria-label={label}
      className={`${styles.order} ${animating ? styles.animate : ''} ${className}`}
    >
      <span className={styles.default}>
        {label}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={styles.arrow}
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </span>
      <span className={styles.success}>
        Order Placed
        <svg viewBox="0 0 12 10">
          <polyline points="1.5 6 4.5 9 10.5 1" />
        </svg>
      </span>
      <div className={styles.box} />
      <div className={styles.truck}>
        <div className={styles.back} />
        <div className={styles.front}>
          <div className={styles.window} />
        </div>
        <div className={`${styles.light} ${styles.top}`} />
        <div className={`${styles.light} ${styles.bottom}`} />
      </div>
      <div className={styles.lines} />
    </button>
  );
}
