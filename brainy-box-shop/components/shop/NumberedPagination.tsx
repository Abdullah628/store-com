import Link from 'next/link';

/**
 * Numbered pagination for the Shop page. SSR-friendly — every page is a
 * real <a> (good for crawling) — but UX-smooth:
 *   · Prev + Next arrows
 *   · windowed page numbers with ellipses (never a giant row of links)
 *   · always shows first + last page
 *   · links target #products so navigating lands on the grid, not the
 *     top of the page
 */
export default function NumberedPagination({
  current,
  total,
  basePath,
  preserve,
}: {
  current: number;
  total: number;
  basePath: string;
  preserve?: Record<string, string | undefined>;
}) {
  if (total <= 1) return null;

  const link = (page: number) => {
    const qs = new URLSearchParams();
    if (page > 1) qs.set('page', String(page));
    if (preserve) {
      for (const [k, v] of Object.entries(preserve)) {
        if (v) qs.set(k, v);
      }
    }
    const s = qs.toString();
    // #products → the browser scrolls to the grid after navigation.
    return `${basePath}${s ? `?${s}` : ''}#products`;
  };

  // Build a windowed list of pages with ellipsis markers. Always show
  // page 1 and the last page; show current ±1 in the middle.
  const items = pageWindow(current, total);

  const base =
    'flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-sm transition';
  const idle = 'text-ink-700 hover:bg-ink-100 hover:text-ink-900';
  const arrow =
    'flex h-9 w-9 items-center justify-center rounded-full border border-ink-200 text-ink-700 transition hover:border-ink-400 hover:text-ink-900';
  const disabled =
    'flex h-9 w-9 items-center justify-center rounded-full border border-ink-100 text-ink-300 cursor-not-allowed';

  return (
    <nav
      aria-label="Pagination"
      className="mt-12 flex items-center justify-center gap-1.5 text-ink-700"
    >
      {/* Prev */}
      {current > 1 ? (
        <Link href={link(current - 1)} rel="prev" aria-label="Previous page" className={arrow}>
          <Chevron dir="left" />
        </Link>
      ) : (
        <span aria-hidden className={disabled}>
          <Chevron dir="left" />
        </span>
      )}

      {items.map((it, i) =>
        it === '…' ? (
          <span
            key={`gap-${i}`}
            aria-hidden
            className="flex h-9 w-6 items-center justify-center text-ink-400"
          >
            …
          </span>
        ) : (
          <Link
            key={it}
            href={link(it)}
            aria-current={it === current ? 'page' : undefined}
            className={
              it === current
                ? `${base} bg-ink-900 font-semibold text-white`
                : `${base} ${idle}`
            }
          >
            {it}
          </Link>
        ),
      )}

      {/* Next */}
      {current < total ? (
        <Link href={link(current + 1)} rel="next" aria-label="Next page" className={arrow}>
          <Chevron dir="right" />
        </Link>
      ) : (
        <span aria-hidden className={disabled}>
          <Chevron dir="right" />
        </span>
      )}
    </nav>
  );
}

// Returns the page list to render, e.g. for current=6,total=12:
//   [1, '…', 5, 6, 7, '…', 12]
function pageWindow(current: number, total: number): (number | '…')[] {
  const out: (number | '…')[] = [];
  const push = (p: number) => out.push(p);

  // Small total — show them all, no ellipsis.
  if (total <= 7) {
    for (let p = 1; p <= total; p++) push(p);
    return out;
  }

  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  push(1);
  if (left > 2) out.push('…');
  for (let p = left; p <= right; p++) push(p);
  if (right < total - 1) out.push('…');
  push(total);
  return out;
}

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
      <path
        d={dir === 'left' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
