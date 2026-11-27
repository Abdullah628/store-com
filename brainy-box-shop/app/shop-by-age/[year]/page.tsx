import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  getAgePackages,
  listAgeParents,
  getTenantInfo,
} from '@/lib/api';
import { absoluteUrl, isPublished } from '@/lib/tenant';
import { brandedTitle } from '@/lib/seo';
import { loadPageContent } from '@/lib/pageContent';
import Breadcrumb from '@/components/Breadcrumb';
import AgeTabsRow from '@/components/shop-by-age/AgeTabsRow';
import AgePackageTile from '@/components/shop-by-age/AgePackageTile';

interface PageProps {
  params: Promise<{ year: string }>;
}

// Catalogue moves with the merchant — 5 min ISR balances freshness
// with not melting Woo on every visit.
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { year } = await params;
  const [data, tenant] = await Promise.all([
    getAgePackages(year).catch(() => null),
    getTenantInfo().catch(() => null),
  ]);
  if (!data?.parent) return { title: 'Shop by age' };
  const tenantName = tenant && isPublished(tenant) ? tenant.name : '';
  const url = await absoluteUrl(`/shop-by-age/${year}`);
  const description = `Curated, age-appropriate play kits for ${data.parent.name.toLowerCase()} — handcrafted, eco-friendly, and screen-free.`;
  return {
    title: brandedTitle(`${data.parent.name} packages${tenantName ? ` | ${tenantName}` : ''}`, tenantName),
    description,
    // This page is the landing page for "<age> toys" searches, so it has to
    // point at itself. Without it the root layout's canonical applied and
    // every age page declared itself a copy of the home page.
    alternates: { canonical: url },
    openGraph: { type: 'website', url, title: `${data.parent.name} packages`, description },
  };
}

export default async function ShopByAgePage({ params }: PageProps) {
  const { year } = await params;
  const [data, ageParents, { sections }] = await Promise.all([
    getAgePackages(year),
    listAgeParents().catch(() => ({ items: [] })),
    loadPageContent('shop-by-age', {
      empty: {
        message: 'No packages published for this age yet. Check back soon.',
      },
    }),
  ]);

  if (!data?.parent) notFound();

  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Home', href: '/' },
          { label: 'Shop By Age', href: '/shop-by-age' },
          { label: data.parent.name },
        ]}
      />

      <section className="mx-auto max-w-page px-6 pb-16 pt-8">
        <AgeTabsRow items={ageParents.items} currentSlug={data.parent.slug} />

        {data.packages.length === 0 ? (
          <div
            data-bb-section="empty"
            className="mt-12 rounded-card border border-dashed border-ink-300 bg-white py-16 text-center text-sm text-ink-500"
          >
            {sections.empty.message ||
              `No packages published for ${data.parent.name} yet. Check back soon.`}
          </div>
        ) : (
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {data.packages.map((entry, i) => (
              <AgePackageTile
                key={entry.category.slug}
                entry={entry}
                index={i}
              />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
