import type { MetadataRoute } from 'next';
import { getSitemapData, listAgeParents } from '@/lib/api';
import { currentOrigin } from '@/lib/tenant';
import { toSitemapVideos } from '@/lib/videoSitemap';

/**
 * Per-tenant sitemap. Next.js calls this on every request to /sitemap.xml
 * (with ISR via the underlying fetch cache so we don't melt the backend).
 * Returns the standard URL list that Google Search Console expects.
 *
 * Static URLs are emitted unconditionally; product + category URLs come
 * from the backend's /storefront/sitemap endpoint so they reflect the
 * tenant's WC catalogue.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = await currentOrigin();
  const [data, ageParents] = await Promise.all([
    getSitemapData().catch(
      () =>
        ({ products: [], categories: [], blogPosts: [], policies: [] }) as Awaited<
          ReturnType<typeof getSitemapData>
        >,
    ),
    // Non-essential: a hiccup here must not cost us the whole sitemap.
    listAgeParents().catch(() => ({ items: [] })),
  ]);

  const staticUrls: MetadataRoute.Sitemap = [
    { url: `${origin}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${origin}/shop`, changeFrequency: 'daily', priority: 0.9 },
    { url: `${origin}/categories`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${origin}/blog`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${origin}/about`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/impact`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/contact`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/gifting`, changeFrequency: 'monthly', priority: 0.5 },
  ];

  const productUrls: MetadataRoute.Sitemap = data.products.map((p) => {
    // Declare the page's videos (the product clip + approved customer
    // clips) so they can appear in Google's video results.
    const videos = toSitemapVideos(p.videos, origin);
    return {
      url: `${origin}/products/${p.slug}`,
      lastModified: p.updatedAt ? new Date(p.updatedAt) : undefined,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
      ...(videos.length ? { videos } : {}),
    };
  });

  // "Shop by age" landing pages — /shop-by-age/<year>. Real pages with
  // their own copy, and the closest thing this shop has to a search
  // landing page for "toys for a 1 year old"; they were never listed.
  const ageUrls: MetadataRoute.Sitemap = (ageParents.items || []).map((a) => ({
    url: `${origin}/shop-by-age/${a.slug}`,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  const categoryUrls: MetadataRoute.Sitemap = data.categories.map((c) => ({
    url: `${origin}/categories/${c.slug}`,
    changeFrequency: 'weekly',
    priority: 0.6,
  }));

  const blogUrls: MetadataRoute.Sitemap = (data.blogPosts || []).map((p) => ({
    url: `${origin}/blog/${p.slug}`,
    lastModified: p.updatedAt ? new Date(p.updatedAt) : undefined,
    changeFrequency: 'weekly',
    priority: 0.7,
  }));

  // Policy pages — refund, terms, privacy, etc. The backend returns
  // only published ones, so the sitemap never advertises drafts.
  // `data.policies` is undefined when the backend hasn't been
  // restarted with the new endpoint yet; default to [] to avoid
  // breaking the sitemap during the rollout.
  const policyUrls: MetadataRoute.Sitemap = (
    (data as { policies?: { slug: string; updatedAt: string | null }[] })
      .policies || []
  ).map((p) => ({
    url: `${origin}/policies/${p.slug}`,
    lastModified: p.updatedAt ? new Date(p.updatedAt) : undefined,
    changeFrequency: 'monthly',
    priority: 0.4,
  }));

  return [
    ...staticUrls,
    ...ageUrls,
    ...categoryUrls,
    ...productUrls,
    ...blogUrls,
    ...policyUrls,
  ];
}
