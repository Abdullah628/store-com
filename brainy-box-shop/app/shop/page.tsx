import { listProducts, getFacets } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { absoluteUrl, currentOrigin } from '@/lib/tenant';
import { itemListJsonLd } from '@/lib/seo';
import { slimProducts } from '@/lib/slimProduct';
import { currentLang } from '@/lib/locale';
import { uiT } from '@/lib/ui-i18n';
import Breadcrumb from '@/components/Breadcrumb';
import FilterSidebar, { SelectedFilters } from '@/components/shop/FilterSidebar';
import MobileFilterDrawer from '@/components/shop/MobileFilterDrawer';
import ShopToolbar from '@/components/shop/ShopToolbar';
import ShopProductCard from '@/components/shop/ShopProductCard';
import ProductImpressionBeacon from '@/components/product/ProductImpressionBeacon';
import Ga4ViewItemList from '@/components/product/Ga4ViewItemList';
import NumberedPagination from '@/components/shop/NumberedPagination';
import RecentlyViewed from '@/components/shop/RecentlyViewed';
import ExplorePassionBanner from '@/components/shop/ExplorePassionBanner';
import WhyChoose from '@/components/home/WhyChoose';
import FaqSection from '@/components/home/FaqSection';

export const revalidate = 60;

export async function generateMetadata() {
  // Canonical points at the CLEAN /shop URL (no filter/sort/page
  // params) so Google consolidates every faceted variant into one
  // indexable page instead of treating ?categories=…&sort=… as
  // dozens of duplicate URLs.
  const url = await absoluteUrl('/shop');
  return {
    title: 'Shop',
    description:
      'Browse the full BrainyBox catalogue of baby toys, books, and learning products.',
    alternates: { canonical: url },
  };
}

