import Link from 'next/link';

/**
 * Year-bucket tab strip shown at the top of the /shop-by-age/<year>
 * landing page. Active tab is filled black, inactive tabs are plain
 * text. URL-driven — each tab is a real <a> for crawlability +
 * shareability.
 */
export default function AgeTabsRow({
  items,
  currentSlug,
}: {
  items: { slug: string; name: string }[];
  currentSlug: string;
}) {
  if (items.length === 0) return null;
  return (
    <nav
      aria-label="Shop by age"
      className="mt-8 flex flex-wrap items-center justify-center gap-2 px-4"
    >
      {items.map((it) => {
        const active = it.slug === currentSlug;
        return active ? (
          <Link
            key={it.slug}
            href={`/shop-by-age/${it.slug}`}
            className="rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white"
            aria-current="page"
          >
            {it.name}
          </Link>
        ) : (
          <Link
            key={it.slug}
            href={`/shop-by-age/${it.slug}`}
            className="rounded-full px-5 py-2 text-sm font-medium text-ink-700 hover:bg-ink-100 hover:text-ink-900"
          >
            {it.name}
          </Link>
        );
      })}
    </nav>
  );
}
