// Phone-number comparison helpers. Kept tiny — anything more elaborate
// (E.164, country codes) lives on the backend in src/utils/phone.js.
//
// The dedup story across the app: two phone strings refer to the SAME
// physical phone if their LAST 10 DIGITS match, regardless of country
// code, leading zero, or formatting. This is the same rule the backend
// uses for its customer.phoneKey index, so frontend comparisons stay
// consistent with what the server considers identical.
//
//   phoneKey('+8801712345678') → '1712345678'
//   phoneKey('8801712345678')  → '1712345678'
//   phoneKey('01712345678')    → '1712345678'
//   phoneKey('1712345678')     → '1712345678'
//
// All of those collapse to the same key, so a "did the phone change?"
// check or a customer-match comparison will treat them as identical.

export function phoneKey(raw) {
  if (raw == null) return '';
  const digits = String(raw).replace(/\D+/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

// True when the two phone strings refer to the same physical phone
// (last-10-digit match). Treats empty/missing as "not the same" so
// callers don't have to special-case nulls.
export function samePhone(a, b) {
  const ka = phoneKey(a);
  const kb = phoneKey(b);
  if (!ka || !kb) return false;
  return ka === kb;
}
