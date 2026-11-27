// Sanitize merchant-pasted JSON-LD before we store/serve it. Merchants
// paste markup from schema generators — sometimes wrapped in a
// <script type="application/ld+json"> tag, sometimes raw JSON, sometimes
// several objects. We accept all of those but ONLY keep valid JSON: the
// storefront injects the result with dangerouslySetInnerHTML, so letting
// arbitrary HTML/JS through would be an XSS hole. Parsing as JSON and
// re-serializing guarantees the output is data, never executable markup.
//
// Returns a normalized JSON string (no <script> wrapper) or '' if the
// input is empty / not valid JSON.
export function sanitizeJsonLd(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';

  // Strip a surrounding <script ...>...</script> wrapper if present.
  const scriptMatch = s.match(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (scriptMatch) s = scriptMatch[1].trim();
  // Strip any other stray tags (defensive — never inject HTML).
  s = s.replace(/<\/?script[^>]*>/gi, '').trim();

  if (!s) return '';
  try {
    const parsed = JSON.parse(s);
    // Re-serialize so the stored/served value is guaranteed pure JSON.
    return JSON.stringify(parsed);
  } catch {
    // Not valid JSON — reject by returning empty so we never serve junk.
    return '';
  }
}

// Like sanitizeJsonLd but throws with a clear message on invalid input,
// so save endpoints can surface "your markup isn't valid JSON" to the UI
// instead of silently dropping it. Empty input is allowed (returns '').
export function validateJsonLdOrThrow(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const out = sanitizeJsonLd(s);
  if (!out) {
    const err = new Error(
      'Custom markup must be valid JSON-LD (a JSON object, optionally wrapped in a <script type="application/ld+json"> tag).',
    );
    err.statusCode = 400;
    throw err;
  }
  return out;
}
