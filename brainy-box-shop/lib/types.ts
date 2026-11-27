// Mirrors the shapes the backend's publicStorefront controller emits.
// Updating these requires updating publicStorefront.controller.js too —
// keep both in sync. The TypeScript here is documentation as much as it
// is type safety.

import type { Ga4EventName } from './ga4';

export type TenantInfo =
  | {
      published: true;
      id: string;
      name: string;
      slug: string;
      logoUrl: string;
      faviconUrl: string;
      /** Auto-generated favicon.ico alongside the uploaded favicon —
       *  classic-format fallback for maximum legacy/crawler compatibility.
       *  Empty string when generation hasn't happened yet for this tenant. */
      faviconIcoUrl: string;
      appleTouchIconUrl: string;
      tagline: string;
      heroBannerUrl: string;
      aboutContent: string; // HTML
      contact: {
        email: string;
        phone: string;
        address: string;
      };
      storeAddress: string;
      storePhone: string;
      social: {
        facebook?: string;
        instagram?: string;
        youtube?: string;
        tiktok?: string;
        linkedin?: string;
        whatsapp?: string;
      };
      seo: {
        title?: string;
        description?: string;
        ogImageUrl?: string;
        keywords?: string;
        brand?: string;
        geoRegion?: string;
        geoCity?: string;
        googleVerification?: string;
        bingVerification?: string;
      };
      // GTM + GA4 + Meta/TikTok Pixel + Consent Mode — all configured on
      // the portal's "Tracking & Analytics" tab. `events` keys default to
      // true on the backend; a key absent here (older data) should also
      // be treated as enabled — see isEventEnabled() in lib/ga4.ts.
      tracking: {
        googleTagManagerId?: string;
        metaPixelId?: string;
        tiktokPixelId?: string;
        events?: Partial<Record<Ga4EventName, boolean>>;
        consent?: {
          bannerEnabled?: boolean;
          defaultAnalyticsStorage?: 'granted' | 'denied';
          defaultAdStorage?: 'granted' | 'denied';
        };
        enhancedConversions?: boolean;
      };
      defaultLocale: 'bn' | 'en';
      theme: {
        primaryColor?: string;
        accentColor?: string;
      };
      // Per-store delivery rates (Inside Dhaka vs Outside Dhaka).
      shipping: {
        insideDhaka: number;
        outsideDhaka: number;
      };
      // "Add to cart → discount popup" lead-capture feature. The backend
      // picks AT MOST ONE PopupCampaign for the current visitor (server-
      // side registered/unregistered + audience targeting — see
      // popupCampaign.service.js's selectCampaignForVisitor) and returns
      // its copy/offer/trigger here. `offer` is the campaign's coupon's
      // type/value ONLY — shown to entice submission before the shopper
      // gives their info; the actual CODE is personal and only issued via
      // captureLead(). `enabled` is false whenever the master switch is
      // off OR no campaign currently matches this visitor.
      leadCapturePopup:
        | {
            enabled: true;
            campaignId: string;
            headline: string;
            subheadline: string;
            // Optional: older backends don't send them. Blank = built-in text.
            buttonLabel?: string;
            successMessage?: string;
            successNote?: string;
            continueLabel?: string;
            offer: { type: 'percentage' | 'fixed' | 'free_shipping'; value: number } | null;
            trigger: { mode: 'add_to_cart' | 'delay'; delaySeconds: number };
          }
        | { enabled: false };
    }
  | {
      published: false;
      name: string;
      logoUrl: string;
      faviconUrl: string;
      faviconIcoUrl: string;
      appleTouchIconUrl: string;
    };

export interface ProductImage {
  id: number;
  src: string;
  alt: string;
}

export interface ProductTaxonomy {
  id: number;
  name: string;
  slug: string;
}

export interface ProductAttribute {
  id: number | null;
  name: string;
  options: string[];
  variation: boolean;
}

export interface Product {
  id: number;
  name: string;
  slug: string;
  permalink: string;
  type: 'simple' | 'variable' | string;
  status: string;
  shortDescription: string;
  description: string;
  sku: string;
  price: string;
  regularPrice: string;
  salePrice: string;
  onSale: boolean;
  priceHtml: string;
  dateCreated?: string; // WC creation date — drives the "New" badge
  stockStatus: 'instock' | 'outofstock' | 'onbackorder' | string;
  stockQuantity: number | null;
  manageStock: boolean;
  images: ProductImage[];
  /** Optional product video — a direct file URL or a YouTube/Vimeo link.
   *  Shown as the 2nd gallery item, after the featured image. */
  videoUrl?: string;
  /** Exact shades the merchant picked, as { "Colour name": "#HEX" }. */
  colorSwatches?: Record<string, string>;
  /** Which photo each colour shows, as { "Colour name": "file.jpg" }. */
  colorImages?: Record<string, string>;
  /** Merchant-authored extra content blocks (title + rich HTML) shown below
   *  the description on the product detail page. Portal-editable, one per
   *  product — empty when the merchant hasn't added any. */
  extraSections?: { title: string; html: string }[];
  categories: ProductTaxonomy[];
  tags: ProductTaxonomy[];
  attributes: ProductAttribute[];
  averageRating: string;
  ratingCount: number;
  weight: string;
  dimensions: { length: string; width: string; height: string } | null;
  variationIds: number[];
  totalSales?: number;
  isHot?: boolean; // top seller this month
  isBestSeller?: boolean; // all-time best seller
  isNew?: boolean; // new arrival (server-computed: tag or created <30 days)
}

