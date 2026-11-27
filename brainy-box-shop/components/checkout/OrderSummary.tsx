'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { CartLine } from '@/lib/cart';
import { fmtPrice } from '@/lib/format';
import { useUiT } from '@/lib/useLang';
import SmartImage from '@/components/shared/SmartImage';
import { validateCoupon } from '@/lib/clientApi';
import { getActiveCoupon, markOfferUsed } from '@/lib/account';
import { isValidBdPhone } from '@/lib/phone';

export interface AppliedCoupon {
  code: string;
  discountAmount: number;
}

/**
 * Order summary on checkout. Bordered card with:
 *   · "Your Order" header
 *   · Each line with name + "X qty" + line total
 *   · Subtotal / Shipment / Total rows
 *   · (optional) Discount-code dropdown + Place Order button
 *
 * `showActions` controls whether the coupon + Place Order live inside this
 * card. On mobile they're rendered separately AFTER the form (see
 * CheckoutPageBody), so the card here passes showActions={false} on small
 * screens and the actions render last in the page flow instead.
 *
 * Promo code is captured locally and validated on submit — Phase 2
 * will wire the validation to the backend's coupon endpoint.
 */
export default function OrderSummary({
  lines,
  subtotal,
  shipping,
  discount = 0,
  title,
  onPlaceOrder,
  placing,
  showActions = true,
}: {
  lines: CartLine[];
  subtotal: number;
  /** Delivery charge (computed from the selected district). */
  shipping: number;
  /** Coupon discount amount (see AppliedCoupon), already validated. */
  discount?: number;
  /** Merchant-editable "Your Order" heading. */
  title?: string;
  onPlaceOrder: () => void;
  placing?: boolean;
  showActions?: boolean;
}) {
  const t = useUiT();

  const total = Math.max(0, subtotal + shipping - discount);
  const empty = lines.length === 0;

  return (
    <section
      aria-label="Order summary"
      className="rounded-card border border-ink-200 bg-white p-4 sm:p-6"
    >
      <h3 className="border-b border-ink-200 pb-3 text-center text-base font-semibold text-ink-900">
        {title || t('yourOrder')}
      </h3>

      {empty ? (
        <p className="mt-6 text-center text-sm text-ink-500">{t('cartEmpty')}</p>
      ) : (
        <>
          {/* Product list — image + linked name + qty + price. */}
          <ul className="mt-5 space-y-4">
            {lines.map((line) => (
              <li key={line.key} className="flex items-center gap-3">
                <Link
                  href={`/products/${line.slug}`}
                  className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-ink-100 bg-ink-50"
                >
                  {line.imageSrc ? (
                    <SmartImage
                      src={line.imageSrc}
                      alt={line.imageAlt || line.name}
                      sizes="64px"
                    />
                  ) : null}
                  <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-primary px-1 text-[10px] font-bold text-white ring-2 ring-white">
                    {line.qty}
                  </span>
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/products/${line.slug}`}
                    className="line-clamp-2 text-sm font-medium text-ink-900 hover:text-brand-primary"
                  >
                    {line.name}
                  </Link>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {t('qty')}: {line.qty}
                  </p>
                </div>
                <p className="shrink-0 self-start text-sm font-semibold text-ink-900">
                  {fmtPrice(line.unitPrice * line.qty)}
                </p>
              </li>
            ))}
          </ul>

          <Divider />

          <Row label={t('subtotal')} value={fmtPrice(subtotal)} />
          <Row
            label={t('shipping')}
            value={shipping > 0 ? fmtPrice(shipping) : t('shippingPickDistrict')}
          />
          {discount > 0 && (
            <Row label={t('discount')} value={`− ${fmtPrice(discount)}`} />
          )}

          <Divider />

          <Row label={t('total')} value={fmtPrice(total)} emphasis />

          {/* Coupon + Place Order live inside the card ONLY on desktop.
              On mobile they render last, after the form (see
              CheckoutPageBody), so this block is hidden below lg. */}
          {showActions && (
            <div className="hidden lg:block">
              <CouponField
                className="mt-6"
                subtotal={subtotal}
                applied={null}
                onApplied={() => {}}
              />
              <PlaceOrderButton
                className="mt-6"
                onPlaceOrder={onPlaceOrder}
                disabled={empty}
                placing={placing}
              />
            </div>
          )}
        </>
      )}
    </section>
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
    <div className="mt-3 flex items-baseline justify-between">
      <p
        className={
          emphasis
            ? 'text-base font-semibold text-ink-900'
            : 'text-sm font-medium text-ink-700'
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
  return <hr className="my-4 border-t border-dashed border-ink-200" />;
}

/* Collapsible discount-code field. Starts hidden behind a "Have a discount
   code?" toggle so it doesn't clutter checkout; expands with a smooth
   height animation on click. Exported so it can render both inside the
   summary card (desktop) and in the mobile actions block.
   Controlled: the applied coupon lives in the parent (CheckoutPageBody) so
   it can feed both this field's "applied" chip AND OrderSummary's discount
   row/total — they'd drift out of sync as two independent copies. */
export function CouponField({
  className = '',
  subtotal,
  contact,
  applied,
  onApplied,
}: {
  className?: string;
  subtotal: number;
  contact?: { email?: string; phone?: string };
  applied: AppliedCoupon | null;
  onApplied: (coupon: AppliedCoupon | null) => void;
}) {
  const t = useUiT();
  // NOTE: this component is 'use client' but Next still SERVER-renders it
  // on first load, where localStorage does not exist. Reading
  // getActiveCoupon() from a useState initializer therefore returned null
  // on the server, so a code issued by the lead-capture popup never
  // reached the field — the shopper had to copy it by hand. Anything
  // derived from localStorage has to be applied AFTER mount instead.
  const [promoCode, setPromoCode] = useState('');
  const [open, setOpen] = useState(!!applied);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  // `silent` suppresses the rejection message. Used by the auto-apply
  // below: a saved code that has since expired, or that needs a higher
  // subtotal, must not greet the shopper with a red error for something
  // they never clicked. The code stays in the field, so pressing Apply
  // still shows them exactly why it was refused.
  const applyCode = useCallback(
    async (raw: string, silent = false) => {
      const code = raw.trim();
      if (!code) return;
      setChecking(true);
      setError('');
      try {
        const result = await validateCoupon(code, subtotal, contact);
        if (result.eligible) {
          onApplied({ code: code.toUpperCase(), discountAmount: result.discountAmount });
          // A coupon is in play — stop advertising the popup's offer.
          markOfferUsed();
        } else {
          onApplied(null);
          if (!silent) setError(result.reason);
        }
      } catch {
        onApplied(null);
        if (!silent) setError(t('couponCheckFailed'));
      } finally {
        setChecking(false);
      }
    },
    [subtotal, contact, onApplied, t],
  );

  const apply = () => applyCode(promoCode);

  // Carry a coupon the shop already issued this shopper (the popup saved
  // it to localStorage) straight through to a working discount: fill the
  // field, open the section so the discount is visible rather than
  // silent, and apply it. Runs once — the ref keeps a re-render or a
  // subtotal change from re-applying, and a code the shopper has since
  // removed is not resurrected.
  const autoApplied = useRef(false);
  useEffect(() => {
    if (autoApplied.current || applied) return;
    const saved = getActiveCoupon()?.code;
    if (!saved) return;
    autoApplied.current = true;
    setPromoCode(saved);
    setOpen(true);
    void applyCode(saved, true);
  }, [applied, applyCode]);

  // Re-check an applied coupon once the shopper's phone is usable. A code
  // is usually applied before then — the popup auto-applies it on load —
  // so it was checked as an unidentified guest. Rules like "first order
  // only" or a per-customer limit only bite once the phone identifies a
  // returning customer, and the backend re-checks at order time anyway:
  // correcting the total here is far better than refusing at the last step.
  const appliedCode = applied?.code || '';
  const phone = (contact?.phone || '').trim();
  const email = (contact?.email || '').trim();
  const lastChecked = useRef('');
  const onAppliedRef = useRef(onApplied);
  onAppliedRef.current = onApplied;
  useEffect(() => {
    if (!appliedCode || !isValidBdPhone(phone)) return;
    const key = `${appliedCode}|${phone}|${email}|${subtotal}`;
    if (lastChecked.current === key) return;
    const timer = setTimeout(async () => {
      lastChecked.current = key;
      try {
        const result = await validateCoupon(appliedCode, subtotal, { phone, email });
        if (!result.eligible) {
          onAppliedRef.current(null);
          setPromoCode(appliedCode);
          setOpen(true);
          setError(result.reason);
        }
      } catch {
        /* network hiccup — leave it applied; the order endpoint re-checks */
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [appliedCode, phone, email, subtotal]);

  function remove() {
    onApplied(null);
    setPromoCode('');
    setError('');
  }

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-sm font-medium text-ink-700 transition hover:text-ink-900"
      >
        <span className="inline-flex items-center gap-2">
          <TagIcon />
          {t('promoLabel')}
        </span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`h-4 w-4 text-ink-500 transition-transform duration-300 ${open ? 'rotate-180' : ''}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {/* grid-rows height animation — no measuring needed. */}
      <div
        className={`grid transition-all duration-300 ease-out ${
          open ? 'mt-3 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          {applied ? (
            <div className="flex items-center justify-between gap-2 rounded-full border border-ink-900/10 bg-ink-50 px-4 py-2 text-sm">
              <span className="font-semibold text-ink-900">{applied.code}</span>
              <button
                type="button"
                onClick={remove}
                className="text-xs font-medium text-ink-500 underline hover:text-ink-700"
              >
                {t('couponRemove')}
              </button>
            </div>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                {/* min-w-0 on the input: a flex item's default min-width is
                    "auto" (its content size), which refuses to shrink below
                    that — on a ~360-400px phone that pushes the shrink-0
                    Apply button past the row's overflow-hidden ancestor and
                    clips it. min-w-0 lets the input actually give up space. */}
                <input
                  id="promo"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      apply();
                    }
                  }}
                  placeholder={t('promoPh')}
                  className="h-10 min-w-0 flex-1 rounded-full border border-ink-200 bg-white px-3.5 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none sm:px-4"
                />
                <button
                  type="button"
                  onClick={apply}
                  disabled={!promoCode.trim() || checking}
                  className="h-10 shrink-0 whitespace-nowrap rounded-full bg-ink-900 px-3.5 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-50 sm:px-5"
                >
                  {checking ? t('couponApplying') : t('apply')}
                </button>
              </div>
              {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* The black "Place Order" pill with the arrow badge. Exported so it can
   render inside the summary (desktop) or in the mobile actions block. */
export function PlaceOrderButton({
  onPlaceOrder,
  disabled,
  placing,
  className = '',
}: {
  onPlaceOrder: () => void;
  disabled?: boolean;
  placing?: boolean;
  className?: string;
}) {
  const t = useUiT();
  return (
    <button
      type="button"
      onClick={onPlaceOrder}
      disabled={disabled || placing}
      className={`inline-flex w-full items-center justify-between gap-2 rounded-full bg-ink-900 px-6 py-3 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {placing ? t('placingOrder') : t('placeOrder')}
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-900">
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
          <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    </button>
  );
}

function TagIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 text-ink-500" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11V5a2 2 0 0 1 2-2h6l9 9-8 8-9-9Z" />
      <circle cx="7.5" cy="7.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}
