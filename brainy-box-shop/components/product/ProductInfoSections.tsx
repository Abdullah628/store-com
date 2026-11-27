import type { ProductDetail } from '@/lib/types';
import { cleanRichHtml } from '@/lib/format';
import ReadMore from '@/components/shared/ReadMore';

/**
 * Stacked grey info cards under the tabs.
 *
 *   · The first card is always product.description — the merchant's
 *     authoritative write-up.
 *   · Any further cards come from product.extraSections — merchant-authored
 *     (title + rich HTML) blocks added in the portal's product editor.
 *     There is NO placeholder/sample content: a product with no extra
 *     sections just shows its description and nothing else. Every word
 *     rendered here is real, product-specific, merchant-written content —
 *     duplicate boilerplate across every product page is bad for SEO.
 */
export default function ProductInfoSections({
  product,
}: {
  product: ProductDetail;
}) {
  const cleanDescription = cleanRichHtml(product.description);
  const sections = (product.extraSections || []).filter(
    (s) => s?.title?.trim() || s?.html?.trim(),
  );
  if (!cleanDescription && sections.length === 0) return null;
  return (
    <ReadMore>
      <div className="space-y-4">
        {cleanDescription && (
          <article
            className="rounded-card bg-ink-50 p-6 prose prose-sm max-w-none text-ink-700"
            dangerouslySetInnerHTML={{ __html: cleanDescription }}
          />
        )}

        {sections.map((s, i) => (
          <article
            key={i}
            className="rounded-card bg-ink-50 p-6 prose prose-sm max-w-none text-ink-700"
          >
            {s.title && (
              <h2 className="mb-3 text-base font-semibold text-ink-900">
                {s.title}
              </h2>
            )}
            <div
              dangerouslySetInnerHTML={{ __html: cleanRichHtml(s.html) }}
            />
          </article>
        ))}
      </div>
    </ReadMore>
  );
}
