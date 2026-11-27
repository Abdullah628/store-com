import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  getBlogPostBySlug,
  getTenantInfo,
  listBlogPosts,
} from '@/lib/api';
import { absoluteUrl, currentOrigin, isPublished } from '@/lib/tenant';
import { breadcrumbJsonLd, brandedTitle } from '@/lib/seo';
import Breadcrumb from '@/components/Breadcrumb';
import BlogPostHeader from '@/components/blog/BlogPostHeader';
import TagsAndShare from '@/components/blog/TagsAndShare';
import CommentSection from '@/components/blog/CommentSection';
import { BlogReactions } from '@/components/blog/BlogEngagement';
import SmartImage from '@/components/shared/SmartImage';
import ArticleCard from '@/components/blog/ArticleCard';
import BenefitTicker from '@/components/shared/BenefitTicker';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 300;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const [post, tenant] = await Promise.all([
    getBlogPostBySlug(slug).catch(() => null),
    getTenantInfo().catch(() => null),
  ]);
  if (!post) return {};
  const tenantName = tenant && isPublished(tenant) ? tenant.name : '';
  const description = post.seo?.description || post.excerpt || '';
  const ogImage = post.seo?.ogImageUrl || post.heroImageUrl;
  const url = await absoluteUrl(`/blog/${post.slug}`);
  const title = post.seo?.title || post.title;
  return {
    title: brandedTitle(title, tenantName),
    description,
    keywords: post.seo?.keywords
      ? post.seo.keywords.split(',').map((k) => k.trim()).filter(Boolean)
      : undefined,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      title,
      description,
      url,
      siteName: tenantName || undefined,
      locale: 'bn_BD',
      images: ogImage
        ? [{ url: ogImage, width: 1200, height: 630, alt: post.title }]
        : undefined,
      publishedTime: post.publishedAt || undefined,
      authors: post.author?.name ? [post.author.name] : undefined,
      tags: post.category ? [post.category] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug } = await params;
  const [post, tenant] = await Promise.all([
    getBlogPostBySlug(slug),
    getTenantInfo(),
  ]);
  if (!post) notFound();

  const url = await absoluteUrl(`/blog/${post.slug}`);
  const origin = await currentOrigin();
  const tenantName = isPublished(tenant) ? tenant.name : '';

  // Related posts within the same category. Fall back to latest when
  // the post has no category.
  const related = await listBlogPosts({
    category: post.category || undefined,
    perPage: 4,
  }).catch(() => ({
    items: [],
    pagination: { page: 1, perPage: 0, total: 0, totalPages: 1 },
  }));
  const otherPosts = related.items
    .filter((p) => p.slug !== post.slug)
    .slice(0, 3);

  const breadcrumbs = [
    { name: 'Home', url: origin },
    { name: 'Blog', url: `${origin}/blog` },
    { name: post.title, url },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd(breadcrumbs)),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: post.title,
            description: post.seo?.description || post.excerpt,
            datePublished: post.publishedAt || undefined,
            dateModified: post.updatedAt || post.publishedAt || undefined,
            image: post.heroImageUrl || undefined,
            mainEntityOfPage: url,
            author: post.author?.name
              ? { '@type': 'Person', name: post.author.name }
              : undefined,
            publisher: tenantName
              ? {
                  '@type': 'Organization',
                  name: tenantName,
                  logo:
                    isPublished(tenant) && tenant.logoUrl
                      ? { '@type': 'ImageObject', url: tenant.logoUrl }
                      : undefined,
                }
              : undefined,
          }),
        }}
      />

      <Breadcrumb
        items={[
          { label: 'Home', href: '/' },
          { label: 'Blog', href: '/blog' },
          { label: post.title },
        ]}
      />

      <article className="mx-auto max-w-3xl px-6 py-10">
        <BlogPostHeader post={post} />

        {post.heroImageUrl && (
          <div className="relative mt-8 aspect-[16/9] w-full overflow-hidden rounded-card bg-ink-100">
            <SmartImage
              src={post.heroImageUrl}
              alt={post.heroImageAlt || post.title}
              sizes="(max-width:768px) 100vw, 768px"
              priority
            />
          </div>
        )}

        {/* Love + view counter */}
        <div className="mt-6">
          <BlogReactions
            slug={post.slug}
            initialViews={post.views || 0}
            initialLove={post.loveCount || 0}
          />
        </div>

        {/*
          .bb-article styling lives in globals.css. It turns every
          <h2> + the prose beneath it into a soft grey rounded card,
          matching the Figma's stacked section design.
        */}
        <div
          className="bb-article mt-10"
          dangerouslySetInnerHTML={{ __html: post.body }}
        />

        <TagsAndShare
          postUrl={url}
          postTitle={post.title}
          category={post.category}
        />

        <CommentSection
          postSlug={post.slug}
          initialComments={post.comments || []}
        />
      </article>

      {otherPosts.length > 0 && (
        <section className="mx-auto mt-16 max-w-page px-6">
          <h2 className="text-center text-2xl font-bold text-ink-900">
            Related posts
          </h2>
          <div className="mt-8 grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {otherPosts.map((p) => (
              <ArticleCard key={p.id} post={p} />
            ))}
          </div>
        </section>
      )}

      <BenefitTicker />
    </>
  );
}
