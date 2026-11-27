'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useCart } from '@/lib/cart';
import { captureLead } from '@/lib/clientApi';
import {
  isSignedIn,
  getSavedOrders,
  saveProfile,
  saveActiveCoupon,
  hasUsedOffer,
  markOfferUsed,
  LEAD_CAPTURED_KEY,
} from '@/lib/account';
import { useUiT } from '@/lib/useLang';
import { offerAmount } from '@/lib/offerText';
import { trackLeadPopupShown, trackLeadCaptured } from '@/lib/tracking';
import { isValidBdPhone } from '@/lib/phone';

// The popup's look (gift box, moving light, toys, confetti, its CSS and
// artwork) lives in its own chunk that is fetched only when the popup is
// about to open — nothing of it is in the page's initial JS/CSS, and it is
// never in the server-rendered HTML.
const LeadPopupView = dynamic(() => import('./LeadPopupView'), { ssr: false });

// Closing the popup with the ✕ deliberately records nothing: it comes back
// on the next page view until the shopper signs up, is already registered /
// logged in, or has taken a coupon (see hasUsedOffer in lib/account.ts).
export const OPEN_LEAD_POPUP_EVENT = 'bb:open-lead-popup';
// "The shopper just added to cart" — offers the popup under the SAME
// eligibility rules as the automatic trigger, whatever trigger mode the
// campaign uses.
export const REQUEST_LEAD_POPUP_EVENT = 'bb:request-lead-popup';

// Crawlers and Lighthouse / PageSpeed never get the automatic popup: an
// interstitial in their render can only hurt the SEO and Core Web Vitals
// they measure, and they can't use the offer anyway.
const BOT_UA = /bot|crawl|spider|slurp|lighthouse|pagespeed|gtmetrix/i;

/**
 * "Add to cart → discount for your email/phone" popup. The backend already
 * resolved WHICH campaign (if any) matches this visitor (see
 * popupCampaign.service.js's selectCampaignForVisitor, which handles
 * registered/unregistered targeting and audience) and how it should
 * trigger (add-to-cart vs a timed delay — `trigger` prop).
 *
 * This component decides WHEN it shows. The rule is persistent: it shows on
 * every page view — a reload, or a move to another page — until the shopper
 * submits the form or is already registered / logged in. Closing it with
 * the ✕ only hides it for the current page. It never closes any other way
 * (no tap outside, no Escape). On success it issues a personal coupon and
 * "auto-logs in" the shopper the same way a real checkout does:
 * saveProfile() (see lib/account.ts) plus the backend's scoped session
 * cookie (see customerSession.service.js) — there's no password anywhere in
 * this app, so together those two ARE what "logged in" means here.
 */
type PopupOffer = { type: 'percentage' | 'fixed' | 'free_shipping'; value: number } | null | undefined;
/** The campaign's own wording (portal → Popup campaigns). Blank = built-in text. */
export type PopupCopy = {
  headline?: string;
  subheadline?: string;
  buttonLabel?: string;
  successMessage?: string;
  successNote?: string;
  continueLabel?: string;
};
type PopupTrigger = { mode: 'add_to_cart' | 'delay'; delaySeconds: number } | undefined;

