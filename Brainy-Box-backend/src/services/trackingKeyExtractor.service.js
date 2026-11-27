// Extracts tracking IDs/secrets from a pasted snippet (GTM bootstrap
// script, Meta Pixel base code, TikTok Pixel base code, raw text
// containing "GA4 Measurement ID: G-XXXX", etc). Two-stage:
//   1. Regex — covers the vast majority of real-world pastes instantly,
//      for free, no AI key needed.
//   2. AI fallback — only when regex finds nothing, for messy/unusual
//      pastes (a screenshot transcript, a support-ticket reply, non-
//      English surrounding text, etc).
//
// Returns a partial map of only the fields it actually found — callers
// merge this into the existing form state, never overwriting fields the
// merchant already filled in with nothing.

import { runAi, aiErrorMessage, AiNotConfiguredError } from './aiAssist.service.js';

const FIELD_LABELS = {
  googleTagManagerId: 'Google Tag Manager container ID',
  ga4MeasurementId: 'GA4 Measurement ID',
  ga4ApiSecret: 'GA4 Measurement Protocol API secret',
  metaPixelId: 'Meta Pixel ID',
  metaCapiAccessToken: 'Meta Conversions API access token',
  tiktokPixelId: 'TikTok Pixel ID',
  tiktokEventsApiAccessToken: 'TikTok Events API access token',
};

// ─── Stage 1: regex extraction ──────────────────────────────────────
const PATTERNS = [
  // GTM container id, e.g. GTM-TJKFC2M2 — appears literally in the
  // bootstrap snippet's 5th gtag.js arg and in GTM's own UI.
  { field: 'googleTagManagerId', re: /\bGTM-[A-Z0-9]{4,10}\b/ },
  // GA4 Measurement ID, e.g. G-ABC1234567 — distinct prefix from GTM's.
  { field: 'ga4MeasurementId', re: /\bG-[A-Z0-9]{6,12}\b/ },
  // Meta Pixel ID — fbq('init', '1234567890123456') — 15-16 digit numeric.
  { field: 'metaPixelId', re: /fbq\(\s*['"]init['"]\s*,\s*['"](\d{10,20})['"]/ },
  // TikTok Pixel ID — ttq.load('CXXXXXXXXXXXXXXXXXXX') — "C" + alnum.
  { field: 'tiktokPixelId', re: /ttq\.load\(\s*['"]([A-Z0-9]{15,25})['"]/i },
];

// Fallback bare-value patterns when the ID appears WITHOUT its
// surrounding init/load call (e.g. the merchant just pasted the ID from
// their platform's dashboard, not a full script).
const BARE_PATTERNS = [
  { field: 'metaPixelId', re: /(?<![\w-])\d{15,16}(?![\w-])/, guard: (s) => !/GTM-|G-/.test(s) },
  { field: 'tiktokPixelId', re: /\bC[A-Z0-9]{16,24}\b/i },
];

function extractByRegex(text) {
  const found = {};
  for (const { field, re } of PATTERNS) {
    if (found[field]) continue;
    const m = text.match(re);
    if (m) found[field] = m[1] || m[0];
  }
  // Only try the bare fallbacks for fields regex-with-context didn't find,
  // and only when there's some hint this snippet is even about that
  // platform (avoids a random 16-digit number in unrelated text being
  // mistaken for a Meta Pixel ID).
  if (!found.metaPixelId && /facebook|meta\s*pixel|fbq/i.test(text)) {
    const m = text.match(BARE_PATTERNS[0].re);
    if (m) found.metaPixelId = m[0];
  }
  if (!found.tiktokPixelId && /tiktok/i.test(text)) {
    const m = text.match(BARE_PATTERNS[1].re);
    if (m) found.tiktokPixelId = m[0];
  }
  return found;
}

// ─── Stage 2: AI fallback ────────────────────────────────────────────
async function extractByAi(company, text) {
  const system =
    'You extract tracking/analytics IDs from a pasted snippet, screenshot ' +
    'transcript, or support message. Only return fields you are CONFIDENT ' +
    'about — never guess or invent a value. Recognized fields: ' +
    Object.entries(FIELD_LABELS)
      .map(([k, v]) => `${k} (${v})`)
      .join(', ') +
    '. Return JSON with ONLY the fields you found, e.g. {"googleTagManagerId": "GTM-XXXXXXX"}. ' +
    'If you find nothing, return {}.';

  const { data } = await runAi(company, {
    system,
    user: text.slice(0, 4000),
    json: true,
    maxTokens: 300,
  });
  const out = {};
  for (const key of Object.keys(FIELD_LABELS)) {
    if (data?.[key] && typeof data[key] === 'string') out[key] = data[key].trim();
  }
  return out;
}

/**
 * Extract tracking fields from pasted text. Tries regex first (instant,
 * free); if that finds nothing at all, falls back to AI (requires the
 * company to have an AI key configured — throws AiNotConfiguredError if
 * not, which the caller surfaces as a friendly message).
 *
 * @returns {Promise<{ found: object, method: 'regex' | 'ai', provider?: string }>}
 */
export async function extractTrackingKeys(company, text) {
  const clean = String(text || '').trim();
  if (!clean) return { found: {}, method: 'regex' };

  const regexFound = extractByRegex(clean);
  if (Object.keys(regexFound).length > 0) {
    return { found: regexFound, method: 'regex' };
  }

  const aiFound = await extractByAi(company, clean);
  return { found: aiFound, method: 'ai' };
}

export { FIELD_LABELS, AiNotConfiguredError, aiErrorMessage };
