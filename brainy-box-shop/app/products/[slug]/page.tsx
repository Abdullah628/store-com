import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import {
  getProductBySlug,
  getTenantInfo,
  listProducts,
  getProductReviews,
  getProductVideoReviews,
} from '@/lib/api';
import { absoluteUrl, currentOrigin, isPublished } from '@/lib/tenant';
import {
  productJsonLd,
  breadcrumbJsonLd,
  faqJsonLd,
  brandedTitle,
  videoObjectJsonLd,
} from '@/lib/seo';
import { parseVideoUrl } from '@/lib/videoUrl';
import { htmlExcerpt } from '@/lib/format';
import Breadcrumb from '@/components/Breadcrumb';
import ProductGallery from '@/components/product/ProductGallery';
import BuyBox from '@/components/product/BuyBox';
import ProductTabs from '@/components/product/ProductTabs';
import ProductInfoSections from '@/components/product/ProductInfoSections';
import ProductShareBar from '@/components/product/ProductShareBar';
import TrackRecentlyViewed from '@/components/product/TrackRecentlyViewed';
import Ga4ViewItem from '@/components/product/Ga4ViewItem';
import WishlistButton from '@/components/shared/WishlistButton';
import ProductBadges from '@/components/shared/ProductBadges';
// Bottom "Related" / "Recently Viewed" rows reuse the SAME slider as the
// home page product carousel so the design is consistent across the site.
import RelatedProducts from '@/components/product/RelatedProducts';
import RecentlyViewed from '@/components/shop/RecentlyViewed';
import { currentLang } from '@/lib/locale';
import { slimProducts } from '@/lib/slimProduct';

interface PageProps {
  params: Promise<{ slug: string }>;
}

