'use client';

/**
 * Order-source attribution (first-touch), mirroring WooCommerce's Order
 * Attribution model so the portal's existing "Origin" column keeps working.
 *
 * On the visitor's FIRST arrival we compute where they came from (referrer +
 * UTM params) and persist it. First touch wins — later navigations never
 * overwrite it — so "came from Facebook, then browsed, then bought" is still
 * attributed to Facebook. At checkout the stored attribution is sent with the
 * order and the backend stamps it as `_wc_order_attribution_*` meta.
 */

const KEY = 'bb_attribution_v1';

export interface Attribution {
  source_type: 'typein' | 'organic' | 'referral' | 'utm'; // WC source_type
  referrer: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  landing: string; // first landing path
  at: string; // ISO capture time
}

// Search-engine hostnames → "organic".
const SEARCH_HOSTS =
  /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia|brave)\./i;

function classify(referrer: string, params: URLSearchParams): Attribution['source_type'] {
  // A UTM tag is the strongest signal (campaign links, Fb/IG ads, etc.).
  if (params.get('utm_source') || params.get('utm_medium')) return 'utm';
  if (!referrer) return 'typein'; // no referrer → typed in / direct
  try {
    const host = new URL(referrer).hostname;
    // Same-site referrer isn't a real external source → treat as direct.
    if (typeof window !== 'undefined' && host === window.location.hostname) {
      return 'typein';
    }
    if (SEARCH_HOSTS.test(host)) return 'organic';
    return 'referral';
  } catch {
    return 'typein';
  }
}

// Capture first-touch attribution. Safe to call on every page load — it only
// writes on the FIRST visit (when nothing is stored yet).
export function captureAttribution(): void {
  if (typeof window === 'undefined') return;
  try {
    if (localStorage.getItem(KEY)) return; // first touch already recorded
    const params = new URLSearchParams(window.location.search);
    const referrer = document.referrer || '';
    const attribution: Attribution = {
      source_type: classify(referrer, params),
      referrer,
      utm_source: params.get('utm_source') || '',
      utm_medium: params.get('utm_medium') || '',
      utm_campaign: params.get('utm_campaign') || '',
      landing: window.location.pathname || '/',
      at: new Date().toISOString(),
    };
    localStorage.setItem(KEY, JSON.stringify(attribution));
  } catch {
    /* ignore */
  }
}

// Read the stored attribution (null if none captured).
export function getAttribution(): Attribution | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Attribution) : null;
  } catch {
    return null;
  }
}
