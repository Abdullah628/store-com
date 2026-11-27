import {
  getTenantInfo,
  listProducts,
  getShowcaseProducts,
  listCategories,
  getPageContent,
} from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { slimProducts } from '@/lib/slimProduct';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';
import ComingSoon from '@/components/ComingSoon';
import Hero from '@/components/home/Hero';
import ShopByAge from '@/components/home/ShopByAge';
import MostPopularToys from '@/components/home/MostPopularToys';
import StagePackages from '@/components/home/StagePackages';
import WhyChoose from '@/components/home/WhyChoose';
import Testimonials from '@/components/home/Testimonials';
import StatsRow from '@/components/home/StatsRow';
import FaqSection from '@/components/home/FaqSection';
import CustomJsonLd from '@/components/CustomJsonLd';
import Ga4ViewItemList from '@/components/product/Ga4ViewItemList';

// Revalidate every 5 min — the home page is the hottest URL on
// any storefront, so we cache aggressively. Product / pricing edits
// the merchant makes in WC show up within 5 min via ISR.
export const revalidate = 300;

// Apply the merchant's per-page SEO override (edited in the portal's
// green "SEO & meta" card) on top of brand-aware fallbacks.
export async function generateMetadata() {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('home').catch(() => null),
  ]);
  const brand = tenant && tenant.published ? tenant.name : 'BrainyBox';
  const tagline =
    tenant && tenant.published && tenant.tagline
      ? tenant.tagline
      : 'Eco-friendly, screen-free toys that grow with your child.';
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: brand,
    fallbackDescription: tagline,
    canonical: '/',
  });
}

