'use client';

/**
 * Google Consent Mode v2. Ad platforms (Google Ads, Meta) increasingly
 * expect a consent signal before firing ad-personalization pixels — even
 * outside GDPR jurisdictions, Google's own guidance is moving toward
 * requiring Consent Mode for full ad-measurement features. Analytics
 * storage (GA4 basic counting) defaults to granted for Bangladesh (no
 * GDPR-style mandate); ad storage defaults to denied until the visitor
 * explicitly accepts, matching Google's documented default posture.
 *
 * Consent signals are pushed to the SAME dataLayer GTM already reads
 * (`gtag('consent', ...)` is sugar over a dataLayer push) — no separate
 * gtag.js load needed. GTM's own "Consent" trigger settings pick this up
 * automatically once Consent Mode is enabled inside the container.
 */

const CONSENT_STORAGE_KEY = 'bb_consent_v1';

export type ConsentChoice = 'granted' | 'denied';

export interface ConsentState {
  analytics_storage: ConsentChoice;
  ad_storage: ConsentChoice;
  ad_user_data: ConsentChoice;
  ad_personalization: ConsentChoice;
}

function gtagConsent(command: 'default' | 'update', state: ConsentState) {
  if (typeof window === 'undefined') return;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(['consent', command, state]);
}

/**
 * Set the PRE-consent defaults. Must run before the GTM bootstrap script
 * loads (Google's requirement — a tag that fires before consent defaults
 * are set is treated as ungated). Called synchronously during the root
 * layout's render, same timing guarantee as configureGa4().
 */
export function setConsentDefaults(opts: {
  defaultAnalyticsStorage: ConsentChoice;
  defaultAdStorage: ConsentChoice;
}) {
  gtagConsent('default', {
    analytics_storage: opts.defaultAnalyticsStorage,
    ad_storage: opts.defaultAdStorage,
    ad_user_data: opts.defaultAdStorage,
    ad_personalization: opts.defaultAdStorage,
  });
}

/** The visitor's saved choice, or null if they haven't answered yet. */
export function getStoredConsent(): ConsentChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    return raw === 'granted' || raw === 'denied' ? raw : null;
  } catch {
    return null;
  }
}

/** Apply + persist the visitor's choice from the cookie banner. */
export function setConsent(choice: ConsentChoice) {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, choice);
  } catch {
    /* private mode / quota — consent still applies for this session */
  }
  gtagConsent('update', {
    // Accepting grants everything; declining only denies ad-related
    // storage — analytics stays whatever the tenant's default was
    // (BD has no requirement to gate basic pageview counting).
    analytics_storage: choice === 'granted' ? 'granted' : getStoredAnalyticsDefault(),
    ad_storage: choice,
    ad_user_data: choice,
    ad_personalization: choice,
  });
  // Lets the floating contact buttons drop back down once the cookie bar
  // is gone.
  try {
    window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
  } catch {
    /* SSR / no window — nothing listening anyway */
  }
}

export const CONSENT_CHANGED_EVENT = 'bb-consent-changed';

let analyticsDefault: ConsentChoice = 'granted';
export function rememberAnalyticsDefault(choice: ConsentChoice) {
  analyticsDefault = choice;
}
function getStoredAnalyticsDefault(): ConsentChoice {
  return analyticsDefault;
}
