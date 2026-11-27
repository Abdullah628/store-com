/**
 * Injects a merchant's custom JSON-LD markup into the page <head>.
 *
 * The value is ALREADY validated + normalized to pure JSON server-side
 * (see backend utils/jsonLd.js → sanitizeJsonLd), so it can never contain
 * executable HTML/JS — it's safe to set with dangerouslySetInnerHTML. We
 * still guard against an empty/whitespace value so we don't emit an empty
 * <script> tag.
 */
export default function CustomJsonLd({ data }: { data?: string }) {
  const json = (data || '').trim();
  if (!json) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
