'use client';

import { useEffect, useState } from 'react';
import { getStoredConsent, setConsent } from '@/lib/consent';

/**
 * Simple accept/decline cookie banner. Shows once (until the visitor
 * answers), persists the choice in localStorage, and updates Consent
 * Mode accordingly. Declining doesn't stop GA4 basic analytics (see
 * setConsentDefaults's rationale) — it denies AD storage/personalization
 * only, so retargeting pixels respect the choice while page/traffic
 * counting keeps working either way.
 */
export default function ConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(getStoredConsent() === null);
  }, []);

  if (!visible) return null;

  function answer(choice: 'granted' | 'denied') {
    setConsent(choice);
    setVisible(false);
  }

  return (
    <div
      role="dialog"
      aria-label="Cookie consent"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-ink-200 bg-white/95 px-3 py-2 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur sm:p-5"
    >
      {/* One slim row on phones so it doesn't cover the product page's
          Buy Now button, which sits near the bottom of the first screen. */}
      <div className="mx-auto flex max-w-page items-center gap-2 sm:justify-between sm:gap-3">
        <p className="min-w-0 flex-1 text-[11px] leading-snug text-ink-700 sm:flex-initial sm:text-sm">
          <span className="sm:hidden">
            We use cookies for a better experience and relevant ads.
          </span>
          <span className="hidden sm:inline">
            We use cookies to improve your shopping experience and show you
            relevant ads. You can accept or decline ad-related cookies —
            the store works either way.
          </span>
        </p>
        <div className="flex shrink-0 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => answer('denied')}
            className="h-8 rounded-full border border-ink-200 px-3 text-xs font-semibold text-ink-700 hover:bg-ink-100 sm:h-9 sm:px-4"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={() => answer('granted')}
            className="h-8 rounded-full bg-brand-primary px-3 text-xs font-semibold text-white hover:opacity-90 sm:h-9 sm:px-4"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}
