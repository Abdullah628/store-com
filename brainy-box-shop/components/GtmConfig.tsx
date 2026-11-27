'use client';

import { configureGa4 } from '@/lib/ga4';
import type { Ga4EventName } from '@/lib/ga4';
import { configurePixels } from '@/lib/pixels';
import { configureTracking } from '@/lib/tracking';
import { setConsentDefaults, rememberAnalyticsDefault } from '@/lib/consent';
import type { ConsentChoice } from '@/lib/consent';

/**
 * Applies the tenant's tracking config (from the portal's "Tracking &
 * Analytics" tab) before any tracking call — or any tag script — can
 * fire. Everything here is a synchronous module-level assignment; called
 * during render (not a useEffect) so it runs before other client
 * components' effects on the same page load, and — critically for
 * Consent Mode — before the GTM/Meta/TikTok script tags themselves
 * execute (Google requires consent defaults to be set first). Renders
 * null; this component exists purely for its side effects.
 */
export default function GtmConfig({
  events,
  hasMeta,
  hasTiktok,
  enhancedConversions,
  consentDefaults,
}: {
  events: Partial<Record<Ga4EventName, boolean>> | undefined;
  hasMeta: boolean;
  hasTiktok: boolean;
  enhancedConversions: boolean;
  consentDefaults: { analytics: ConsentChoice; ad: ConsentChoice };
}) {
  setConsentDefaults({
    defaultAnalyticsStorage: consentDefaults.analytics,
    defaultAdStorage: consentDefaults.ad,
  });
  rememberAnalyticsDefault(consentDefaults.analytics);
  configureGa4(events);
  configurePixels({ events, hasMeta, hasTiktok });
  configureTracking({ enhancedConversions });
  return null;
}
