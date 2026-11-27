import Link from 'next/link';
import type { BlogCategoryItem } from '@/lib/types';

/**
 * Pill-style tab row that filters the blog index by category. The
 * "All posts" pill is always first; active pill is dark, others are
 * plain text. URL-driven — each pill is a real <a> so the page can
 * still be crawled / shared.
 *
 * Categories come from the backend, sorted by post count desc.
 * We cap to a reasonable maximum so the row doesn't wrap into a
 * cluttered second line on tablet-width screens.
 */
const MAX_CATEGORIES_VISIBLE = 9;

export default function BlogCategoryTabs({
  categories,
  current,
}: {
  categories: BlogCategoryItem[];
  current: string | null;
}) {
  const visible = categories.slice(0, MAX_CATEGORIES_VISIBLE);
  return (
    <nav
      aria-label="Blog categories"
      className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm"
    >
      <CategoryPill
        href="/blog"
        label="All posts"
        active={!current}
      />
      {visible.map((c) => (
        <CategoryPill
          key={c.name}
          href={`/blog?category=${encodeURIComponent(c.name)}`}
          label={c.name}
          active={current === c.name}
        />
      ))}
    </nav>
  );
}

function CategoryPill({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return active ? (
    <Link
      href={href}
      className="rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white"
    >
      {label}
    </Link>
  ) : (
    <Link
      href={href}
      className="text-ink-700 hover:text-ink-900"
    >
      {label}
    </Link>
  );
}