export default async function HomePage() {
  const tenant = await getTenantInfo();
  if (!isPublished(tenant)) {
    return <ComingSoon name={tenant.name} logoUrl={tenant.logoUrl} />;
  }

  // Base product list + a larger set for the filterable "Thoughtfully
  // Designed" grid + categories (to build its age-band tabs) +
  // merchant page overrides — all in parallel.
  const [productsRes, allProductsRes, categoriesRes, { sections, page }] =
    await Promise.all([
      listProducts({ perPage: 8, sort: 'rating-desc' }),
      listProducts({ perPage: 60 }),
      listCategories().catch(() => ({ items: [] })),
      loadPageContent('home', {
      hero: {
        eyebrow: '100% natural wooden toys',
        title: 'Wooden educational toys made in Bangladesh',
        subtitle: '',
        body:
          'For children 0-5 years old · Chemical-free and environmentally friendly',
        ctaLabel: 'Choose age',
        ctaHref: '#shop-by-age',
        ctaLabel2: 'Explore our packages',
        ctaHref2: '#stage-packages',
        trustBadge1: 'In Dhaka in 24 hours',
        trustBadge2: 'Cash on Delivery',
        imageUrl: '',
        mobileImageUrl: '',
        images: [] as { image?: string }[],
      },
      shopByAge: {
        title: 'How old is your sweetheart?',
        subtitle: 'Choose the right toys according to age',
        note: '',
        bands: [] as {
          label?: string;
          count?: string;
          href?: string;
          image?: string;
          color?: string;
        }[],
      },
      mostPopular: {
        title: 'The Most Popular Toys',
        subtitle: 'Most sold in the last 30 days',
        source: 'best-selling',
        limit: '4',
        productIds: [] as (number | string)[],
        hideOutOfStock: 'yes',
        ctaLabel: 'View all toys',
        ctaHref: '/shop?sort=best-selling',
      },
      stagePackages: {
        title: 'Thoughtfully Designed Toy Packages for Every Stage',
        filters: [] as string[],
        cardImage: '',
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
      testimonials: {
        title: 'Words people say about our packages',
        statsRow: [] as { value?: string; label?: string }[],
        quotes: [] as {
          title?: string;
          body?: string;
          author?: string;
          city?: string;
          image?: string;
          color?: string;
        }[],
      },
      stats: {
        title: 'Trusted by Thousands of Families Nationwide',
        images: [] as { image?: string }[],
      },
      faq: {
        title: 'FAQ',
        subtitle:
          'We compiled a list of answers to address your most pressing questions regarding our Services.',
        items: [] as { question?: string; answer?: string }[],
      },
    }),
  ]);
  const products = productsRes.items;
  // 60 products cross into a Client Component here, so they're stripped
  // of the fields a card never shows — see lib/slimProduct.ts. This list
  // is the single largest block in the home page's HTML.
  const allProducts = slimProducts(allProductsRes.items);
  const allCats = categoriesRes.items || [];
  const catBySlug = new Map(allCats.map((c) => [c.slug, c]));

  // Filter tabs for the stage-packages section. If the merchant
  // configured + ordered specific categories in the portal, use those
  // (in their chosen order). Otherwise auto-derive the store's
  // month-range categories sorted 0-3, 4-6, 7-9, …
  const stageCfg = (sections.stagePackages || {}) as {
    title?: string;
    filters?: string[];
    cardImage?: string;
  };
  const configuredFilters = Array.isArray(stageCfg.filters)
    ? stageCfg.filters
    : [];

  const ageTabs =
    configuredFilters.length > 0
      ? configuredFilters
          .map((slug) => {
            const c = catBySlug.get(slug);
            return c ? { slug: c.slug, name: c.name } : null;
          })
          .filter((t): t is { slug: string; name: string } => Boolean(t))
      : allCats
          .filter((c) => /month/i.test(c.name))
          .map((c) => ({
            slug: c.slug,
            name: c.name,
            start: parseInt(c.name, 10),
          }))
          .sort((a, b) => (a.start || 999) - (b.start || 999))
          .map(({ slug, name }) => ({ slug, name }));

  // "Most Popular Toys" features whatever the merchant configured: a
  // source (best-selling / most-stock / top-rated / newest) or a
  // hand-picked list. Resolved by the backend /showcase endpoint. Falls
  // back to the base product list if the resolver returns nothing.
  const mpCfg = (sections.mostPopular || {}) as {
    source?: string;
    limit?: string;
    productIds?: (number | string)[];
    hideOutOfStock?: string;
  };
  const hideOutOfStockPopular = mpCfg.hideOutOfStock !== 'no';
  const popularShowcase = await getShowcaseProducts({
    source: mpCfg.source || 'best-selling',
    limit: Number(mpCfg.limit) || 4,
    ids: Array.isArray(mpCfg.productIds) ? mpCfg.productIds : [],
  }).catch(() => ({ items: [] }));
  // Slimmed for the same reason as allProducts: these cross into the
  // client cards and the GA4 list event, and arrived with their full
  // description HTML (~8 KB each).
  const popularProducts = slimProducts(
    (popularShowcase.items.length ? popularShowcase.items : products).slice(
      0,
      Number(mpCfg.limit) || 4,
    ),
  );

  return (
    <>
      {/* Merchant's custom JSON-LD for the home page (injected in <head>). */}
      <CustomJsonLd data={page?.seo?.customJsonLd} />
      {/* data-bb-section anchors let the portal page-editor preview
          scroll to the section the merchant is editing. Keys match the
          home page schema section ids. */}
      <div data-bb-section="hero">
        <Hero tenant={tenant} content={sections.hero} />
      </div>
      <div id="shop-by-age" data-bb-section="shopByAge">
        <ShopByAge content={sections.shopByAge} />
      </div>
      <div data-bb-section="mostPopular">
        <Ga4ViewItemList
          products={popularProducts}
          listId="home_most_popular"
          listName="Most Popular Toys"
        />
        <MostPopularToys
          content={sections.mostPopular}
          products={popularProducts}
          hideOutOfStock={hideOutOfStockPopular}
        />
      </div>
      <div data-bb-section="whyChoose">
        <WhyChoose content={sections.whyChoose} />
      </div>
      <div id="stage-packages" data-bb-section="stagePackages">
        <StagePackages
          title={
            stageCfg.title ||
            'Thoughtfully Designed Toy Packages for Every Stage'
          }
          products={allProducts}
          ageTabs={ageTabs}
          card={{ image: stageCfg.cardImage }}
        />
      </div>
      <div data-bb-section="testimonials">
        <Testimonials content={sections.testimonials} />
      </div>
      <div data-bb-section="stats">
        <StatsRow content={sections.stats} />
      </div>
      <div data-bb-section="faq">
        <FaqSection content={sections.faq} />
      </div>
    </>
  );
}
