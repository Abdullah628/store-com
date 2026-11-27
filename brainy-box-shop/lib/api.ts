import { headers } from 'next/headers';
import type {
  TenantInfo,
  Product,
  ProductDetail,
  Category,
  ProductListResponse,
  CategoryDetailResponse,
  SearchResponse,
  SitemapResponse,
  FacetResponse,
  ProductReviewsResponse,
  VideoReviewsResponse,
  BlogPost,
  BlogListResponse,
  BlogCategoryListResponse,
  PolicyPage,
  PolicyListResponse,
  AgePackagesResponse,
  AgeParentsResponse,
  PageContent,
} from './types';

/**
 * Server-side fetcher for the BrainyBox public storefront API.
 *
 * Tenancy: every backend endpoint reads `req.hostCompany` set by the
 * `resolveTenantFromHost` middleware. For that to work, we must forward
 * the original Host header (or the X-Tenant-Slug fallback) on every
 * call. We do this automatically here so callers don't have to.
 *
 * Caching: Next.js' fetch wraps caching automatically. Per route we
 * configure `next.revalidate` to control how often the data is
 * re-fetched in the background. The TTLs match the backend's own
 * cache TTLs roughly — backend serves stale-while-revalidate inside
 * `cacheable()`, we sit one more layer of stale-while-revalidate on
 * top via ISR.
 *
 * Errors: a non-2xx response throws. App routes catch via Next's
 * error.tsx files (or fall through to a notFound() shape).
 */

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:4000/api';

// Forward the headers the backend's tenant middleware reads. In
// production Nginx makes the API call same-origin so Host is correct
// automatically; in dev the rewrite to :4000 strips the original
// Host so we also send X-Tenant-Slug as a belt-and-braces fallback.
async function tenantHeaders(): Promise<HeadersInit> {
  const h = await headers();
  const host = h.get('host') || '';
  const out: Record<string, string> = {
    'X-Forwarded-Host': host,
  };
  // Pull the same slug the storefront resolves locally so the backend
  // sees a matching X-Tenant-Slug even when the API host differs.
  const { extractSlug } = await import('./tenant');
  const slug = extractSlug(host);
  if (slug) out['X-Tenant-Slug'] = slug;
  return out;
}

// In development we DON'T want the Next.js data cache — it makes edits
// look like they "flash then revert" (ISR serves stale, revalidates in
// the background, then re-serves cache). `no-store` fetches fresh every
// request so changes show immediately. Production keeps the revalidate
// windows for speed + backend protection.
const IS_DEV = process.env.NODE_ENV === 'development';

async function get<T>(
  path: string,
  opts: { revalidate?: number; tags?: string[] } = {},
): Promise<T> {
  const url = `${BACKEND_URL}${path}`;
  const headers = await tenantHeaders();
  const res = await fetch(url, {
    headers,
    cache: IS_DEV ? 'no-store' : undefined,
    next: IS_DEV
      ? undefined
      : {
          revalidate: opts.revalidate ?? 60,
          tags: opts.tags,
        },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(res.status, text || res.statusText, path);
  }
  return (await res.json()) as T;
}

export class ApiError extends Error {
  constructor(public status: number, public body: string, public path: string) {
    super(`API ${status} ${path}: ${body.slice(0, 200)}`);
    this.name = 'ApiError';
  }
}

// ─── Public API surface ────────────────────────────────────────────

export async function getTenantInfo(): Promise<TenantInfo> {
  return get<TenantInfo>('/public/storefront/info', {
    revalidate: 300,
    tags: ['tenant-info'],
  });
}

export async function listProducts(params: {
  category?: string;
  categories?: string[];
  tag?: string;
  tags?: string[];
  attributes?: Record<string, string[]>;
  inStock?: boolean;
  minPrice?: number;
  maxPrice?: number;
  sort?:
    | 'best-selling'
    | 'price-asc'
    | 'price-desc'
    | 'name-asc'
    | 'rating-desc'
    | 'date-desc';
  page?: number;
  perPage?: number;
} = {}): Promise<ProductListResponse> {
  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.categories?.length) qs.set('categories', params.categories.join(','));
  if (params.tag) qs.set('tag', params.tag);
  if (params.tags?.length) qs.set('tags', params.tags.join(','));
  if (params.attributes) {
    for (const [slug, values] of Object.entries(params.attributes)) {
      if (values.length) qs.set(`attr_${slug}`, values.join(','));
    }
  }
  if (params.inStock != null) qs.set('inStock', String(params.inStock));
  if (params.minPrice != null) qs.set('minPrice', String(params.minPrice));
  if (params.maxPrice != null) qs.set('maxPrice', String(params.maxPrice));
  if (params.sort) qs.set('sort', params.sort);
  if (params.page) qs.set('page', String(params.page));
  if (params.perPage) qs.set('perPage', String(params.perPage));
  const query = qs.toString();
  return get<ProductListResponse>(
    `/public/storefront/products${query ? `?${query}` : ''}`,
    // A minute, not five: a merchant who adds a product / category /
    // colour shouldn't have to wait for a long ISR window to see it in
    // the shop. The backend also pings /revalidate on every catalogue
    // write, which makes it instant when REVALIDATE_SECRET is set.
    { revalidate: 60, tags: ['products'] },
  );
}

