import type { ProductSeoMerged } from '@/lib/types';

/**
 * Product FAQ tab — renders the per-product FAQ the merchant set in the
 * portal's SEO editor. Plain HTML <details> gives a no-JS, SEO-friendly
 * accordion (and the same markup Google reads for the FAQ rich result).
 * Only rendered when the product actually has FAQ entries.
 */
export default function ProductFaqTab({
  faqs,
}: {
  faqs: ProductSeoMerged['faqs'];
}) {
  const items = (faqs || []).filter((f) => f?.question?.trim());
  if (items.length === 0) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      {items.map((f, i) => (
        <details
          key={i}
          open={i === 0}
          className="group rounded-card bg-ink-50 px-5 py-4 open:bg-ink-100 sm:px-6"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-ink-900 sm:text-base">
            {f.question}
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-700">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                className="h-4 w-4 transition group-open:rotate-180"
              >
                <path
                  d="m6 9 6 6 6-6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
          </summary>
          {f.answer?.trim() && (
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-600">
              {f.answer}
            </p>
          )}
        </details>
      ))}
    </div>
  );
}
