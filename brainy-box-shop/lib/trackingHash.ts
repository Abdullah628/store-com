'use client';

/**
 * SHA-256 hashing for Enhanced Conversions (Google Ads) / Conversions API
 * (Meta) — both require email/phone hashed client-side before being
 * attached to the purchase event, never sent in the clear. Uses the
 * browser's native Web Crypto API — no dependency needed.
 *
 * Normalization follows Google's documented rules: lowercase + trim for
 * email; digits-only (E.164, no leading +) for phone.
 */

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashEmail(email: string | undefined): Promise<string | undefined> {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return undefined;
  return sha256Hex(normalized);
}

/** SHA-256 for name fields (first/last). Google's Enhanced Conversions
 *  normalization for names: lowercase + trim only (no other transform —
 *  unlike email, punctuation/diacritics are kept as-is). */
export async function hashText(value: string | undefined): Promise<string | undefined> {
  const normalized = (value || '').trim().toLowerCase();
  if (!normalized) return undefined;
  return sha256Hex(normalized);
}

export async function hashPhone(phone: string | undefined): Promise<string | undefined> {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return undefined;
  // BD numbers are commonly stored as 01XXXXXXXXX (11 digits, no country
  // code) — normalize to E.164-style 8801XXXXXXXXX so it matches what
  // Google/Meta expect from an international-format phone hash.
  const e164 = digits.startsWith('880')
    ? digits
    : digits.startsWith('0')
      ? `880${digits.slice(1)}`
      : digits;
  return sha256Hex(e164);
}
