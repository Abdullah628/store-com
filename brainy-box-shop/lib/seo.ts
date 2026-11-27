import type {
  TenantInfo,
  Product,
  ProductDetail,
  Category,
  ProductSeoMerged,
} from './types';
import { isPublished } from './tenant';
import { isoDuration, parseVideoUrl } from './videoUrl';

/**
 * JSON-LD builders. Each returns a plain object that can be JSON.stringify'd
 * into a <script type="application/ld+json"> tag. We use schema.org's
 * Product, Organization, BreadcrumbList, WebSite, and SearchAction types
 * because those are the ones Google actually uses to populate rich results.
 *
 * Why hand-rolled instead of a library: the schemas are simple, the
 * generated JSON ends up in HTML, and any library would add 30+KB to the
 * server bundle for no benefit. The functions are tiny on purpose.
 */

function ensure(value: unknown, fallback = ''): string {
  return value == null ? fallback : String(value);
}

export function organizationJsonLd(
  tenant: TenantInfo,
  origin: string,
): Record<string, unknown> | null {
  if (!isPublished(tenant)) return null;
  const sameAs = Object.values(tenant.social || {})
    .filter((s): s is string => typeof s === 'string' && s.startsWith('http'));
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: tenant.name,
    url: origin,
    logo: tenant.logoUrl || undefined,
    description: tenant.tagline || tenant.seo?.description || undefined,
    address: tenant.contact.address
      ? {
          '@type': 'PostalAddress',
          streetAddress: tenant.contact.address,
        }
      : undefined,
    contactPoint: tenant.contact.phone
      ? [
          {
            '@type': 'ContactPoint',
            telephone: tenant.contact.phone,
            email: tenant.contact.email || undefined,
            contactType: 'customer support',
          },
        ]
      : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
  };
}

