'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useCart } from '@/lib/cart';
import type { CartLine } from '@/lib/cart';
import { getBuyNowItem, clearBuyNowItem } from '@/lib/buyNow';
import { useUiT } from '@/lib/useLang';
import { placeOrder, getVisitorId, CheckoutError } from '@/lib/clientApi';
import { isValidBdPhone } from '@/lib/phone';
import ContactDetailsForm, {
  CheckoutFormState,
  EMPTY_FORM,
} from './ContactDetailsForm';
import PaymentMethodsPanel, { PaymentMethod } from './PaymentMethodsPanel';
import OrderSummary, { CouponField, type AppliedCoupon } from './OrderSummary';
import { shippingForDistrict } from '@/lib/shipping';
import { CHECKOUT_DEFAULTS, type CheckoutContent } from './checkoutContent';
import OrderTruckButton from './OrderTruckButton';
import OrderThankYouModal from './OrderThankYouModal';
import {
  saveOrderToken,
  saveProfile,
  getProfile,
  saveActiveCoupon,
  getActiveCoupon,
  markOfferUsed,
} from '@/lib/account';
import { getAttribution } from '@/lib/attribution';
import {
  trackBeginCheckout,
  trackAddPaymentInfo,
  trackPurchase,
} from '@/lib/tracking';

const STORAGE_KEY = 'bb_checkout_form_v1';

/**
 * Top-level checkout page body. Holds the shared form / payment /
 * order state and wires everything together.
 *
 * Form state persists to localStorage so a refresh doesn't blow
 * away whatever the visitor has typed.
 *
 * On "Place Order" (Phase 1) we simply log the payload and route
 * to a thank-you placeholder. Phase 2 swaps that for a real
 * POST /api/public/orders that:
 *   · validates the cart and address
 *   · creates / updates the Customer
 *   · builds the WooCommerce order
 *   · returns an order token the storefront uses to navigate to
 *     /orders/<token> for tracking
 */