function csv(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const value = Array.isArray(raw) ? raw.join(',') : raw;
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ShopPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const lang = await currentLang();
  const t = uiT(lang);

  const page = Math.max(1, Number(params.page) || 1);
  const sort =
    (params.sort as
      | 'best-selling'
      | 'name-asc'
      | 'price-asc'
      | 'price-desc'
      | 'rating-desc'
      | undefined) || 'best-selling';
  const view =
    (params.view as 'grid-4' | 'grid-3' | 'list' | undefined) || 'grid-4';

  const categories = csv(params.categories);
  const tags = csv(params.tags);

  const attributes: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(params)) {
    if (!key.startsWith('attr_')) continue;
    const slug = key.slice(5);
    const values = csv(raw);
    if (values.length) attributes[slug] = values;
  }

  const inStockRaw = params.inStock;
  const inStock: boolean | null =
    inStockRaw === 'true' ? true : inStockRaw === 'false' ? false : null;

  const minPrice =
    params.minPrice != null && params.minPrice !== ''
      ? Number(params.minPrice)
      : undefined;
  const maxPrice =
    params.maxPrice != null && params.maxPrice !== ''
      ? Number(params.maxPrice)
      : undefined;

  // getFacets already degrades to empty on error (see lib/api). Guard the
  // product grid too so a transient backend hiccup (502 / timeout) renders
  // the shop's empty state instead of a full server-side exception page.
  const emptyList = {
    items: [] as Awaited<ReturnType<typeof listProducts>>['items'],
    pagination: { page: 1, perPage: 16, total: 0, totalPages: 0 },
  };
  const [{ items, pagination }, facets] = await Promise.all([
    listProducts({
      page,
      perPage: 16,
      sort,
      categories: categories.length ? categories : undefined,
      tags: tags.length ? tags : undefined,
      attributes: Object.keys(attributes).length ? attributes : undefined,
      inStock: inStock ?? undefined,
      minPrice,
      maxPrice,
    }).catch((err) => {
      console.error('[shop] product list failed, rendering empty:', err);
      return emptyList;
    }),
    getFacets(),
  ]);

  // Merchant-editable bottom banner (Shop page editor → "Bottom banner").
  const { sections } = await loadPageContent('shop', {
    banner: {
      eyebrow: 'New in Store',
      title: 'Explore with Passion,\nGrow with Happiness',
      image: '',
      ctaLabel: 'Shop Now',
      ctaHref: '/shop',
    },
    whyChoose: {
      title: 'Why Choose BrainyBox?',
      subtitle: 'Toys that grow with your child, delivered to your door.',
      pillars: [] as {
        title?: string;
        body?: string;
        image?: string;
        badgeColor?: string;
      }[],
      ctaLabel: 'Learn More About Us',
      ctaHref: '/about',
    },
    faq: {
      title: 'How Our Packages Work',
      subtitle:
        'We compiled a list of answers to address your most pressing questions regarding our services.',
      items: [] as { question?: string; answer?: string }[],
    },
  });

  const selected: SelectedFilters = {
    categories: new Set(categories),
    attributes: Object.fromEntries(
      Object.entries(attributes).map(([k, v]) => [k, new Set(v)]),
    ),
    inStock,
    minPrice,
    maxPrice,
  };

  // Count of active filters — drives the badge on the mobile Filters
  // button so shoppers know filters are applied without opening it.
  // Counted per OPTION, not per slug: categories sharing a name are one
  // option in the sidebar (see FilterSidebar), so picking "Cloth" — which
  // selects both `cloth` and `cloth-2` — has to read as one filter.
  const chosenCategoryNames = new Set(
    [...selected.categories].map((slug) => {
      const facet = facets.categories.find((c) => c.slug === slug);
      return facet ? facet.name.trim().toLowerCase() : slug;
    }),
  );
  const activeFilterCount =
    chosenCategoryNames.size +
    (selected.inStock !== null ? 1 : 0) +
    (selected.minPrice != null || selected.maxPrice != null ? 1 : 0) +
    Object.values(selected.attributes).reduce((n, s) => n + s.size, 0);

  const preserve: Record<string, string | undefined> = { sort, view };
  if (categories.length) preserve.categories = categories.join(',');
  if (tags.length) preserve.tags = tags.join(',');
  if (inStock != null) preserve.inStock = String(inStock);
  if (minPrice != null) preserve.minPrice = String(minPrice);
  if (maxPrice != null) preserve.maxPrice = String(maxPrice);
  for (const [slug, values] of Object.entries(attributes)) {
    preserve[`attr_${slug}`] = values.join(',');
  }

  const origin = await currentOrigin();

  return (
    <>
      {/* The products this page is showing, in order — lets Search read a
          filtered listing as a real product list rather than a wall of
          links. Canonical still points at the clean /shop. */}
      {itemListJsonLd(items, origin, t('shopAllProducts')) && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(itemListJsonLd(items, origin, t('shopAllProducts'))),
          }}
        />
      )}
      <Breadcrumb
        items={[
          { label: t('home'), href: '/' },
          { label: t('shop') },
        ]}
      />

      <div className="mx-auto max-w-page px-6 pt-4">
        <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">
          {t('shopAllProducts')}
        </h1>
      </div>

      {/* Anchor so pagination links land on the product grid instead of
          the very top of the page (scroll-mt offsets the sticky header). */}
      <section
        id="products"
        className="mx-auto max-w-page scroll-mt-24 px-6 py-6"
      >
        {/*
          Sticky sidebar pattern using a CSS grid (instead of flex)
          so the columns share a row baseline and `position: sticky`
          on the sidebar actually pins. The grid template enforces
          column widths so the sidebar can never push the page wider
          than the container — no horizontal scrollbar.
        */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
          {/* Desktop sidebar — hidden on mobile; the drawer below
              replaces it there. */}
          <div className="hidden lg:block">
            <FilterSidebar
              facets={facets}
              selected={selected}
              sort={sort}
              view={view}
              lang={lang}
            />
          </div>

          <div className="min-w-0">
            {/* Mobile-only filters button + slide-in drawer */}
            <div className="mb-4 lg:hidden">
              <MobileFilterDrawer activeCount={activeFilterCount}>
                <FilterSidebar
                  facets={facets}
                  selected={selected}
                  sort={sort}
                  view={view}
                  lang={lang}
                />
              </MobileFilterDrawer>
            </div>

            <ShopToolbar total={pagination.total} sort={sort} view={view} />

            {/* Count a card impression for each product shown in this list. */}
            <ProductImpressionBeacon productIds={items.map((p) => p.id)} />
            <Ga4ViewItemList products={slimProducts(items)} listId="shop" listName="Shop" />

            {/* The cards' titles are <h3>. Without a heading between them
                and the page's <h1> the levels skip a step, which is both
                an accessibility failure and a weaker outline for search
                engines. It's a real heading, just not one worth showing. */}
            <h2 className="sr-only">{t('shopAllProducts')}</h2>
            {items.length === 0 ? (
              <div
                id="results"
                className="mt-10 rounded-card border border-dashed border-ink-300 bg-white py-10 text-center text-sm text-ink-500"
              >
                {t('noProductsMatch')}
              </div>
            ) : view === 'list' ? (
              // List view: each product is a horizontal row with a
              // small thumbnail on the left. Tight vertical spacing
              // keeps the page scannable.
              <div id="results" className="mt-6 flex flex-col gap-3">
                {items.map((p) => (
                  <ShopProductCard key={p.id} product={p} variant="list" lang={lang} />
                ))}
              </div>
            ) : (
              <div
                id="results"
                className={`mt-6 grid gap-x-6 gap-y-10 ${
                  view === 'grid-3'
                    ? 'sm:grid-cols-2 lg:grid-cols-3'
                    : 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                }`}
              >
                {items.map((p, i) => (
                  <ShopProductCard
                    key={p.id}
                    product={p}
                    lang={lang}
                    // The first cards ARE the largest paint on this page —
                    // lazy-loading them held the photo back ~6 s on a
                    // throttled phone while the browser waited for layout.
                    // Two, not a whole row: more high-priority images just
                    // split the bandwidth between them.
                    priority={i < 2}
                    // One card per row on phones, so the photo is full
                    // width there — the default "50vw" fetched a
                    // half-size image and scaled it up.
                    sizes={
                      view === 'grid-3'
                        ? '(max-width:640px) calc(100vw - 48px), (max-width:1024px) 45vw, 30vw'
                        : '(max-width:640px) calc(100vw - 48px), (max-width:1024px) 45vw, (max-width:1280px) 30vw, 22vw'
                    }
                  />
                ))}
              </div>
            )}

            <NumberedPagination
              current={pagination.page}
              total={pagination.totalPages}
              basePath="/shop"
              preserve={preserve}
            />
          </div>
        </div>
      </section>

      {/* Fetches its own products in the browser, and only for visitors
          who have viewed something — see RecentlyViewed. */}
      <RecentlyViewed lang={lang} limit={12} />
      <div data-bb-section="banner">
        <ExplorePassionBanner content={sections.banner} />
      </div>
      <div data-bb-section="whyChoose">
        <WhyChoose content={sections.whyChoose} />
      </div>
      <div data-bb-section="faq">
        <FaqSection content={sections.faq} />
      </div>
    </>
  );
}