export function websiteJsonLd(
  tenant: TenantInfo,
  origin: string,
): Record<string, unknown> | null {
  if (!isPublished(tenant)) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: tenant.name,
    url: origin,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${origin}/search?q={search_term_string}`,
      'query-input': 'required name=search_term_string',
    },
  };
}

export function productJsonLd(
  product: Product | ProductDetail,
  tenant: TenantInfo,
  origin: string,
  url: string,
  seo?: ProductSeoMerged,
): Record<string, unknown> {
  const price = product.salePrice || product.price || product.regularPrice;
  const brandName =
    seo?.brand || (isPublished(tenant) ? tenant.name : undefined);
  // priceValidUntil = end of next year. Google's Product rich result
  // expects this for any offer; without it the snippet gets a warning
  // (which lowers the chance of being shown).
  const validUntil = new Date();
  validUntil.setFullYear(validUntil.getFullYear() + 1);
  // Colours (and any other attribute the merchant set) become structured
  // properties: `color` when there's one, plus a PropertyValue list so
  // Google can read "comes in Red, Sky Blue, Yellow" and show it in
  // shopping surfaces.
  const attributes = ((product as ProductDetail).attributes || []).filter(
    (a) => (a.options || []).length > 0,
  );
  const colors = (
    attributes.find((a) => /^colou?r$/i.test(String(a.name || '').trim()))?.options || []
  )
    .map((o) => String(o).trim())
    .filter(Boolean);
  const additionalProperty = attributes.map((a) => ({
    '@type': 'PropertyValue',
    name: a.name,
    value: (a.options || []).map((o) => String(o).trim()).filter(Boolean).join(', '),
  }));

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    ...(colors.length === 1 ? { color: colors[0] } : {}),
    ...(colors.length > 1 ? { color: colors } : {}),
    ...(additionalProperty.length ? { additionalProperty } : {}),
    description:
      seo?.description ||
      product.shortDescription ||
      product.description?.slice(0, 500),
    sku: product.sku || undefined,
    gtin: seo?.gtin || undefined,
    mpn: seo?.mpn || product.sku || undefined,
    category: seo?.googleProductCategory || undefined,
    image: product.images.map((i) => i.src),
    brand: brandName ? { '@type': 'Brand', name: brandName } : undefined,
    aggregateRating:
      product.ratingCount > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: ensure(product.averageRating, '0'),
            reviewCount: product.ratingCount,
            bestRating: '5',
            worstRating: '1',
          }
        : undefined,
    offers: price
      ? {
          '@type': 'Offer',
          url,
          priceCurrency: 'BDT',
          price,
          priceValidUntil: validUntil.toISOString().slice(0, 10),
          itemCondition: 'https://schema.org/NewCondition',
          availability:
            product.stockStatus === 'instock'
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          seller: isPublished(tenant)
            ? { '@type': 'Organization', name: tenant.name }
            : undefined,
          // Cash on delivery + free shipping signals — without these
          // Google's Merchant Center flags the offer as "delivery
          // information missing".
          hasMerchantReturnPolicy: {
            '@type': 'MerchantReturnPolicy',
            applicableCountry: 'BD',
            returnPolicyCategory:
              'https://schema.org/MerchantReturnFiniteReturnWindow',
            merchantReturnDays: 7,
            returnMethod: 'https://schema.org/ReturnByMail',
            returnFees: 'https://schema.org/FreeReturn',
          },
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingRate: {
              '@type': 'MonetaryAmount',
              value: '0',
              currency: 'BDT',
            },
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'BD',
            },
            deliveryTime: {
              '@type': 'ShippingDeliveryTime',
              handlingTime: {
                '@type': 'QuantitativeValue',
                minValue: 0,
                maxValue: 1,
                unitCode: 'DAY',
              },
              transitTime: {
                '@type': 'QuantitativeValue',
                minValue: 1,
                maxValue: 5,
                unitCode: 'DAY',
              },
            },
          },
        }
      : undefined,
  };
}

// FAQPage JSON-LD — Google and the AI assistants both consume this.
// Pass the merged FAQ list from per-product SEO.
export function faqJsonLd(
  faqs: { question: string; answer: string }[],
): Record<string, unknown> | null {
  if (!faqs?.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer,
      },
    })),
  };
}

export interface VideoSeo {
  /** Merchant-facing video URL (hosted link or direct file). */
  url: string;
  name: string;
  description: string;
  /** Poster/still. Falls back to the derived one (YouTube) when empty. */
  thumbnailUrl?: string;
  uploadDate?: string | Date | null;
  durationSeconds?: number;
  /** The page the video is watched on. */
  pageUrl: string;
}

/**
 * schema.org VideoObject — what Google needs to list a video in Search and
 * the Video tab. `name`, `description`, `thumbnailUrl` and `uploadDate` are
 * required by that markup, plus a playable URL (embed for YouTube/Vimeo,
 * contentUrl for a file we host), so a video missing any of them is skipped
 * rather than published as invalid markup.
 */
export function videoObjectJsonLd(video: VideoSeo): Record<string, unknown> | null {
  const parsed = parseVideoUrl(video.url);
  const thumbnail = (video.thumbnailUrl || parsed.thumbnailUrl || '').trim();
  const name = (video.name || '').trim();
  const description = (video.description || '').trim() || name;
  const uploadDate = video.uploadDate ? new Date(video.uploadDate) : null;
  const playable = parsed.embedUrl || parsed.contentUrl || video.url;
  if (!name || !thumbnail || !playable || !uploadDate || Number.isNaN(uploadDate.getTime())) {
    return null;
  }
  const duration = isoDuration(video.durationSeconds || 0);
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name,
    description,
    thumbnailUrl: [thumbnail],
    uploadDate: uploadDate.toISOString(),
    ...(duration ? { duration } : {}),
    ...(parsed.contentUrl ? { contentUrl: parsed.contentUrl } : {}),
    ...(parsed.embedUrl ? { embedUrl: parsed.embedUrl } : {}),
    // Where a searcher lands when they click the video result.
    ...(video.pageUrl ? { url: video.pageUrl } : {}),
  };
}

export function breadcrumbJsonLd(
  items: { name: string; url: string }[],
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/**
 * The products a listing page is showing, as an ItemList.
 *
 * Google reads this on category / collection pages to understand what
 * the page lists and in what order — it's what lets a listing page show
 * up for "wooden toys 1 year old" style queries with the right products
 * attached, instead of being treated as an undifferentiated wall of
 * links. Only the position + URL are declared (plus the name, which
 * helps disambiguation): the full Product markup lives on each product's
 * own page, and duplicating price/availability here would mean two
 * places to keep in sync and two chances to be wrong.
 */
export function itemListJsonLd(
  products: { name: string; slug: string }[],
  origin: string,
  listName?: string,
): Record<string, unknown> | null {
  if (!products.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    ...(listName ? { name: listName } : {}),
    numberOfItems: products.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: products.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: p.name,
      url: `${origin}/products/${p.slug}`,
    })),
  };
}

export function categoryJsonLd(
  category: Category,
  origin: string,
  url: string,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: category.name,
    description: category.description || undefined,
    url,
  };
}

/**
 * The root layout's title template appends " | <brand>" to every page below
 * the home page. A title that already names the brand — merchant SEO titles
 * like "… Price in BD | BrainyBox", or "About BrainyBox" — opts out of the
 * template, otherwise the tab reads "… | BrainyBox | BrainyBox". Compared
 * ignoring case, spaces and punctuation so "Brainy Box" matches too.
 */
export function brandedTitle(title: string, brand: string): string | { absolute: string } {
  const t = title.trim();
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9ঀ-৿]+/g, '');
  const b = squash(brand || '');
  return b && squash(t).includes(b) ? { absolute: t } : t;
}

/**
 * Build Next.js Metadata for an editable page, applying the merchant's
 * per-page SEO override (meta title / description / keywords / OG
 * image) on top of sensible fallbacks. The portal page editor writes
 * these via the green "SEO & meta" card; this is where they take
 * effect on the live storefront.
 */
export function pageMetadata(opts: {
  seo?: {
    title?: string;
    description?: string;
    keywords?: string;
    ogImageUrl?: string;
  } | null;
  tenant?: TenantInfo | null;
  fallbackTitle: string;
  fallbackDescription: string;
  canonical?: string;
}) {
  const { seo, tenant, fallbackTitle, fallbackDescription, canonical } = opts;
  const pub = tenant && tenant.published ? tenant : null;
  const brand = pub?.name || '';
  const title = (seo?.title || '').trim() || fallbackTitle;
  const description = (seo?.description || '').trim() || fallbackDescription;
  const keywords = (seo?.keywords || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const ogImage =
    (seo?.ogImageUrl || '').trim() || pub?.seo?.ogImageUrl || undefined;

  return {
    title: brandedTitle(title, brand),
    description,
    ...(keywords.length ? { keywords } : {}),
    ...(canonical ? { alternates: { canonical } } : {}),
    openGraph: {
      // og:type + og:url were missing on every page except products.
      // Facebook and WhatsApp use og:url as the canonical identity of a
      // shared link — without it they key the share off whatever URL the
      // sharer happened to have (utm tags and all), so likes/shares of
      // the same page scatter across several "different" objects.
      type: 'website',
      title,
      description,
      ...(canonical ? { url: canonical } : {}),
      ...(brand ? { siteName: brand } : {}),
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
    },
    twitter: {
      card: ogImage ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}
