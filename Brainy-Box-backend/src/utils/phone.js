// Country dial codes for the few markets BrainyBox is likely to touch.
// Keep this list short — when the country isn't here we fall back to BD
// which is the dominant case. Add entries as needed.
//
// All codes are kept WITHOUT the leading `+` for easier prefix math.
const DIAL_CODES = {
  BD: '880', // Bangladesh
  IN: '91',  // India
  PK: '92',  // Pakistan
  LK: '94',  // Sri Lanka
  NP: '977', // Nepal
  BT: '975', // Bhutan
  MM: '95',  // Myanmar
  MY: '60',  // Malaysia
  SG: '65',  // Singapore
  AE: '971', // UAE
  SA: '966', // Saudi Arabia
  QA: '974', // Qatar
  KW: '965', // Kuwait
  OM: '968', // Oman
  BH: '973', // Bahrain
  US: '1',   // United States
  CA: '1',   // Canada
  GB: '44',  // United Kingdom
  AU: '61',  // Australia
};
const DEFAULT_COUNTRY = 'BD';

/**
 * Normalise a phone number to E.164 (`+<country><national>`) using the
 * country code to disambiguate. Rules in order:
 *
 *   1. Input already starts with `+` and has digits → keep as `+<digits>`.
 *   2. Strip everything that isn't a digit.
 *   3. If the remaining digits already start with the country's dial code,
 *      just prepend `+`.
 *   4. If they start with `0` (the trunk prefix in most countries), drop
 *      the `0` and prepend `+<dialcode>`.
 *   5. Otherwise treat the whole thing as a national number and prepend
 *      `+<dialcode>`.
 *
 * BD examples:
 *   normaliseE164('01712345678', 'BD')   → '+8801712345678'
 *   normaliseE164('1712345678', 'BD')    → '+8801712345678'
 *   normaliseE164('+8801712345678','BD') → '+8801712345678'
 *   normaliseE164('8801712345678', 'BD') → '+8801712345678'
 *   normaliseE164('+8801712 345 678')    → '+8801712345678'   (whitespace stripped)
 */
export function normaliseE164(raw, country = DEFAULT_COUNTRY) {
  if (raw == null) return '';
  const cc =
    DIAL_CODES[(country || '').toUpperCase()] || DIAL_CODES[DEFAULT_COUNTRY];

  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  // Input already in international form — keep it (strip non-digits but
  // leave the `+` intact).
  if (trimmed.startsWith('+')) {
    const digits = trimmed.slice(1).replace(/\D+/g, '');
    return digits ? `+${digits}` : '';
  }

  let digits = trimmed.replace(/\D+/g, '');
  if (!digits) return '';

  // Already in `<cc><national>` form (no `+`).
  if (digits.startsWith(cc) && digits.length > cc.length) {
    return `+${digits}`;
  }
  // Leading trunk-prefix 0 → strip it (BD/IN/UK convention).
  if (digits.startsWith('0')) {
    digits = digits.replace(/^0+/, '');
  }
  return `+${cc}${digits}`;
}

/**
 * Returns the dial code for a country (without `+`). Falls back to BD.
 * Useful for the frontend's country picker.
 */
export function dialCodeFor(country) {
  return (
    DIAL_CODES[(country || '').toUpperCase()] || DIAL_CODES[DEFAULT_COUNTRY]
  );
}

export const SUPPORTED_COUNTRIES = Object.keys(DIAL_CODES);
export const COUNTRY_DIAL_CODES = DIAL_CODES;
export const DEFAULT_PHONE_COUNTRY = DEFAULT_COUNTRY;

/**
 * Last-N-digit "stable key" for matching the SAME physical phone across
 * format variants. The user can type `01712345678`, `1712345678`,
 * `8801712345678`, `+880 1712-345-678`, `(+880) 1712 345678` — all of
 * those should resolve to the same customer record. We do that by
 * taking the last 10 digits, which is the national-number length in
 * BD, IN, US, CA, UK and most countries in our SUPPORTED_COUNTRIES set.
 *
 * Why last 10 and not full E.164? E.164 normalisation depends on
 * knowing the country up front. If the country is missing or wrong on
 * an inbound order, two records can end up with different `+...`
 * prefixes for the same person. The last-10 key bypasses that — it's
 * the part of the number that uniquely identifies the *phone*, not the
 * dialing context.
 *
 * Numbers shorter than 10 digits are returned in full (no padding,
 * since padding would collide unrelated short numbers).
 */
export function phoneKey(raw) {
  if (raw == null) return '';
  const digits = String(raw).replace(/\D+/g, '');
  if (!digits) return '';
  // For most markets the national subscriber number is 10 digits. If
  // we have fewer, keep them all so we don't fabricate uniqueness.
  return digits.length > 10 ? digits.slice(-10) : digits;
}