export default function LeadCapturePopup({
  enabled,
  campaignId,
  copy = {},
  offer,
  trigger,
}: {
  enabled: boolean;
  campaignId?: string;
  copy?: PopupCopy;
  offer?: PopupOffer;
  trigger?: PopupTrigger;
}) {
  const cart = useCart();
  const t = useUiT();
  // The layout (and this popup with it) stays mounted across client-side
  // navigations, so the path is what tells us "a new page".
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const openRef = useRef(false);

  function show() {
    if (openRef.current) return;
    openRef.current = true;
    setOpen(true);
    trackLeadPopupShown();
  }

  function tryFire() {
    if (openRef.current) return;
    if (BOT_UA.test(navigator.userAgent)) return;
    if (isSignedIn() || getSavedOrders().length > 0 || hasUsedOffer()) return;
    show();
  }

  // Trigger: on add-to-cart (default). Fires whenever the cart has items —
  // on load, on every new page, and on each add — so a shopper who closed
  // it sees it again next time.
  useEffect(() => {
    if (!enabled) return;
    if ((trigger?.mode || 'add_to_cart') !== 'add_to_cart') return;
    if (cart.lines.length === 0) return;
    tryFire();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.lines.length, enabled, trigger?.mode, pathname]);

  // Trigger: after a configured delay. A fresh timer starts on every page
  // view (this effect re-runs on a reload and on every path change), so it
  // is once per page, not once per visit.
  useEffect(() => {
    if (!enabled) return;
    if (trigger?.mode !== 'delay') return;
    const ms = Math.max(1, trigger.delaySeconds || 8) * 1000;
    const timer = setTimeout(tryFire, ms);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, trigger?.mode, trigger?.delaySeconds, pathname]);

  // Explicit "Get coupon" tap (product-page offer strip): the shopper asked
  // for it, so skip the other eligibility guards — but never re-offer a
  // coupon they have already taken.
  useEffect(() => {
    if (!enabled) return;
    const onOpen = () => {
      if (!hasUsedOffer()) show();
    };
    window.addEventListener(OPEN_LEAD_POPUP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_LEAD_POPUP_EVENT, onOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // "Add to Cart" on the product page. Goes through tryFire(), so a
  // registered / logged-in shopper never sees it.
  useEffect(() => {
    if (!enabled) return;
    const onAdd = () => tryFire();
    window.addEventListener(REQUEST_LEAD_POPUP_EVENT, onAdd);
    return () => window.removeEventListener(REQUEST_LEAD_POPUP_EVENT, onAdd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // The ✕ — hides it for this page only; it is not remembered.
  function dismiss() {
    openRef.current = false;
    setOpen(false);
    if (status !== 'done') {
      setStatus('idle');
      setMessage('');
    }
  }

  async function submit(values: { fullName: string; email: string; phone: string }) {
    const fullName = values.fullName.trim();
    const email = values.email.trim();
    const phone = values.phone.trim();
    if (!fullName) {
      setStatus('error');
      setMessage(t('leadPopupNameRequired'));
      return;
    }
    if (!email || !phone) return;
    if (!isValidBdPhone(phone)) {
      setStatus('error');
      setMessage(t('phoneInvalid'));
      return;
    }
    setStatus('sending');
    setMessage('');
    try {
      const result = await captureLead(email, phone, fullName, campaignId);
      saveProfile({ fullName, email, phone });
      if (result.coupon) {
        saveActiveCoupon(result.coupon);
        setCouponCode(result.coupon.code);
      }
      trackLeadCaptured();
      setStatus('done');
      try {
        localStorage.setItem(LEAD_CAPTURED_KEY, '1');
      } catch {
        /* ignore */
      }
      // Takes the offer strip/badge off the product page straight away.
      markOfferUsed();
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }

  if (!open) return null;

  const offerHeadline =
    offer?.type === 'percentage'
      ? `${offer.value}% ${t('leadPopupOffPercent')}`
      : offer?.type === 'fixed'
        ? `৳${offer.value} ${t('leadPopupOffFixed')}`
        : offer?.type === 'free_shipping'
          ? t('leadPopupFreeShipping')
          : null;

  // The merchant's own headline/subheadline win when set, with `{offer}`
  // standing in for the short value ("৳50 OFF" — as on the product-page
  // strip, not the longer "৳50 OFF your order" headline); otherwise the
  // built-in wording (the offer value itself as the headline).
  const offerValue = offer ? offerAmount(offer, t) : '';
  const fill = (text: string) => text.replace(/\{offer\}/gi, offerValue).trim();
  const title = copy.headline?.trim()
    ? fill(copy.headline)
    : (offerHeadline ?? t('leadPopupHeadline'));
  const subtitle = copy.subheadline?.trim()
    ? fill(copy.subheadline)
    : offerHeadline
      ? t('leadPopupUnlock')
      : t('leadPopupSubheadline');

  return (
    <LeadPopupView
      status={status}
      message={message}
      couponCode={couponCode}
      title={title}
      subtitle={subtitle}
      labels={{
        submit: copy.buttonLabel?.trim() || t('leadPopupSubmit'),
        success: copy.successMessage?.trim() || '',
        successNote: copy.successNote?.trim() || t('leadPopupEmailed'),
        continue: copy.continueLabel?.trim() || t('leadPopupContinue'),
      }}
      onSubmit={submit}
      onDismiss={dismiss}
    />
  );
}
