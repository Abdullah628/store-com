import { listBlogPosts, listBlogCategories, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { getTenantInfo } from '@/lib/api';
import PageHero from '@/components/shared/PageHero';
import SmartImage from '@/components/shared/SmartImage';
import BlogCategoryTabs from '@/components/blog/BlogCategoryTabs';
import ArticleCard from '@/components/blog/ArticleCard';
import BenefitTicker from '@/components/shared/BenefitTicker';
import NumberedPagination from '@/components/shop/NumberedPagination';
import { BlogImpressionBeacon } from '@/components/blog/BlogEngagement';
import CustomJsonLd from '@/components/CustomJsonLd';

export const revalidate = 300;

export async function generateMetadata() {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('blog').catch(() => null),
  ]);
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: 'Blog',
    fallbackDescription:
      'Insights for Smarter, Happier Childhoods — sensory play ideas, developmental guidance, and conscious parenting tips.',
    canonical: '/blog',
  });
}

interface PageProps {
  searchParams: Promise<{ category?: string; page?: string }>;
}

export default async function BlogIndexPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const category = params.category?.trim() || null;
  const page = Math.max(1, Number(params.page) || 1);

  const [{ items, pagination }, { items: categories }, { sections, page: pageContent }] =
    await Promise.all([
      listBlogPosts({
        category: category || undefined,
        page,
        perPage: 12,
      }).catch(() => ({
        items: [],
        pagination: { page: 1, perPage: 12, total: 0, totalPages: 1 },
      })),
      listBlogCategories().catch(() => ({ items: [] })),
      loadPageContent('blog', {
        hero: {
          title: 'Insights for Smarter, Happier Childhoods',
          subtitle:
            'Welcome to the BrainyBox Blog — your trusted space for sensory play ideas, developmental guidance, and conscious parenting tips. Everything you need to raise curious, confident, and creative kids.',
          imageUrl: '',
        },
        list: { sectionTitle: 'Latest Articles' },
      }),
    ]);

  return (
    <>
      <CustomJsonLd data={pageContent?.seo?.customJsonLd} />
      <div data-bb-section="hero">
        <PageHero
          title={sections.hero.title}
          subtitle={sections.hero.subtitle}
          background={
            sections.hero.imageUrl ? (
              <SmartImage
                src={sections.hero.imageUrl}
                alt={sections.hero.title}
                sizes="100vw"
                priority
              />
            ) : (
              <BlogHeroIllustration />
            )
          }
          overlayOpacity={0.4}
        />
      </div>

      <section className="mx-auto mt-16 max-w-page px-6" data-bb-section="list">
        <h2 className="text-center text-2xl font-bold text-ink-900 sm:text-3xl">
          {sections.list.sectionTitle}
        </h2>

        <BlogCategoryTabs categories={categories} current={category} />

        {items.length === 0 ? (
          <p className="mt-16 rounded-card border border-dashed border-ink-200 py-16 text-center text-sm text-ink-500">
            {category
              ? `No articles in "${category}" yet. Check back soon.`
              : 'No articles published yet. Check back soon.'}
          </p>
        ) : (
          <>
            <BlogImpressionBeacon slugs={items.map((p) => p.slug)} />
            <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((post) => (
                <ArticleCard key={post.id} post={post} />
              ))}
            </div>
          </>
        )}

        <NumberedPagination
          current={pagination.page}
          total={pagination.totalPages}
          basePath="/blog"
          preserve={category ? { category } : undefined}
        />
      </section>

      <BenefitTicker />
    </>
  );
}

/* Blog hero background until a photo is uploaded in the page editor: soft
   warm colour washes with no figures, so it reads as intentional at any
   banner shape (a centred illustration ended up as a blob behind the text
   on phones). */
function BlogHeroIllustration() {
  return (
    <div
      aria-hidden
      style={{
        background:
          'radial-gradient(circle at 12% 20%, #F4D4B0 0, transparent 38%), radial-gradient(circle at 88% 85%, #A8C8B4 0, transparent 40%), radial-gradient(circle at 75% 10%, #9EC1D0 0, transparent 30%), linear-gradient(135deg, #E9DCC3, #CDB994)',
      }}
    />
  );
}
