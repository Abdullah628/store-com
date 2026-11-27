import Link from 'next/link';

/**
 * Thin breadcrumb row shown directly under the main nav on every
 * page except home. Server-rendered so both users and crawlers see
 * the trail without waiting on JS. Sits inside the same max-w-page
 * container the rest of the design uses so its left edge aligns
 * with the toolbar / sidebar below it.
 */
export default function Breadcrumb({
  items,
  right,
}: {
  items: { label: string; href?: string }[];
  /** Optional extras on the right of the same row (the product page puts
   *  its share icons there). */
  right?: React.ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <div className="border-b border-ink-100 bg-white">
      <div className="mx-auto flex max-w-page items-center justify-between gap-3 px-6 py-3">
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex flex-wrap items-center gap-1 text-xs text-ink-500">
            {items.map((item, i) => {
              const isLast = i === items.length - 1;
              return (
                <li key={i} className="flex items-center gap-1">
                  {i > 0 && <span className="text-ink-300">›</span>}
                  {isLast || !item.href ? (
                    <span className={isLast ? 'text-ink-900' : ''}>{item.label}</span>
                  ) : (
                    <Link href={item.href} className="hover:text-ink-900">
                      {item.label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        {right && <div className="shrink-0">{right}</div>}
      </div>
    </div>
  );
}