export default function CheckoutPageBody({
  companyName = '',
  content = CHECKOUT_DEFAULTS,
  shippingRates = { insideDhaka: 80, outsideDhaka: 120 },
}: {
  companyName?: string;
  content?: CheckoutContent;
  shippingRates?: { insideDhaka: number; outsideDhaka: number };
}) {
  const searchParams = useSearchParams();
  const cart = useCart();
  const t = useUiT();
  const [form, setForm] = useState<CheckoutFormState>(EMPTY_FORM);
  // Which payment methods the merchant has enabled (from the portal editor).
  // A method is on unless explicitly turned off (=== false).
  const codOn = content.payment.codEnabled !== false;
  const otherOn = content.payment.otherEnabled !== false;
  // Default the selection to the first enabled method (COD preferred).
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    codOn ? 'cod' : 'other',
  );
  // Keep the selected method valid if the enabled set doesn't include it
  // (e.g. the merchant disabled COD — snap to "other").
  useEffect(() => {
    if (paymentMethod === 'cod' && !codOn && otherOn) setPaymentMethod('other');
    else if (paymentMethod === 'other' && !otherOn && codOn)
      setPaymentMethod('cod');
  }, [paymentMethod, codOn, otherOn]);
  // Post-order thank-you modal state (opened after a successful order).
  const [thankYou, setThankYou] = useState<{ open: boolean; token?: string }>({
    open: false,
  });
  // Coupon applied via CouponField — lives here (not inside CouponField)
  // so both OrderSummary's discount row/total AND the placeOrder payload
  // stay in sync with a single source of truth.
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  // Remembers the placed order's tracking token between submit + success.
  const placedTokenRef = useRef('');

  // "Buy Now" mode: the shopper came straight from a product's Buy Now
  // button. The order uses that single stashed line INSTEAD of the cart, so
  // the cart is never touched. Read once on mount (sessionStorage isn't
  // available during SSR).
  const isBuyNow = searchParams.get('buynow') === '1';
  const [buyNowLine, setBuyNowLine] = useState<CartLine | null>(null);
  useEffect(() => {
    if (isBuyNow) setBuyNowLine(getBuyNowItem());
  }, [isBuyNow]);

  // The effective order lines + subtotal come from the buy-now item in
  // buy-now mode, otherwise from the cart.
  const lines: CartLine[] = isBuyNow
    ? buyNowLine
      ? [buyNowLine]
      : []
    : cart.lines;
  const subtotal = useMemo(
    () => lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0),
    [lines],
  );
  // Delivery charge derived from the shopper's selected district
  // (Inside Dhaka vs Outside Dhaka). 0 until a district is picked / cart empty.
  const shipping =
    lines.length > 0 ? shippingForDistrict(form.cityArea, shippingRates) : 0;

  // Hydrate form from localStorage once on mount. We tolerate any
  // schema drift by only spreading known fields onto EMPTY_FORM. If the
  // checkout form was never saved (a fresh visit) but the shopper has a
  // saved account profile from a past order, prefill from that so a
  // returning customer doesn't retype their details.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        setForm({ ...EMPTY_FORM, ...parsed });
        return;
      }
      const p = getProfile();
      if (p.fullName || p.phone || p.address) {
        setForm((prev) => ({
          ...prev,
          fullName: p.fullName || prev.fullName,
          phoneNumber: p.phone || prev.phoneNumber,
          email: p.email || prev.email,
          address: p.address || prev.address,
          cityArea: p.district || prev.cityArea,
        }));
      }
    } catch {
      /* ignore */
    }
  }, []);

  // Persist on every change.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
    } catch {
      /* ignore quota issues */
    }
  }, [form]);

  // GA4 begin_checkout — fires once per checkout visit, the moment we
  // actually have lines to show (immediately for a cart checkout; after
  // the buy-now line loads from sessionStorage for a Buy Now checkout).
  // Guarded with a ref so cart edits made WHILE on the checkout page
  // (e.g. removing a line) don't re-fire it.
  const beginCheckoutFired = useRef(false);
  useEffect(() => {
    if (beginCheckoutFired.current) return;
    if (lines.length === 0) return;
    beginCheckoutFired.current = true;
    trackBeginCheckout(lines, subtotal + shipping);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length]);

  // GA4 add_payment_info — fires whenever the shopper picks/changes a
  // payment method. Wrapped so CheckoutPageBody stays the single place
  // that knows the current line/value totals (PaymentMethodsPanel is
  // presentational and doesn't have that context).
  function handlePaymentMethodChange(method: PaymentMethod) {
    setPaymentMethod(method);
    if (lines.length > 0) {
      trackAddPaymentInfo(
        lines,
        subtotal + shipping,
        method === 'cod' ? 'Cash on Delivery' : 'Other',
      );
    }
  }

  // Per-field validation errors, shown inline under each field (no native
  // browser bubbles / alert popups). Cleared as the shopper fixes a field.
  const [errors, setErrors] = useState<FieldErrors>({});
  // A general (non-field) error banner — e.g. a failed server call.
  const [formError, setFormError] = useState<string | null>(null);

  function validate(): FieldErrors {
    const next: FieldErrors = {};
    for (const f of REQUIRED_FIELDS) {
      if (!String(form[f]).trim()) next[f] = t('fieldRequired');
    }
    // BD mobile numbers only: 11 digits starting 01[3-9] (a +880/880
    // country code is also accepted — see lib/phone.ts).
    if (form.phoneNumber.trim() && !isValidBdPhone(form.phoneNumber)) {
      next.phoneNumber = t('phoneInvalid');
    }
    // Validate email only if provided (it's optional).
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = t('emailInvalid');
    }
    return next;
  }

  // A sentinel thrown when the form fails client-side validation — lets the
  // order button abort its animation without showing a server-error banner
  // (the inline field errors already say what's wrong).
  const VALIDATION_ABORT = '__validation__';

  // The coupon passed validation when it was applied (often as a not-yet-
  // identified guest) but the backend refused it at order time — e.g. a
  // first-order-only code and the phone belongs to a returning customer.
  // No order was created. Drop the coupon so the summary shows the real
  // total, and ask the shopper to confirm rather than quietly charging
  // them more than the page promised.
  async function placeOrderOrDropCoupon(payload: Parameters<typeof placeOrder>[0]) {
    try {
      return await placeOrder(payload);
    } catch (err) {
      if (err instanceof CheckoutError && err.code === 'coupon_rejected') {
        setAppliedCoupon(null);
        saveActiveCoupon(null);
        throw new Error(`${err.message} ${t('couponRemovedRetry')}`);
      }
      throw err;
    }
  }

  // Validates, then places the order. Throws on invalid input or a failed
  // request — the OrderTruckButton uses that to decide success vs. error.
  async function submitOrder() {
    if (lines.length === 0) throw new Error(VALIDATION_ABORT);
    setFormError(null);

    const found = validate();
    if (Object.keys(found).length > 0) {
      setErrors(found);
      // Scroll the first invalid field into view + focus it.
      const firstKey =
        REQUIRED_FIELDS.find((f) => found[f]) ||
        (Object.keys(found)[0] as keyof CheckoutFormState);
      const el = document.querySelector<HTMLElement>(`[name="${firstKey}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
      throw new Error(VALIDATION_ABORT);
    }
    setErrors({});

    const result = await placeOrderOrDropCoupon({
      customer: {
        fullName: form.fullName,
        phoneNumber: form.phoneNumber,
        email: form.email,
        address: form.address,
        cityArea: form.cityArea,
        orderNote: form.orderNote,
      },
      items: lines.map((l) => ({
        productId: l.productId,
        quantity: l.qty,
        ...(l.variantId ? { variationId: l.variantId } : {}),
      })),
      paymentMethod,
      deliveryCharge: shipping,
      baby:
        form.babyName || form.babyGender || form.babyDob
          ? { name: form.babyName, gender: form.babyGender, dob: form.babyDob }
          : undefined,
      // First-touch order source (referrer / UTM). Lets the portal's Origin
      // column work for storefront orders even when Woo is disconnected.
      attribution: getAttribution() || undefined,
      couponCode: appliedCoupon?.code || undefined,
      sessionId: getVisitorId() || undefined,
    });

    // purchase (GA4 + Meta/TikTok) — fired right after the order is
    // confirmed, using the lines/shipping/subtotal still held in local
    // state (the placeOrder response itself doesn't echo back totals/
    // line items — see PlaceOrderResult — and lines is about to be
    // cleared below). Awaited because Enhanced Conversions hashes the
    // customer's email/phone/name first (Web Crypto is async); this
    // doesn't delay the UI — the thank-you flow proceeds immediately
    // after via handleOrderSuccess(), tracking just fires in the
    // background. fullName is split the same way the backend's own
    // customer sync does (first word = first name, rest = last name) —
    // there's no separate first/last field on this form.
    const orderTotal = Math.max(0, subtotal + shipping - (appliedCoupon?.discountAmount || 0));
    const [firstName, ...lastNameParts] = form.fullName.trim().split(/\s+/);
    trackPurchase({
      orderId: result.orderNumber || String(result.orderId),
      lines,
      shipping,
      total: orderTotal,
      customer: {
        email: form.email,
        phone: form.phoneNumber,
        firstName,
        lastName: lastNameParts.join(' '),
      },
      customerId: result.customerId,
      mongoOrderId: result.mongoOrderId,
    }).catch(() => {
      /* best-effort — never block checkout on a tracking failure */
    });

    // Clear only the source we ordered from — a buy-now order leaves the
    // cart untouched; a cart order clears the cart.
    if (isBuyNow) clearBuyNowItem();
    else cart.clear();
    placedTokenRef.current = result.token || '';

    // "Background login": remember this order + the shopper's details on this
    // device so My Account can list it and prefill the next checkout. No
    // password — the saved order token is how we look the order up later.
    if (result.token) {
      const first = lines[0];
      saveOrderToken({
        token: result.token,
        number: result.orderNumber || String(result.orderId || ''),
        placedAt: new Date().toISOString(),
        total: String(orderTotal),
        itemCount: lines.reduce((s, l) => s + l.qty, 0),
        firstItem: first?.name,
      });
    }
    saveProfile({
      fullName: form.fullName,
      email: form.email,
      phone: form.phoneNumber,
      district: form.cityArea,
      address: form.address,
    });
    // Coupon is single-use per checkout — clear it so a subsequent order
    // (without a page reload) doesn't silently reuse a stale applied state.
    if (appliedCoupon) {
      markOfferUsed();
      // The popup's personal code is single-use: once an order has spent
      // it, stop keeping it on the device, or the next checkout would try
      // (and quietly fail) to apply it again.
      if (getActiveCoupon()?.code?.toUpperCase() === appliedCoupon.code.toUpperCase()) {
        saveActiveCoupon(null);
      }
    }
    setAppliedCoupon(null);
  }

  // Called by the order button once the truck animation completes on a
  // successful order — opens the thank-you modal.
  function handleOrderSuccess() {
    setThankYou({ open: true, token: placedTokenRef.current || undefined });
  }

  // Called by the order button when the order request fails. We swallow the
  // validation sentinel (inline errors already shown) and surface real
  // server errors in the banner.
  function handleOrderError(message: string) {
    if (message === VALIDATION_ABORT) return;
    setFormError(message || 'Could not place your order.');
  }

  // Clear a field's error as soon as the shopper edits it.
  function updateForm(next: CheckoutFormState) {
    setForm(next);
    setErrors((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const cleared: FieldErrors = { ...prev };
      let changed = false;
      (Object.keys(cleared) as (keyof CheckoutFormState)[]).forEach((k) => {
        if (cleared[k] && String(next[k]).trim() !== String(form[k]).trim()) {
          delete cleared[k];
          changed = true;
        }
      });
      return changed ? cleared : prev;
    });
  }

  return (
    <section className="mx-auto max-w-page px-4 py-6 sm:px-6 sm:py-10">
      <h1 className="mb-5 text-center text-2xl font-bold text-ink-900 sm:mb-8 sm:text-3xl">
        {content.heading.pageTitle || t('checkout')}
      </h1>

      {/*
        Desktop: two columns — form on the LEFT (spanning both rows),
        order summary + payment stacked on the RIGHT.
        Mobile: single column, stacked as
            1) Order summary (the product list) — so the shopper sees
               WHAT they're buying first,
            2) the contact/shipping form,
            3) the payment methods.
        Explicit lg:col-start / lg:row-start place the three items into
        the desktop grid; mobile order-* controls the stack order.
      */}
      {formError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
          </svg>
          <span>{formError}</span>
        </div>
      )}

      {/* min-w-0 on the grid AND each item: grid/flex tracks default to
          min-width:auto, which refuses to shrink below their content's
          intrinsic size. If any inner element (a date input, a long word) is
          wider than the phone, the column would expand past the viewport and
          push the right side off-screen. min-w-0 lets the columns shrink to
          fit. This is the correct fix for the right-side cutoff — no clipping. */}
      <div className="grid min-w-0 grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2 lg:gap-x-10 lg:gap-y-8">
        {/* 1) Order summary — first on mobile, top-right on desktop. */}
        <div className="order-1 min-w-0 lg:col-start-2 lg:row-start-1">
          <OrderSummary
            lines={lines}
            subtotal={subtotal}
            shipping={shipping}
            discount={appliedCoupon?.discountAmount || 0}
            title={content.heading.summaryTitle}
            onPlaceOrder={() => {}}
            showActions={false}
          />
        </div>

        {/* 2) Contact / shipping form — second on mobile, left column
              (spanning both rows) on desktop. */}
        <div className="order-2 min-w-0 lg:col-start-1 lg:row-start-1 lg:row-span-3">
          <ContactDetailsForm
            value={form}
            onChange={updateForm}
            errors={errors}
            shippingTitle={content.heading.shippingTitle}
            babyTitle={content.baby.title}
            babyHint={content.baby.hint}
          />
        </div>

        {/* 3) Payment methods — on mobile below the form, on desktop below
              the summary. */}
        <div className="order-3 min-w-0 lg:col-start-2 lg:row-start-2">
          <PaymentMethodsPanel
            value={paymentMethod}
            onChange={handlePaymentMethodChange}
            content={content.payment}
          />
        </div>

        {/* 4) Coupon + the animated "Complete Order" button — rendered
              LAST, directly under the payment method on both mobile and
              desktop. On success it opens the thank-you modal. */}
        {lines.length > 0 && (
          <div className="order-4 flex min-w-0 flex-col items-stretch lg:col-start-2 lg:row-start-3">
            <CouponField
              subtotal={subtotal}
              contact={{ email: form.email, phone: form.phoneNumber }}
              applied={appliedCoupon}
              onApplied={setAppliedCoupon}
            />
            <div className="mt-5">
              <OrderTruckButton
                label={t('placeOrder')}
                onPlaceOrder={submitOrder}
                onSuccess={handleOrderSuccess}
                onError={handleOrderError}
                disabled={lines.length === 0}
              />
            </div>
          </div>
        )}
      </div>

      <OrderThankYouModal
        open={thankYou.open}
        companyName={companyName}
        orderToken={thankYou.token}
        onClose={() => setThankYou({ open: false })}
      />
    </section>
  );
}

// Per-field inline error messages, keyed by form field.
export type FieldErrors = Partial<Record<keyof CheckoutFormState, string>>;

// Only the fields we actually need to ship an order.
const REQUIRED_FIELDS = [
  'fullName',
  'phoneNumber',
  'address',
  'cityArea',
] as const satisfies ReadonlyArray<keyof CheckoutFormState>;
