import Link from 'next/link';
import SmartImage from '@/components/shared/SmartImage';
import { listCategories } from '@/lib/api';
import { absoluteUrl } from '@/lib/tenant';

export const revalidate = 120;

export async function generateMetadata() {
  const url = await absoluteUrl('/categories');
  return {
    title: 'Categories',
    description: 'Browse products by category',
    alternates: { canonical: url },
  };
}

export default async function CategoriesPage() {
  const { items } = await listCategories();

  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <h1 className="text-2xl font-bold text-slate-900">Categories</h1>
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-slate-500">No categories yet.</p>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((c) => (
            <Link
              key={c.id}
              href={`/categories/${c.slug}`}
              className="group flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-brand-primary hover:shadow"
            >
              {c.image?.src ? (
                <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-ink-100">
                  <SmartImage
                    src={c.image.src}
                    alt={c.image.alt || c.name}
                    sizes="(max-width:640px) 50vw, 25vw"
                  />
                </div>
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-xl bg-brand-primary/10 text-brand-primary">
                  <svg viewBox="0 0 24 24" className="h-10 w-10" fill="currentColor">
                    <path d="M21 7H3v2h18V7Zm-2 4H5v2h14v-2ZM3 15h18v2H3v-2Z" />
                  </svg>
                </div>
              )}
              <div>
                <h2 className="text-base font-semibold text-slate-900 group-hover:text-brand-primary">
                  {c.name}
                </h2>
                <p className="text-xs text-slate-500">{c.count} products</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
