import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getCategoryBySlug, listCategories } from '@/lib/api';
import type { Category } from '@/lib/types';
import { absoluteUrl, currentOrigin } from '@/lib/tenant';
import { breadcrumbJsonLd, categoryJsonLd, itemListJsonLd } from '@/lib/seo';
import ProductCard from '@/components/ProductCard';
import Pagination from '@/components/Pagination';
import Ga4ViewItemList from '@/components/product/Ga4ViewItemList';
import { slimProducts } from '@/lib/slimProduct';

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; sort?: string }>;
}

export const revalidate = 60;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const res = await getCategoryBySlug(slug).catch(() => null);
  if (!res) return {};
  const url = await absoluteUrl(`/categories/${res.category.slug}`);
  return {
    title: res.category.name,
    description:
      res.category.description ||
      `Shop ${res.category.name} — ${res.pagination.total} products`,
    alternates: { canonical: url },
    openGraph: {
      title: res.category.name,
      url,
      images: res.category.image?.src ? [{ url: res.category.image.src }] : undefined,
    },
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const sort = sp.sort;
  const [res, allCategories] = await Promise.all([
    getCategoryBySlug(slug, { page, perPage: 24, sort }),
    listCategories()
      .then((r) => r.items)
      .catch(() => []),
  ]);
  if (!res) notFound();

  const url = await absoluteUrl(`/categories/${res.category.slug}`);
  const origin = await currentOrigin();

  // Sub-categories (e.g. the month ranges under "1 Year Old"): linked
  // below the title so shoppers can drill down and crawlers have a path
  // to every child page.
  const children = allCategories
    .filter((c) => c.parent === res.category.id)
    .sort((a, b) => a.name.localeCompare(b.name));

  // Walk up to the root so the trail reads Home / Categories / 1 Year Old /
  // 0-03 Months instead of hiding the parent.
  const ancestors: Category[] = [];
  let cursor: Category | undefined = allCategories.find((c) => c.id === res.category.parent);
  while (cursor && ancestors.length < 5) {
    ancestors.unshift(cursor);
    const parentId: number = cursor.parent;
    cursor = allCategories.find((c) => c.id === parentId);
  }

  const breadcrumbs = [
    { name: 'Home', url: origin },
    { name: 'Categories', url: `${origin}/categories` },
    ...ancestors.map((a) => ({ name: a.name, url: `${origin}/categories/${a.slug}` })),
    { name: res.category.name, url },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(categoryJsonLd(res.category, origin, url)),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd(breadcrumbs)),
        }}
      />
      {/* What this category is actually showing, in order — see
          itemListJsonLd for why it stays this thin. */}
      {itemListJsonLd(res.items, origin, res.category.name) && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(itemListJsonLd(res.items, origin, res.category.name)),
          }}
        />
      )}

      <nav
        aria-label="Breadcrumb"
        className="mx-auto max-w-7xl px-4 pt-4 text-xs text-slate-500"
      >
        <ol className="flex flex-wrap items-center gap-1">
          {breadcrumbs.map((b, i) => (
            <li key={b.url} className="flex items-center gap-1">
              {i > 0 ? <span className="text-slate-300">/</span> : null}
              {i === breadcrumbs.length - 1 ? (
                <span className="text-slate-700">{b.name}</span>
              ) : (
                <Link
                  href={b.url.replace(origin, '')}
                  className="hover:text-brand-primary"
                >
                  {b.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </nav>

      <section className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900">
            {res.category.name}
          </h1>
          <span className="text-sm text-slate-500">
            {res.pagination.total} products
          </span>
        </div>
        {children.length > 0 && (
          <nav aria-label={`Inside ${res.category.name}`} className="mb-4 flex flex-wrap gap-2">
            {children.map((c) => (
              <Link
                key={c.id}
                href={`/categories/${c.slug}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-sm text-slate-700 transition hover:border-slate-400 hover:text-slate-900"
              >
                {c.name}
                <span className="text-xs text-slate-400">{c.count}</span>
              </Link>
            ))}
          </nav>
        )}
        {res.category.description ? (
          <div
            className="prose prose-sm mt-2 max-w-3xl text-slate-600"
            dangerouslySetInnerHTML={{ __html: res.category.description }}
          />
        ) : null}

        {res.items.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
            No products in this category yet.
          </div>
        ) : (
          <>
            <Ga4ViewItemList
              products={slimProducts(res.items)}
              listId={`category_${res.category.slug}`}
              listName={res.category.name}
            />
            {/* See the shop page: the cards' <h3> titles need an <h2>
                above them so the heading levels don't skip. */}
            <h2 className="sr-only">{res.category.name} products</h2>
            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {res.items.map((p, i) => (
                // First row (two across on phones) loads straight away —
                // it's the largest paint on the page. See /shop.
                <ProductCard key={p.id} product={p} priority={i < 2} />
              ))}
            </div>
            <Pagination
              current={res.pagination.page}
              total={res.pagination.totalPages}
              basePath={`/categories/${res.category.slug}`}
              preserveSort={sort}
            />
          </>
        )}
      </section>
    </>
  );
}