export interface Variation {
  id: number;
  sku: string;
  price: string;
  regularPrice: string;
  salePrice: string;
  onSale: boolean;
  stockStatus: string;
  stockQuantity: number | null;
  image: { src: string; alt: string } | null;
  attributes: { name: string; option: string }[];
}

export interface ProductSeoMerged {
  title: string;
  description: string;
  focusKeyword: string;
  keywords: string;
  ogImageUrl: string;
  brand: string;
  gtin: string;
  mpn: string;
  googleProductCategory: string;
  faqs: { question: string; answer: string }[];
  robots: 'index,follow' | 'noindex,follow' | 'noindex,nofollow';
  customJsonLd?: string;
}

export type ProductDetail = Product & {
  variations: Variation[];
  seo: ProductSeoMerged;
};

export interface Category {
  id: number;
  name: string;
  slug: string;
  parent: number;
  description: string;
  count: number;
  image: { src: string; alt: string } | null;
}

export interface Pagination {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface ProductListResponse {
  items: Product[];
  pagination: Pagination;
}

export interface CategoryDetailResponse extends ProductListResponse {
  category: Category;
}

export interface SearchResponse extends ProductListResponse {
  query: string;
}

/** One video on a product page, as declared in the sitemap. */
export interface SitemapVideo {
  url: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  uploadDate: string | null;
  durationSeconds?: number;
}

export interface SitemapResponse {
  products: {
    slug: string;
    updatedAt: string | null;
    name?: string;
    image?: string;
    /** The product's own clip plus its approved customer videos. */
    videos?: SitemapVideo[];
  }[];
  categories: { slug: string }[];
  blogPosts?: { slug: string; updatedAt: string | null }[];
}

export interface FacetValue {
  slug: string;
  label: string;
  count: number;
}

export interface FacetAttribute {
  slug: string;
  name: string;
  values: FacetValue[];
}

export interface FacetCategory {
  slug: string;
  name: string;
  /** Slug of the parent category, or empty string if top-level. */
  parent: string;
  count: number;
  /** Products under EVERY same-named category at this level, counted once
   *  each — what the merged filter option really returns. Optional: older
   *  backends don't send it. */
  groupCount?: number;
}

export interface FacetTag extends FacetCategory {}

export interface ProductReview {
  id: number;
  productId: number;
  reviewer: string;
  rating: number; // 1-5
  content: string; // HTML — already sanitised by WC
  createdAt: string | null;
  verified: boolean;
  avatarUrl: string;
}

export interface ReviewBuckets {
  5: number;
  4: number;
  3: number;
  2: number;
  1: number;
}

export interface ReviewSummary {
  total: number;
  average: number;
  buckets: ReviewBuckets;
}

export interface ProductReviewsResponse {
  summary: ReviewSummary;
  items: ProductReview[];
}

export interface VideoReview {
  id: string;
  title: string;
  reviewer: string;
  videoUrl: string;
  posterUrl: string;
  durationSeconds: number;
  rating: number;
  createdAt: string;
}

export interface VideoReviewsResponse {
  items: VideoReview[];
}

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  heroImageUrl: string;
  heroImageAlt?: string;
  category: string;
  author: {
    name: string;
    avatarUrl: string;
  };
  publishedAt: string | null;
  updatedAt: string | null;
  views?: number;
  loveCount?: number;
  seo: {
    title: string;
    description: string;
    keywords: string;
    ogImageUrl: string;
  };
  comments?: BlogComment[];
}

export interface BlogComment {
  id: string;
  name: string;
  content: string;
  createdAt: string;
}

export interface BlogListResponse {
  items: BlogPost[];
  pagination: Pagination;
}

export interface BlogCategoryItem {
  name: string;
  count: number;
}

export interface BlogCategoryListResponse {
  items: BlogCategoryItem[];
}

export interface PolicyPage {
  id: string;
  slug: string;
  title: string;
  intro: string;
  body: string;
  publishedAt: string | null;
  updatedAt: string | null;
  seo: {
    title: string;
    description: string;
    keywords: string;
  };
}

export interface PolicyListResponse {
  items: { slug: string; title: string }[];
}

export interface AgePackageEntry {
  category: {
    slug: string;
    name: string;
    count: number;
    image: { src: string; alt: string } | null;
  };
  product: Product | null;
  productCount: number;
}

export interface AgePackagesResponse {
  parent: {
    slug: string;
    name: string;
    count: number;
    description: string;
    image: { src: string; alt: string } | null;
  } | null;
  packages: AgePackageEntry[];
}

export interface AgeParentsResponse {
  items: { slug: string; name: string }[];
}

/**
 * Page content shape returned by the public storefront API.
 * `sections` is always populated for known pages (schema-merged on
 * the backend), so callers can read `page.sections.hero.title`
 * without null guards. Custom pages instead populate `blocks`.
 */
export interface PageContent {
  slug: string;
  kind: 'fixed' | 'custom';
  title: string;
  routePath: string;
  sections: Record<string, Record<string, unknown>>;
  // Bangla variant — same shape, overlaid over `sections` when lang=bn.
  sectionsBn?: Record<string, Record<string, unknown>>;
  blocks: Array<{ _id?: string; type: string; data: Record<string, unknown> }>;
  seo: {
    title: string;
    description: string;
    keywords: string;
    ogImageUrl: string;
    customJsonLd?: string;
  };
  updatedAt: string | null;
}

export interface FacetResponse {
  total: number;
  inStock: number;
  outOfStock: number;
  priceMin: number;
  priceMax: number;
  categories: FacetCategory[];
  tags: FacetTag[];
  attributes: FacetAttribute[];
}