// Product pages revalidate every minute. Stock + pricing are the most
// time-sensitive fields; a 60s ISR window keeps them fresh enough for
// a typical shopper without hammering WC.
export const revalidate = 60;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const [product, tenant] = await Promise.all([
    getProductBySlug(slug).catch(() => null),
    getTenantInfo().catch(() => null),
  ]);
  if (!product) return {};
  const tenantName = tenant && isPublished(tenant) ? tenant.name : '';
  const seo = product.seo;
  const description =
    seo?.description ||
    htmlExcerpt(product.shortDescription, 160) ||
    htmlExcerpt(product.description, 160);
  const ogImage = seo?.ogImageUrl || product.images?.[0]?.src;
  // Social platforms play/preview the product clip when it's declared.
  const video = product.videoUrl ? parseVideoUrl(product.videoUrl) : null;
  const videoUrl = video ? video.embedUrl || video.contentUrl : '';
  const url = await absoluteUrl(`/products/${product.slug}`);
  const title = seo?.title || `${product.name}${tenantName ? ` | ${tenantName}` : ''}`;
  const keywords = seo?.keywords
    ? seo.keywords.split(',').map((k) => k.trim()).filter(Boolean)
    : undefined;
  const robotsDirective = seo?.robots || 'index,follow';
  const [indexDir, followDir] = robotsDirective.split(',');
  return {
    title: brandedTitle(title, tenantName),
    description,
    keywords,
    robots: {
      index: indexDir === 'index',
      follow: followDir?.trim() === 'follow',
      googleBot: {
        index: indexDir === 'index',
        follow: followDir?.trim() === 'follow',
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      title,
      description,
      url,
      siteName: tenantName || undefined,
      locale: 'bn_BD',
      images: ogImage
        ? [{ url: ogImage, width: 1200, height: 630, alt: product.name }]
        : undefined,
      videos: videoUrl
        ? [{ url: videoUrl, type: video?.kind === 'file' ? 'video/mp4' : 'text/html' }]
        : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
    other: seo?.focusKeyword ? { 'article:tag': seo.focusKeyword } : undefined,
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const [product, tenant] = await Promise.all([
    getProductBySlug(slug),
    getTenantInfo(),
  ]);
  if (!product) notFound();

  const url = await absoluteUrl(`/products/${product.slug}`);
  const origin = await currentOrigin();
  const firstCategory = product.categories[0];
  const breadcrumbs = [
    { name: 'Home', url: origin },
    { name: 'Shop', url: `${origin}/shop` },
    { name: product.name, url },
  ];

  // Related products = other items in the same category. Falls back to
  // a generic top-rated slice when the product has no category. 18, not
  // 6: RelatedProducts leaves out whatever the visitor recently viewed (up
  // to 12, shown in their own row) and still needs 6 to fill the row.
  // Reviews + videos load in parallel with the related products call so
  // the tab content is ready instantly on first click.
  const [relatedRes, reviews, videoReviews, lang] = await Promise.all([
    listProducts({
      perPage: 18,
      sort: 'rating-desc',
      categories: firstCategory ? [firstCategory.slug] : undefined,
    }),
    getProductReviews(slug).catch(() => ({
      summary: { total: 0, average: 0, buckets: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } },
      items: [],
    })),
    getProductVideoReviews(slug).catch(() => ({ items: [] })),
    currentLang(),
  ]);
  // Carousel cards are Client Components — they get card-sized products
  // (see lib/slimProduct.ts), not full descriptions and galleries.
  const related = slimProducts(relatedRes.items.filter((p) => p.id !== product.id));

  // Every video on this page gets its own VideoObject so Search (and the
  // Video tab) can index it — the product clip plus each approved customer
  // video. Thumbnails must be absolute URLs for crawlers.
  const absolute = (src?: string) =>
    !src ? '' : /^https?:\/\//i.test(src) ? src : `${origin}${src.startsWith('/') ? '' : '/'}${src}`;
  const productImage = absolute(product.images?.[0]?.src);
  const productBlurb =
    htmlExcerpt(product.shortDescription, 200) ||
    htmlExcerpt(product.description, 200) ||
    product.name;
  const videoJsonLd = [
    product.videoUrl
      ? videoObjectJsonLd({
          url: product.videoUrl,
          name: `${product.name} — product video`,
          description: productBlurb,
          thumbnailUrl: productImage,
          uploadDate: product.dateCreated || null,
          pageUrl: url,
        })
      : null,
    ...videoReviews.items.map((v) =>
      videoObjectJsonLd({
        url: v.videoUrl,
        name: v.title || `${v.reviewer || 'Customer'} review — ${product.name}`,
        description:
          v.title ||
          `Customer video review of ${product.name}${v.reviewer ? ` by ${v.reviewer}` : ''}.`,
        thumbnailUrl: absolute(v.posterUrl) || productImage,
        uploadDate: v.createdAt,
        durationSeconds: v.durationSeconds,
        pageUrl: url,
      }),
    ),
  ].filter(Boolean);
  // BuyBox, the wishlist heart and the GA4 view_item event are Client
  // Components, so the product they receive is serialised into the page.
  // None of them read the long description or the extra sections (often
  // several KB of HTML) — those are rendered once, on the server, in the
  // Details tab. One shared object so it's written into the payload once.
  const clientProduct = {
    ...product,
    description: '',
    extraSections: [],
    priceHtml: '',
  };

  return (
    <>
      {/* JSON-LD — Product + Breadcrumb + (optional) FAQ */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            productJsonLd(product, tenant, origin, url, product.seo),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(breadcrumbJsonLd(breadcrumbs)),
        }}
      />
      {videoJsonLd.map((data, i) => (
        <script
          key={`video-ld-${i}`}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
        />
      ))}
      {product.seo?.faqs?.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(faqJsonLd(product.seo.faqs)),
          }}
        />
      )}
      {/* Merchant's custom JSON-LD (already validated server-side as pure
          JSON) — injected on top of the auto-generated markup. */}
      {product.seo?.customJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: product.seo.customJsonLd }}
        />
      ) : null}

      <Breadcrumb
        items={[
          { label: 'Home', href: '/' },
          { label: 'Shop', href: '/shop' },
          { label: product.name },
        ]}
        right={
          <ProductShareBar
            productUrl={`/products/${product.slug}`}
            productName={product.name}
          />
        }
      />

      {/* Record this product into the visitor's recently-viewed list
          (localStorage) — read back by the shop page's carousel. */}
      <TrackRecentlyViewed slug={product.slug} />
      <Ga4ViewItem product={clientProduct} />

      {/* Two-column hero: gallery + buy box */}
      <section className="mx-auto max-w-page px-4 pb-6 pt-3 sm:px-6 sm:py-8">
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-[1.3fr_1fr] lg:gap-10">
          <ProductGallery
            images={product.images}
            videoUrl={product.videoUrl}
            productName={product.name}
            colorImages={product.colorImages}
            overlay={
              <>
                <WishlistButton product={clientProduct} />
                {/* Badges hug the LEFT of the photo; the wishlist heart
                    keeps the right corner. */}
                <ProductBadges
                  product={product}
                  expanded
                  align="left"
                  className="pointer-events-none absolute left-3 top-3 z-10"
                />
              </>
            }
          />
          <BuyBox
            product={clientProduct}
            offer={
              isPublished(tenant) && tenant.leadCapturePopup?.enabled
                ? tenant.leadCapturePopup.offer
                : null
            }
            productUrl={url}
            storeName={isPublished(tenant) ? tenant.name : ''}
          />
        </div>
      </section>

      {/* Tabs + structured info */}
      <ProductTabs
        productSlug={product.slug}
        details={<ProductInfoSections product={product} />}
        faqs={product.seo?.faqs}
        reviews={reviews}
        videoReviews={videoReviews}
      />

      {/* Bottom product sliders — same design as the home page slide.
          Recently Viewed is the visitor's real history (from this device);
          Related leaves those products out so the rows never repeat. */}
      <RelatedProducts products={related} currentSlug={product.slug} title="Related Products" />
      <RecentlyViewed lang={lang} excludeSlug={product.slug} cardVariant="default" />
    </>
  );
}