// An empty facet set — used as the graceful fallback when the facets
// endpoint is unavailable. Better to render the shop with an empty filter
// sidebar than to 500 the whole page over a non-essential sidebar.
const EMPTY_FACETS: FacetResponse = {
  total: 0,
  inStock: 0,
  outOfStock: 0,
  priceMin: 0,
  priceMax: 0,
  categories: [],
  tags: [],
  attributes: [],
};

export async function getFacets(): Promise<FacetResponse> {
  // Facets drive the filter sidebar only — they are NOT required to render
  // the product grid. If the endpoint errors (502 / timeout / backend
  // hiccup) we degrade to an empty sidebar instead of throwing a
  // server-side exception that takes down the entire shop page. This is
  // what caused the intermittent "Application error" on /shop.
  return get<FacetResponse>('/public/storefront/facets', {
    revalidate: 60,
    tags: ['products', 'facets'],
  }).catch((err) => {
    console.error('[getFacets] falling back to empty facets:', err);
    return EMPTY_FACETS;
  });
}

// Best-selling products this month (dashboard parity), for the home
// hero showcase. Short revalidate so the ranking tracks fresh sales.
export async function getTopSellingProducts(
  limit = 6,
): Promise<{ items: Product[] }> {
  return get<{ items: Product[] }>(
    `/public/storefront/top-selling?limit=${limit}`,
    { revalidate: 600, tags: ['products', 'top-selling'] },
  );
}

// Resolves the merchant-configured home product showcase (source can
// be best-selling / most-stock / top-rated / newest / hand-picked).
export async function getShowcaseProducts(params: {
  source?: string;
  limit?: number;
  ids?: (number | string)[];
} = {}): Promise<{ items: Product[] }> {
  const qs = new URLSearchParams();
  if (params.source) qs.set('source', params.source);
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.ids?.length) qs.set('ids', params.ids.join(','));
  return get<{ items: Product[] }>(
    `/public/storefront/showcase?${qs.toString()}`,
    { revalidate: 600, tags: ['products', 'showcase'] },
  );
}

