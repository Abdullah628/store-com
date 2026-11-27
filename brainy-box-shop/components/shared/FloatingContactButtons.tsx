'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUiT } from '@/lib/useLang';
import { CONSENT_CHANGED_EVENT, getStoredConsent } from '@/lib/consent';
import {
  getProductWhatsAppMessage,
  getServerProductWhatsAppMessage,
  subscribeProductWhatsAppMessage,
} from '@/lib/productWhatsApp';
import {
  getBottomBarHeight,
  getServerBottomBarHeight,
  subscribeBottomBarHeight,
} from '@/lib/bottomBar';

/**
 * WhatsApp + Call buttons pinned to the bottom-right of every page.
 *
 * On a product page the WhatsApp button sends the SAME pre-filled order
 * message the product page builds (name, price, colour, quantity, link) —
 * the page publishes it to lib/productWhatsApp while it's open.
 */
export default function FloatingContactButtons({
  whatsappNumber = '',
  callNumber = '',
}: {
  whatsappNumber?: string;
  callNumber?: string;
}) {
  const t = useUiT();
  const productMessage = useSyncExternalStore(
    subscribeProductWhatsAppMessage,
    getProductWhatsAppMessage,
    getServerProductWhatsAppMessage,
  );

  // On a product page the Add to Cart / Buy Now bar is pinned to the
  // bottom of a phone screen; these buttons sit above it rather than on
  // top of it. 0 on every other page and on desktop, where there is no bar.
  const bottomBar = useSyncExternalStore(
    subscribeBottomBarHeight,
    getBottomBarHeight,
    getServerBottomBarHeight,
  );

  // Sit above the cookie bar while it's still showing.
  const [cookieBarOpen, setCookieBarOpen] = useState(false);
  useEffect(() => {
    const read = () => setCookieBarOpen(getStoredConsent() === null);
    read();
    window.addEventListener(CONSENT_CHANGED_EVENT, read);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, read);
  }, []);

  const waDigits = String(whatsappNumber || '').replace(/[^\d]/g, '');
  const callDigits = String(callNumber || '').replace(/[^\d+]/g, '');
  if (!waDigits && !callDigits) return null;

  const waHref = waDigits
    ? `https://wa.me/${waDigits}${productMessage ? `?text=${encodeURIComponent(productMessage)}` : ''}`
    : '';

  return (
    <div
      data-floating-contact
      // Animating `bottom` re-lays-out the element on every frame, and
      // Lighthouse counts each of those as a layout shift — five of the
      // seven shifts on a product page were this bar lifting over the
      // cookie notice. `translateY` is composited: same movement, no
      // layout, no CLS.
      className={`fixed bottom-4 right-4 z-40 transition-transform duration-300 sm:bottom-6 ${
        cookieBarOpen ? '-translate-y-20 sm:-translate-y-[88px]' : 'translate-y-0'
      }`}
    >
      {/* A second, nested transform so the two lifts (cookie bar, product
          bar) compose without either having to know about the other. */}
      <div
        className="flex flex-col items-end gap-2.5 transition-transform duration-300"
        style={bottomBar ? { transform: `translateY(-${bottomBar}px)` } : undefined}
      >
      {waHref && (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('whatsApp')}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg ring-1 ring-black/5 transition hover:scale-105 sm:h-[52px] sm:w-[52px]"
        >
          <WhatsAppIcon className="h-6 w-6 sm:h-7 sm:w-7" />
        </a>
      )}
      {callDigits && (
        <a
          href={`tel:${callDigits}`}
          aria-label={t('callNow')}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1e3a8a] text-white shadow-lg ring-1 ring-black/5 transition hover:scale-105 sm:h-[52px] sm:w-[52px]"
        >
          <PhoneIcon className="h-5 w-5 sm:h-6 sm:w-6" />
        </a>
      )}
      </div>
    </div>
  );
}

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M17.5 14.4c-.3-.15-1.8-.9-2-1s-.5-.15-.7.15-.8 1-.95 1.2-.35.2-.65.05a8.2 8.2 0 0 1-2.4-1.5 9 9 0 0 1-1.65-2.05c-.15-.3 0-.45.15-.6l.45-.55c.15-.2.2-.3.3-.5s.05-.35 0-.5-.7-1.65-.95-2.25c-.25-.6-.5-.5-.7-.5h-.6a1.15 1.15 0 0 0-.8.4A3.4 3.4 0 0 0 5 9.05a5.9 5.9 0 0 0 1.25 3.15 13.5 13.5 0 0 0 5.2 4.6c.7.3 1.25.5 1.7.6a4 4 0 0 0 1.85.15c.55-.1 1.8-.75 2-1.45s.25-1.35.15-1.45-.25-.15-.55-.3ZM12 2a10 10 0 0 0-8.55 15.15L2 22l4.95-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.15l-.3-.2-3 .8.8-2.95-.2-.3A8.2 8.2 0 1 1 12 20.2Z" />
    </svg>
  );
}

function PhoneIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.1-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.7a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.4-1.1a2 2 0 0 1 2.1-.45c.9.3 1.8.5 2.7.6a2 2 0 0 1 1.7 2Z" />
    </svg>
  );
}
