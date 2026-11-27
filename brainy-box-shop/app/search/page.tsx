import Link from 'next/link';
import { searchProducts } from '@/lib/api';
import ProductCard from '@/components/ProductCard';
import Pagination from '@/components/Pagination';
import Ga4ViewItemList from '@/components/product/Ga4ViewItemList';
import { slimProducts } from '@/lib/slimProduct';

interface PageProps {
  searchParams: Promise<{ q?: string; page?: string }>;
}

// Search results aren't worth caching at the route level — every
// query is potentially unique. Tell Next.js not to bother.
export const dynamic = 'force-dynamic';

export async function generateMetadata({ searchParams }: PageProps) {
  const { q = '' } = await searchParams;
  return {
    title: q ? `Search results for "${q}"` : 'Search',
    robots: { index: false, follow: true }, // don't index every search permutation
  };
}

export default async function SearchPage({ searchParams }: PageProps) {
  const { q = '', page: pageStr } = await searchParams;
  const page = Math.max(1, Number(pageStr) || 1);
  const res = q
    ? await searchProducts(q, { page, perPage: 24 })
    : { items: [], pagination: { page: 1, perPage: 24, total: 0, totalPages: 1 }, query: '' };

  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">
        Search {q ? <span className="text-slate-500">— “{q}”</span> : null}
      </h1>

      <form action="/search" method="get" className="mt-4 flex max-w-xl gap-2">
        <label htmlFor="search-page-q" className="sr-only">
          Search products
        </label>
        <input
          id="search-page-q"
          name="q"
          defaultValue={q}
          type="search"
          placeholder="Search products…"
          autoComplete="off"
          className="h-10 flex-1 rounded-full border border-slate-200 bg-white px-4 text-sm focus:border-brand-primary focus:outline-none"
        />
        <button
          type="submit"
          className="rounded-full bg-brand-primary px-5 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Search
        </button>
      </form>

      {q && res.items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
          No products found for “{q}”. Try a different keyword.
        </div>
      ) : null}

      {res.items.length > 0 ? (
        <>
          <Ga4ViewItemList
            products={slimProducts(res.items)}
            listId="search_results"
            listName={`Search results: ${q}`}
          />
          <p className="mt-3 text-sm text-slate-500">
            {res.pagination.total} result{res.pagination.total === 1 ? '' : 's'}
          </p>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {res.items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
          <Pagination
            current={res.pagination.page}
            total={res.pagination.totalPages}
            basePath="/search"
          />
        </>
      ) : null}
    </section>
  );
}