export async function getProductBySlug(slug: string): Promise<ProductDetail | null> {
  try {
    return await get<ProductDetail>(`/public/storefront/products/${encodeURIComponent(slug)}`, {
      revalidate: 60,
      tags: ['products', `product:${slug}`],
    });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function listCategories(): Promise<{ items: Category[] }> {
  return get<{ items: Category[] }>(`/public/storefront/categories`, {
    revalidate: 60,
    tags: ['categories'],
  });
}

export async function getCategoryBySlug(
  slug: string,
  params: { sort?: string; page?: number; perPage?: number } = {},
): Promise<CategoryDetailResponse | null> {
  const qs = new URLSearchParams();
  if (params.sort) qs.set('sort', params.sort);
  if (params.page) qs.set('page', String(params.page));
  if (params.perPage) qs.set('perPage', String(params.perPage));
  const query = qs.toString();
  try {
    return await get<CategoryDetailResponse>(
      `/public/storefront/categories/${encodeURIComponent(slug)}${query ? `?${query}` : ''}`,
      { revalidate: 60, tags: ['categories', `category:${slug}`] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function searchProducts(
  q: string,
  params: { page?: number; perPage?: number } = {},
): Promise<SearchResponse> {
  const qs = new URLSearchParams({ q });
  if (params.page) qs.set('page', String(params.page));
  if (params.perPage) qs.set('perPage', String(params.perPage));
  // No revalidate — search results are user-input-driven; cache at the
  // edge per query would just bloat the cache for low repeat value.
  return get<SearchResponse>(`/public/storefront/search?${qs.toString()}`, {
    revalidate: 0,
  });
}

export async function getSitemapData(): Promise<SitemapResponse> {
  return get<SitemapResponse>('/public/storefront/sitemap', {
    revalidate: 3600,
    tags: ['sitemap'],
  });
}

// ─── Reviews ──────────────────────────────────────────────────────

export async function getProductReviews(
  slug: string,
): Promise<ProductReviewsResponse> {
  return get<ProductReviewsResponse>(
    `/public/storefront/products/${encodeURIComponent(slug)}/reviews`,
    { revalidate: 120, tags: ['reviews', `reviews:${slug}`] },
  );
}

export async function getProductVideoReviews(
  slug: string,
): Promise<VideoReviewsResponse> {
  return get<VideoReviewsResponse>(
    `/public/storefront/products/${encodeURIComponent(slug)}/video-reviews`,
    { revalidate: 120, tags: ['video-reviews', `video-reviews:${slug}`] },
  );
}

// postProductReview lives in lib/clientApi.ts — it's the only one of
// these helpers called from a 'use client' component, and importing
// it from this server-only module would pull next/headers into the
// client bundle.

// ─── Blog ────────────────────────────────────────────────────────

export async function listBlogPosts(params: {
  category?: string;
  page?: number;
  perPage?: number;
} = {}): Promise<BlogListResponse> {
  const qs = new URLSearchParams();
  if (params.category) qs.set('category', params.category);
  if (params.page) qs.set('page', String(params.page));
  if (params.perPage) qs.set('perPage', String(params.perPage));
  const query = qs.toString();
  return get<BlogListResponse>(
    `/public/storefront/blog${query ? `?${query}` : ''}`,
    { revalidate: 300, tags: ['blog'] },
  );
}

export async function listBlogCategories(): Promise<BlogCategoryListResponse> {
  return get<BlogCategoryListResponse>('/public/storefront/blog/categories', {
    revalidate: 600,
    tags: ['blog', 'blog-categories'],
  });
}

export async function getBlogPostBySlug(
  slug: string,
): Promise<BlogPost | null> {
  try {
    return await get<BlogPost>(
      `/public/storefront/blog/${encodeURIComponent(slug)}`,
      { revalidate: 300, tags: ['blog', `blog:${slug}`] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

// ─── Policies ────────────────────────────────────────────────────

export async function getPolicyBySlug(slug: string): Promise<PolicyPage | null> {
  try {
    return await get<PolicyPage>(
      `/public/storefront/policies/${encodeURIComponent(slug)}`,
      { revalidate: 600, tags: ['policy', `policy:${slug}`] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export async function listPolicies(): Promise<PolicyListResponse> {
  return get<PolicyListResponse>('/public/storefront/policies', {
    revalidate: 600,
    tags: ['policy'],
  });
}

// ─── Shop By Age ────────────────────────────────────────────────

export async function listAgeParents(): Promise<AgeParentsResponse> {
  return get<AgeParentsResponse>('/public/storefront/shop-by-age', {
    revalidate: 600,
    tags: ['age-parents'],
  });
}

export async function getAgePackages(
  yearSlug: string,
): Promise<AgePackagesResponse | null> {
  try {
    return await get<AgePackagesResponse>(
      `/public/storefront/shop-by-age/${encodeURIComponent(yearSlug)}`,
      { revalidate: 300, tags: ['age-packages', `age:${yearSlug}`] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Fetch the editable content for a known or custom page. Returns
 * null on 404 so callers can fall back to their built-in copy
 * (which is what every storefront page does — see helpers/section).
 */
export async function getPageContent(
  slug: string,
): Promise<PageContent | null> {
  try {
    return await get<PageContent>(
      `/public/storefront/pages/${encodeURIComponent(slug)}`,
      { revalidate: 60, tags: ['page-content', `page:${slug}`] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}
