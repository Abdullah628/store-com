import Link from 'next/link';

/**
 * Simple SEO-friendly pagination. Renders prev/next + a window of
 * page numbers. Pure server component — every page link is a real
 * <a> with the right query string so crawlers walk the whole catalog.
 */
export default function Pagination({
  current,
  total,
  basePath,
  preserveSort,
}: {
  current: number;
  total: number;
  basePath: string;
  preserveSort?: string;
}) {
  if (total <= 1) return null;

  const link = (page: number) => {
    const qs = new URLSearchParams();
    if (page > 1) qs.set('page', String(page));
    if (preserveSort) qs.set('sort', preserveSort);
    const s = qs.toString();
    return `${basePath}${s ? `?${s}` : ''}`;
  };

  const window = 2;
  const pages: number[] = [];
  for (let i = Math.max(1, current - window); i <= Math.min(total, current + window); i++) {
    pages.push(i);
  }

  return (
    <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-1">
      {current > 1 ? (
        <Link
          href={link(current - 1)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:border-brand-primary hover:text-brand-primary"
          rel="prev"
        >
          Previous
        </Link>
      ) : (
        <span className="rounded-md border border-slate-100 px-3 py-1.5 text-sm text-slate-300">
          Previous
        </span>
      )}
      {pages[0]! > 1 ? (
        <>
          <Link href={link(1)} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
            1
          </Link>
          {pages[0]! > 2 ? <span className="px-1 text-slate-400">…</span> : null}
        </>
      ) : null}
      {pages.map((p) => (
        <Link
          key={p}
          href={link(p)}
          aria-current={p === current ? 'page' : undefined}
          className={
            p === current
              ? 'rounded-md bg-brand-primary px-3 py-1.5 text-sm font-semibold text-white'
              : 'rounded-md px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100'
          }
        >
          {p}
        </Link>
      ))}
      {pages[pages.length - 1]! < total ? (
        <>
          {pages[pages.length - 1]! < total - 1 ? (
            <span className="px-1 text-slate-400">…</span>
          ) : null}
          <Link href={link(total)} className="rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
            {total}
          </Link>
        </>
      ) : null}
      {current < total ? (
        <Link
          href={link(current + 1)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:border-brand-primary hover:text-brand-primary"
          rel="next"
        >
          Next
        </Link>
      ) : (
        <span className="rounded-md border border-slate-100 px-3 py-1.5 text-sm text-slate-300">
          Next
        </span>
      )}
    </nav>
  );
}
