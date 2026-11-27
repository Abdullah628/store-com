import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { ProductSeo } from '../models/productSeo.model.js';
import { ProductVideoReview } from '../models/productVideoReview.model.js';
import { ContactMessage } from '../models/contactMessage.model.js';
import { Policy } from '../models/policy.model.js';
import { PageContent } from '../models/pageContent.model.js';
import { upsertCart } from '../services/cart.service.js';
import { Customer } from '../models/customer.model.js';
import { selectCampaignForVisitor } from '../services/popupCampaign.service.js';
import { mergeSectionsWithSchema, getPageSchema } from '../services/pageSchema.registry.js';
import { absoluteAssetUrl } from '../services/templateVars.js';

// Google requires a STABLE favicon URL across crawls — a `?v=timestamp`
// cache-buster (still present on any faviconUrl stored before uploads
// stopped appending one — see companies.controller.js's uploadBranding)
// changes on every re-upload and can make Google's favicon cache lag or
// never refresh. Strip it here, at the one chokepoint every storefront
// response for faviconUrl passes through, so already-stored stale values
// self-heal without needing a DB migration or a forced re-upload.
function stableFaviconUrl(url) {
  const abs = absoluteAssetUrl(url);
  return abs ? abs.split('?')[0] : abs;
}

// A favicon.ico is auto-generated alongside every uploaded favicon (see
// companies.controller.js's uploadBranding → generateFaviconIco) as a
// classic-format fallback for maximum legacy/crawler compatibility.
// Only advertise it when the file genuinely exists on disk — a company
// whose favicon was uploaded before ICO generation existed, or whose
// generation failed (corrupt image, etc), simply won't have one yet.
function faviconIcoUrl(companyId, faviconUrl) {
  if (!faviconUrl) return '';
  const icoPath = path.join(
    process.cwd(),
    'uploads',
    'branding',
    String(companyId),
    'favicon.ico',
  );
  if (!fs.existsSync(icoPath)) return '';
  return stableFaviconUrl(`/api/uploads/branding/${companyId}/favicon.ico`);
}

// Raster icon generated from the merchant's favicon (see
// appleTouchIcon.service). Only advertised when it genuinely exists —
// a company whose favicon predates this, or whose generation failed,
// gets NO apple-touch-icon tag, which is strictly better than pointing
// the tag at their logo (the old behaviour, and the reason Chrome
// showed a logo where the favicon belonged).
function appleTouchIconUrl(companyId, faviconUrl) {
  if (!faviconUrl) return '';
  const iconPath = path.join(
    process.cwd(),
    'uploads',
    'branding',
    String(companyId),
    'apple-touch-icon.png',
  );
  if (!fs.existsSync(iconPath)) return '';
  return stableFaviconUrl(`/api/uploads/branding/${companyId}/apple-touch-icon.png`);
}

// Recursively rewrite any locally-uploaded asset path (`/api/uploads/...`)
// in a page's sections to an ABSOLUTE URL on the API host, so the
// storefront (next/image) can load them without a same-origin /api proxy.
// Leaves external/absolute URLs untouched.
function absolutizeUploads(value) {
  if (typeof value === 'string') {
    return value.startsWith('/api/uploads/') ? absoluteAssetUrl(value) : value;
  }
  if (Array.isArray(value)) return value.map(absolutizeUploads);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = absolutizeUploads(v);
    return out;
  }
  return value;
}
import {
  listPublishedPosts,
  getPublishedPostBySlug,
  listPostCategories,
  listPostSlugsForSitemap as listBlogPostSlugsForSitemap,
  listApprovedCommentsForPost,
  submitComment,
  incrementView,
  incrementImpressions,
  reactToPost,
} from '../services/storefrontBlog.service.js';
import { BlogPost } from '../models/blogPost.model.js';
import { runWithTenant } from '../utils/tenantContext.js';
import {
  listProducts,
  getProductBySlug,
  getProductVariations,
  listCategories,
  getCategoryBySlug,
  listProductsInCategory,
  searchProducts,
  listProductSlugsForSitemap,
  listCategorySlugsForSitemap,
  getFacets,
  slugifyForFacet,
  listReviewsForProduct,
  getReviewSummary,
  submitProductReview,
  listAgePackagesForYear,
  listAgeParents,
  listTopSellingProducts,
  getMonthlySalesQty,
  decorateSalesBadges,
  resolveShowcaseProducts,
} from '../services/storefrontProduct.service.js';
import { requestRestockNotification } from '../services/restockNotify.service.js';
import {
  recordView as recordProductView,
  toggleReaction as toggleProductReaction,
  getEngagementForVisitor as getProductEngagementForVisitor,
  recordImpressions as recordProductImpressions,
} from '../services/productEngagement.service.js';
import {
  getPublicOrderByToken,
  getPublicOrdersByTokens,
} from '../services/publicOrderLookup.service.js';
import { logger } from '../utils/logger.js';

// All endpoints here run AFTER `resolveTenantFromHost` so `req.hostCompany`
// is the source of truth for the active tenant. They run BEFORE
// `requireAuth` so storefront visitors can hit them without a JWT.
//
// Each handler:
//   1. Loads the full Mongoose company doc (req.hostCompany is .lean)
//      so we can call `decryptCreds()` to talk to WC.
//   2. Refuses when `storefrontEnabled` is false — a half-set-up
//      tenant shouldn't accidentally leak product data on Google.
//   3. Runs the actual work inside `runWithTenant` so woo.service can
//      pick up the right credentials via AsyncLocalStorage.

async function withTenantCompany(req, res, work) {
  const lean = req.hostCompany;
  if (!lean) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  if (!mongoose.isValidObjectId(lean._id)) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  const company = await Company.findById(lean._id);
  if (!company || !company.isActive) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  if (company.storefrontEnabled !== true) {
    // Distinguish from "404 unknown tenant" so the Next.js layer can
    // render a friendly "coming soon" page instead of a real 404.
    return res.status(403).json({ error: 'Storefront not published yet.' });
  }
  return runWithTenant(
    { company, companyId: String(company._id) },
    () => work(company),
  );
}

// Slim helper that paginates an in-memory list. Pagination on the
// server matters for SEO (Next.js renders ONE page at a time) and
// for response size; the cached full list lives in memory.
function paginate(items, page, perPage) {
  const total = items.length;
  const safePage = Math.max(1, Number(page) || 1);
  const safePer = Math.min(Math.max(1, Number(perPage) || 24), 100);
  const start = (safePage - 1) * safePer;
  const pageItems = items.slice(start, start + safePer);
  return {
    items: pageItems,
    pagination: {
      page: safePage,
      perPage: safePer,
      total,
      totalPages: Math.max(1, Math.ceil(total / safePer)),
    },
  };
}

// ─── /info ────────────────────────────────────────────────────────
// Tenant identity + brand + storefront content. Called by the Next.js
// root layout to populate <title>, favicon, header, footer, and the
// Organization JSON-LD block. Stays small so the layout cost is low.
// The popup shows the OFFER'S VALUE (type/value) up front, before the
// shopper submits anything — the coupon CODE itself stays personal, only
// issued via captureLead() once they actually give their email/phone. No
// leak: this response only ever carries type/value, never a code.
//
// "Registered" (server-side) = holds a valid customer-session cookie that
// resolves to a live Customer — set by captureLead() and, as of the
// publicOrders.controller.js change, also by completing a real order.
// Picks at most ONE campaign (see popupCampaign.service.js's
// selectCampaignForVisitor for the priority/audience selection rules).
async function buildLeadCapturePopupInfo(company, customerSession) {
  const masterEnabled = !!company.leadCapturePopup?.enabled;
  if (!masterEnabled) {
    return { enabled: false };
  }

  let visitorCustomer = null;
  if (customerSession?.customerId && String(customerSession.companyId) === String(company._id)) {
    visitorCustomer = await Customer.findOne({
      _id: customerSession.customerId,
      companyId: company._id,
      isDeleted: { $ne: true },
    }).lean();
  }

  const campaign = await selectCampaignForVisitor(company._id, {
    customer: visitorCustomer,
    isRegistered: !!visitorCustomer,
  });
  if (!campaign) return { enabled: false };

  const coupon = campaign.couponId;
  return {
    enabled: true,
    campaignId: String(campaign._id),
    headline: campaign.headline || '',
    subheadline: campaign.subheadline || '',
    buttonLabel: campaign.buttonLabel || '',
    successMessage: campaign.successMessage || '',
    successNote: campaign.successNote || '',
    continueLabel: campaign.continueLabel || '',
    offer: coupon ? { type: coupon.type, value: coupon.value } : null,
    trigger: {
      mode: campaign.trigger?.mode || 'add_to_cart',
      delaySeconds: campaign.trigger?.delaySeconds || 8,
    },
  };
}

export const getStorefrontInfo = asyncHandler(async (req, res) => {
  const lean = req.hostCompany;
  if (!lean) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  // Re-read the full doc so we get the storefront* fields (the lean
  // copy from middleware was fetched with no projection but we want
  // the freshest snapshot).
  const company = await Company.findById(lean._id);
  if (!company || !company.isActive) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  // Plain-object copy of the SEO defaults (see the `seo:` block below for
  // why this MUST NOT be a live subdocument).
  const seoDefaults =
    company.storefrontSeo?.toObject?.() ||
    (company.storefrontSeo && typeof company.storefrontSeo === 'object'
      ? { ...company.storefrontSeo }
      : {});

  if (company.storefrontEnabled !== true) {
    return res.json({
      published: false,
      // Still send enough branding so a "coming soon" page can be
      // themed correctly while the merchant finishes setup.
      name: company.name,
      // Absolute URLs (served from the API host) so they load on the
      // storefront origin without relying on an /api proxy there.
      logoUrl: absoluteAssetUrl(company.logoUrl),
      faviconUrl: stableFaviconUrl(company.faviconUrl),
      faviconIcoUrl: faviconIcoUrl(company._id, company.faviconUrl),
      appleTouchIconUrl: appleTouchIconUrl(company._id, company.faviconUrl),
    });
  }
  res.json({
    published: true,
    id: String(company._id),
    name: company.name,
    slug: company.slug,
    logoUrl: absoluteAssetUrl(company.logoUrl),
    faviconUrl: stableFaviconUrl(company.faviconUrl),
    faviconIcoUrl: faviconIcoUrl(company._id, company.faviconUrl),
    appleTouchIconUrl: appleTouchIconUrl(company._id, company.faviconUrl),
    tagline: company.storefrontTagline || '',
    heroBannerUrl: absoluteAssetUrl(company.storefrontHeroBannerUrl),
    aboutContent: company.storefrontAboutContent || '',
    contact: {
      email: company.storefrontContactEmail || '',
      phone: company.storefrontContactPhone || '',
      address: company.storefrontContactAddress || '',
    },
    storeAddress: company.storeAddress || '',
    storePhone: company.storePhone || '',
    social: company.storefrontSocial || {},
    seo: {
      // .toObject() FIRST — spreading a Mongoose subdocument copies its
      // internals ($__, _doc, $__parent) instead of its data, and
      // `$__parent` is the entire Company document. That put ~44 KB of
      // private config (the follow-up email templates, SMTP host/user,
      // courier + WordPress usernames, internal alert address) into this
      // PUBLIC response, and from there into the HTML of every
      // storefront page.
      ...seoDefaults,
      // An uploaded OG image is a relative /api/uploads path — social
      // crawlers (Facebook/WhatsApp/Twitter) need an absolute URL.
      ogImageUrl: absoluteAssetUrl(seoDefaults.ogImageUrl || ''),
    },
    tracking: {
      // Fall back to the legacy storefrontSeo.googleTagManagerId for
      // companies that set it before Tracking & Analytics became its own
      // tab — keeps their GTM script working without a manual re-save.
      googleTagManagerId:
        company.storefrontTracking?.googleTagManagerId ||
        company.storefrontSeo?.googleTagManagerId ||
        '',
      metaPixelId: company.storefrontTracking?.metaPixelId || '',
      tiktokPixelId: company.storefrontTracking?.tiktokPixelId || '',
      events: company.storefrontTracking?.events || {},
      consent: company.storefrontTracking?.consent || {},
      enhancedConversions: !!company.storefrontTracking?.enhancedConversions,
    },
    defaultLocale: company.storefrontDefaultLocale || 'bn',
    theme: company.storefrontTheme || {},
    // Delivery rates so the checkout shows the same charge the backend will
    // apply (Inside Dhaka vs Outside Dhaka). Falls back to the defaults.
    shipping: {
      insideDhaka:
        typeof company.shippingInsideDhaka === 'number'
          ? company.shippingInsideDhaka
          : 80,
      outsideDhaka:
        typeof company.shippingOutsideDhaka === 'number'
          ? company.shippingOutsideDhaka
          : 120,
    },
    leadCapturePopup: await buildLeadCapturePopupInfo(company, req.customerSession),
  });
});

// Parses comma-separated values from a query param into a clean
// Set of slugs. Empty string → empty Set. Used for multi-select
// filters (category, tag, attribute values).
function parseSlugSet(raw) {
  if (!raw) return new Set();
  return new Set(
    String(raw)
      .split(',')
      .map((s) => slugifyForFacet(s))
      .filter(Boolean),
  );
}

// Extract attribute filters from query strings of the shape
//   attr_age=04-06-months,07-09-months
//   attr_challenges=screen-free-play
// Returns a Map<attrSlug, Set<valueSlug>>.
function parseAttributeFilters(query) {
  const filters = new Map();
  for (const [key, value] of Object.entries(query)) {
    if (!key.startsWith('attr_')) continue;
    const attrSlug = key.slice(5).toLowerCase();
    if (!attrSlug) continue;
    const values = parseSlugSet(value);
    if (values.size > 0) filters.set(attrSlug, values);
  }
  return filters;
}

// ─── /products ────────────────────────────────────────────────────
export const listStorefrontProducts = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const {
      category,
      categories,
      tag,
      tags,
      minPrice,
      maxPrice,
      page,
      perPage,
      sort,
      inStock,
    } = req.query;
    // Tag hot (this month) + best-seller (lifetime) across the whole
    // catalogue BEFORE filtering, so a product keeps its badge regardless
    // of the active filters / page.
    // listProducts() already decorates Hot / Best Seller badges.
    let products = await listProducts();

    // Categories — support both `category=foo` (single, back-compat)
    // and `categories=foo,bar,baz` (multi-select from the sidebar).
    const categorySlugs = parseSlugSet(categories || category);
    if (categorySlugs.size > 0) {
      products = products.filter((p) =>
        p.categories.some((c) => categorySlugs.has(c.slug)),
      );
    }

    const tagSlugs = parseSlugSet(tags || tag);
    if (tagSlugs.size > 0) {
      products = products.filter((p) =>
        p.tags.some((t) => tagSlugs.has(t.slug)),
      );
    }

    // Multi-attribute filtering — every passed attr_<slug> narrows the
    // result (AND across attributes, OR within values).
    const attrFilters = parseAttributeFilters(req.query);
    if (attrFilters.size > 0) {
      products = products.filter((p) => {
        for (const [attrSlug, wanted] of attrFilters) {
          const attr = p.attributes.find(
            (a) => slugifyForFacet(a.name) === attrSlug,
          );
          if (!attr) return false;
          const hasMatch = attr.options.some((opt) =>
            wanted.has(slugifyForFacet(opt)),
          );
          if (!hasMatch) return false;
        }
        return true;
      });
    }

    if (inStock === 'true') {
      products = products.filter((p) => p.stockStatus === 'instock');
    } else if (inStock === 'false') {
      products = products.filter((p) => p.stockStatus !== 'instock');
    }

    if (minPrice) {
      const min = Number(minPrice);
      if (Number.isFinite(min)) {
        products = products.filter((p) => Number(p.price) >= min);
      }
    }
    if (maxPrice) {
      const max = Number(maxPrice);
      if (Number.isFinite(max)) {
        products = products.filter((p) => Number(p.price) <= max);
      }
    }
    // Sort options.
    switch (sort) {
      case 'best-selling': {
        // Rank by units sold THIS month (most-sold first). Products with
        // no sales this month fall after, ordered by rating then name.
        const qty = await getMonthlySalesQty();
        products.sort((a, b) => {
          const qa = qty[a.id] || 0;
          const qb = qty[b.id] || 0;
          if (qb !== qa) return qb - qa;
          const ra = Number(a.averageRating) || 0;
          const rb = Number(b.averageRating) || 0;
          if (rb !== ra) return rb - ra;
          return String(a.name).localeCompare(String(b.name));
        });
        break;
      }
      case 'price-asc':
        products.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case 'price-desc':
        products.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case 'name-asc':
        products.sort((a, b) =>
          String(a.name).localeCompare(String(b.name)),
        );
        break;
      case 'rating-desc':
        products.sort(
          (a, b) =>
            Number(b.averageRating || 0) - Number(a.averageRating || 0),
        );
        break;
      case 'date-desc': {
        // Newest first, by creation date. WC already returns roughly this
        // order, but sort explicitly so the "latest products" surfaces
        // (used by the shop's Recently-Viewed fallback pool) are exact.
        products.sort(
          (a, b) =>
            new Date(b.dateCreated || 0).getTime() -
            new Date(a.dateCreated || 0).getTime(),
        );
        break;
      }
      default:
        break; // newest first (already in that order from WC)
    }
    res.json(paginate(products, page, perPage));
  });
});

// ─── /top-selling ────────────────────────────────────────────────
// Best-selling products by units sold this calendar month (same
// computation as the portal dashboard's "Top Selling Products"),
// resolved to browsable storefront products for the home hero
// showcase. Falls back to top-rated for new stores with no sales.
export const getStorefrontTopSelling = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 6), 12);
    const items = await listTopSellingProducts({ limit });
    res.json({ items });
  });
});

// ─── /cart/sync ───────────────────────────────────────────────────
// Debounced sync of the storefront's client-side cart (storefront/
// lib/cart.tsx), keyed by the same anonymous visitor id used for view/
// impression beacons. Powers the portal's Carts page — best-effort, fires
// on every cart mutation, never blocks the shopper's UI on its result.
export const syncStorefrontCart = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const { sessionId, lines, identity } = req.body || {};
    if (!sessionId) return res.status(400).json({ error: 'sessionId is required.' });
    await upsertCart(company._id, { sessionId, lines, identity });
    res.json({ ok: true });
  });
});

// ─── /products/:slug/notify-restock ──────────────────────────────
// Guest asks to be emailed when an out-of-stock product is restocked.
export const notifyStorefrontRestock = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const slug = String(req.params.slug || '');
    const email = String(req.body?.email || '');
    const product = await getProductBySlug(slug);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    await requestRestockNotification({ company, product, email });
    res.json({
      ok: true,
      message: "You're on the list — we'll email you when it's back.",
    });
  });
});

// ─── /products/:slug/view ────────────────────────────────────────
// Records one "view" for a product, deduped per visitor. Returns the
// authoritative { views, reactions, reacted } so the client can correct
// any ISR-stale seed numbers.
export const viewStorefrontProduct = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const product = await getProductBySlug(String(req.params.slug || ''));
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    const out = await recordProductView({
      companyId: company._id,
      productId: product.id,
      visitorId: req.body?.visitorId,
      productSlug: product.slug,
    });
    res.json(out);
  });
});

// ─── /products/impressions ───────────────────────────────────────
// Count card impressions for a batch of products shown in a list. Body:
// { productIds: number[] }. Fire-and-forget; no visitor id (not deduped).
export const impressStorefrontProducts = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const out = await recordProductImpressions({
      companyId: company._id,
      productIds: req.body?.productIds,
    });
    res.json(out);
  });
});

// ─── /products/:slug/react ───────────────────────────────────────
// Toggles the visitor's heart reaction. Body `{ react: true|false }` sets
// the direction explicitly; omit to flip. Returns { views, reactions, reacted }.
export const reactStorefrontProduct = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const product = await getProductBySlug(String(req.params.slug || ''));
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    const react =
      typeof req.body?.react === 'boolean' ? req.body.react : undefined;
    const out = await toggleProductReaction({
      companyId: company._id,
      productId: product.id,
      visitorId: req.body?.visitorId,
      react,
      productSlug: product.slug,
    });
    res.json(out);
  });
});

// ─── /products/:slug/stats ───────────────────────────────────────
// Read-only counts + whether this visitor already reacted (visitorId is
// passed as a query param so the GET stays cacheable-free but personalised).
export const getStorefrontProductStats = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const product = await getProductBySlug(String(req.params.slug || ''));
    if (!product) return res.status(404).json({ error: 'Product not found.' });
    const out = await getProductEngagementForVisitor({
      companyId: company._id,
      productId: product.id,
      visitorId: req.query?.visitorId,
    });
    res.json(out);
  });
});

// ─── /order/:token ───────────────────────────────────────────────
// Customer-safe order lookup for the storefront "My Account" page. Keyed
// only by the token the shopper received at checkout (stored locally in
// their browser), so it never exposes other customers' orders.
export const getStorefrontOrderByToken = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const order = await getPublicOrderByToken(company._id, req.params.token);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    res.json(order);
  });
});

// ─── /orders (batch) ─────────────────────────────────────────────
// POST { tokens: [...] } → the found orders. The account page holds a local
// list of tokens from this browser's checkouts and asks for their latest
// status in one round trip.
export const getStorefrontOrdersByTokens = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const items = await getPublicOrdersByTokens(company._id, req.body?.tokens);
    res.json({ items });
  });
});

// ─── /showcase ───────────────────────────────────────────────────
// Resolves the merchant-configured home product showcase (hero +
// carousel) into an ordered product list. Query params mirror the
// stored page config: source, limit, ids (comma-separated).
export const getStorefrontShowcase = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const source = String(req.query.source || 'best-selling');
    const limit = req.query.limit;
    const ids = String(req.query.ids || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter(Boolean);
    // resolveShowcaseProducts builds on listProducts(), which already
    // decorates the Hot / Best Seller flags — so home cards match the shop.
    const items = await resolveShowcaseProducts({ source, limit, ids });
    res.json({ items });
  });
});

// ─── /facets ──────────────────────────────────────────────────────
// Shop page sidebar data. Snapshot of categories, tags, attributes
// (e.g. Age, Challenges) and the price range, all derived from the
// cached product list — basically free after the first request.
export const getStorefrontFacets = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const facets = await getFacets();
    res.json(facets);
  });
});

// Build the merged SEO object for a product. Per-product overrides
// take precedence; tenant defaults (storefrontSeo on the company) fill
// in gaps. We always emit a fully-shaped object so the Next.js side
// can blindly use it — no branching in metadata builders.
function mergeProductSeo({ product, override, company }) {
  const td = company.storefrontSeo || {};
  // Cascade keywords: per-product first, then tenant defaults.
  // Dedupe in insertion order, trim each token.
  const cascadeKeywords = (() => {
    const all = `${override?.keywords || ''},${td.keywords || ''}`;
    const seen = new Set();
    const out = [];
    for (const raw of all.split(',')) {
      const k = raw.trim();
      if (!k) continue;
      const key = k.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(k);
    }
    return out.join(', ');
  })();

  // Auto-generate the title / description if the merchant hasn't set
  // one. Format follows what high-ranking BD ecom stores use:
  //   "<Product name> – Best Price in BD | <Tenant name>"
  const autoTitle = `${product.name} | ${td.brand || company.name}`;
  const autoDescription =
    (product.shortDescription || product.description || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160) ||
    `${product.name} from ${td.brand || company.name}. Shop online in Bangladesh with cash on delivery.`;

  return {
    title: override?.seoTitle || autoTitle,
    description: override?.seoDescription || autoDescription,
    focusKeyword: override?.focusKeyword || '',
    keywords: cascadeKeywords,
    ogImageUrl:
      override?.ogImageUrl || product.images[0]?.src || td.ogImageUrl || '',
    brand: override?.brand || td.brand || company.name,
    gtin: override?.gtin || '',
    mpn: override?.mpn || product.sku || '',
    googleProductCategory: override?.googleProductCategory || '',
    faqs: Array.isArray(override?.faqs) ? override.faqs : [],
    robots: override?.robots || 'index,follow',
    // Merchant's pasted custom JSON-LD — injected into the product
    // page's <head> alongside the auto-generated Product/FAQ markup.
    customJsonLd: override?.customJsonLd || '',
  };
}

export const getStorefrontProductBySlug = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const product = await getProductBySlug(req.params.slug);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    // Auto-include variations for variable products — the product page
    // needs them to render the picker, and skipping the round trip
    // makes the Next.js page render in one fetch.
    let variations = [];
    if (product.type === 'variable' && product.variationIds.length > 0) {
      try {
        variations = await getProductVariations(product.id);
      } catch (err) {
        logger.warn(`[storefront] variations fetch failed: ${err.message}`);
      }
    }

    // Per-product SEO override — fetched in the same tenant context.
    const override = await ProductSeo.findOne({
      companyId: company._id,
      wooProductId: product.id,
    }).lean();

    const seo = mergeProductSeo({ product, override, company });
    res.json({ ...product, variations, seo });
  });
});

// ─── /categories ──────────────────────────────────────────────────
export const listStorefrontCategories = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const cats = await listCategories();
    res.json({ items: cats });
  });
});

export const getStorefrontCategoryBySlug = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const category = await getCategoryBySlug(req.params.slug);
    if (!category) {
      return res.status(404).json({ error: 'Category not found.' });
    }
    const products = await listProductsInCategory(category.slug);
    // Apply sort + pagination same as list — keeps the Next.js page
    // logic consistent across list / category routes.
    const { page, perPage, sort } = req.query;
    switch (sort) {
      case 'price-asc':
        products.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
        break;
      case 'price-desc':
        products.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
        break;
      case 'name-asc':
        products.sort((a, b) =>
          String(a.name).localeCompare(String(b.name)),
        );
        break;
      default:
        break;
    }
    res.json({ category, ...paginate(products, page, perPage) });
  });
});

// ─── /search ──────────────────────────────────────────────────────
export const searchStorefront = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const q = (req.query.q || '').toString();
    if (!q.trim()) {
      return res.json({
        items: [],
        pagination: { page: 1, perPage: 24, total: 0, totalPages: 1 },
        query: '',
      });
    }
    const matches = await searchProducts(q);
    const { page, perPage } = req.query;
    res.json({ query: q, ...paginate(matches, page, perPage) });
  });
});

// ─── /search/suggest ────────────────────────────────────────────────
// Live-typing autocomplete for the topbar search box. Reuses the same
// relevance-ranked searchProducts() (exact phrase > exact word > prefix
// > substring > category/tag/description, with stock/rating tie-breaks)
// but caps the payload to a handful of results and a slim card shape
// so every keystroke round-trip stays fast.
export const suggestStorefront = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const q = (req.query.q || '').toString();
    if (!q.trim()) return res.json({ query: '', items: [] });
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 8), 20);
    const matches = await searchProducts(q);
    const items = matches.slice(0, limit).map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      price: p.price,
      regularPrice: p.regularPrice,
      salePrice: p.salePrice,
      onSale: p.onSale,
      stockStatus: p.stockStatus,
      stockQuantity: p.stockQuantity,
      image: p.images?.[0] ? { src: p.images[0].src, alt: p.images[0].alt } : null,
    }));
    res.json({ query: q, items, total: matches.length });
  });
});

// ─── /products/:slug/reviews ─────────────────────────────────────
// Reviews + rating summary. Fetched together so the storefront's
// Review tab renders in one round trip.
export const getStorefrontProductReviews = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const product = await getProductBySlug(req.params.slug);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const [reviews, summary] = await Promise.all([
      listReviewsForProduct(product.id),
      getReviewSummary(product.id),
    ]);
    res.json({ summary, items: reviews });
  });
});

// Submit a review. Body: { reviewer, email, rating, content }.
// We forward to WC — its moderation rule decides whether the review
// is auto-approved or pending. The storefront surfaces both cases
// with a friendly message.
export const postStorefrontProductReview = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const product = await getProductBySlug(req.params.slug);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const { reviewer, email, rating, content } = req.body || {};
    if (!reviewer || !email || !rating || !content) {
      return res
        .status(400)
        .json({ error: 'reviewer, email, rating and content are required.' });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email.' });
    }
    const r = Number(rating);
    if (!Number.isFinite(r) || r < 1 || r > 5) {
      return res.status(400).json({ error: 'Rating must be 1-5.' });
    }
    try {
      const wcReview = await submitProductReview({
        productId: product.id,
        reviewer: String(reviewer).trim().slice(0, 80),
        email: String(email).trim().toLowerCase().slice(0, 120),
        rating: r,
        content: String(content).trim().slice(0, 5000),
      });
      // WC returns status: 'approved' | 'hold' | 'spam' | 'trash'.
      // Surface a friendly outcome that tells the visitor whether
      // they'll see the review now or after moderation.
      const approved = wcReview.status === 'approved';
      res.status(201).json({
        approved,
        message: approved
          ? 'Thanks for your review!'
          : 'Thanks! Your review is awaiting moderation and will appear shortly.',
      });
    } catch (err) {
      logger.error(`[storefront] review submit failed: ${err.message}`);
      res.status(502).json({ error: 'Could not submit review. Please try again.' });
    }
  });
});

// ─── /products/:slug/video-reviews ───────────────────────────────
// Approved-only video feedbacks for the public Video Feedbacks tab.
// Sorted newest first so fresh content surfaces immediately.
export const getStorefrontProductVideoReviews = asyncHandler(
  async (req, res) => {
    await withTenantCompany(req, res, async (company) => {
      const product = await getProductBySlug(req.params.slug);
      if (!product) {
        return res.status(404).json({ error: 'Product not found.' });
      }
      const items = await ProductVideoReview.find({
        companyId: company._id,
        wooProductId: product.id,
        status: 'approved',
      })
        .sort({ createdAt: -1 })
        .limit(60)
        .lean();
      res.json({
        items: items.map((v) => ({
          id: String(v._id),
          title: v.title,
          reviewer: v.reviewer,
          videoUrl: v.videoUrl,
          posterUrl: v.posterUrl,
          durationSeconds: v.durationSeconds,
          rating: v.rating,
          createdAt: v.createdAt,
        })),
      });
    });
  },
);

// Submit a video feedback. Defaults to status:'pending' for any
// publicly-submitted video so the merchant moderates before the
// clip goes live on the storefront.
export const postStorefrontProductVideoReview = asyncHandler(
  async (req, res) => {
    await withTenantCompany(req, res, async (company) => {
      const product = await getProductBySlug(req.params.slug);
      if (!product) {
        return res.status(404).json({ error: 'Product not found.' });
      }
      const { title, reviewer, email, videoUrl, posterUrl, rating } =
        req.body || {};
      if (!reviewer || !email || !videoUrl) {
        return res
          .status(400)
          .json({ error: 'reviewer, email and videoUrl are required.' });
      }
      if (!/^https?:\/\//i.test(videoUrl)) {
        return res.status(400).json({ error: 'videoUrl must be an http(s) URL.' });
      }
      await ProductVideoReview.create({
        companyId: company._id,
        wooProductId: product.id,
        productSlug: product.slug,
        title: String(title || '').trim().slice(0, 120),
        reviewer: String(reviewer).trim().slice(0, 80),
        submitterEmail: String(email).trim().toLowerCase().slice(0, 120),
        videoUrl: String(videoUrl).trim().slice(0, 600),
        posterUrl: String(posterUrl || '').trim().slice(0, 600),
        rating: Math.max(0, Math.min(5, Number(rating) || 0)),
        status: 'pending',
      });
      res.status(201).json({
        approved: false,
        message: 'Thanks! Your video is awaiting moderation.',
      });
    });
  },
);

// ─── /blog ───────────────────────────────────────────────────────
// Public blog index. Filters by category if `category` query param is
// set. Paginated for SEO crawlability — older posts stay indexable.
export const listStorefrontBlogPosts = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const { category, page, perPage } = req.query;
    const data = await listPublishedPosts({
      companyId: company._id,
      category: category || undefined,
      page,
      perPage,
    });
    res.json(data);
  });
});

// Categories powering the blog index tab row.
export const listStorefrontBlogCategories = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const items = await listPostCategories({ companyId: company._id });
    res.json({ items });
  });
});

// Single post by slug. Bundles approved comments so the storefront
// renders the article + the comment list in one round trip.
export const getStorefrontBlogPostBySlug = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const post = await getPublishedPostBySlug({
      companyId: company._id,
      slug: req.params.slug,
    });
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const comments = await listApprovedCommentsForPost({
      companyId: company._id,
      postId: post.id,
    });
    res.json({ ...post, comments });
  });
});

// Public comment submission.
export const postStorefrontBlogComment = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const slug = req.params.slug;
    const post = await BlogPost.findOne({
      companyId: company._id,
      slug,
      status: 'published',
    })
      .select('_id')
      .lean();
    if (!post) return res.status(404).json({ error: 'Post not found.' });

    const { name, email, content } = req.body || {};
    if (!name || !email || !content) {
      return res
        .status(400)
        .json({ error: 'name, email and content are required.' });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email.' });
    }
    if (String(content).trim().length < 4) {
      return res.status(400).json({ error: 'Comment is too short.' });
    }

    await submitComment({
      companyId: company._id,
      postId: post._id,
      name,
      email,
      content,
      ipAddress:
        (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
        req.ip ||
        '',
      userAgent: req.headers['user-agent'] || '',
    });

    res.status(201).json({
      approved: false,
      message: 'Thanks! Your comment is awaiting moderation.',
    });
  });
});

// POST /api/public/storefront/blog/:slug/view
// Counts one article-detail open. Fired client-side on the post page.
export const viewStorefrontBlogPost = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const out = await incrementView({
      companyId: company._id,
      slug: req.params.slug,
      visitorId: req.body?.visitorId,
    });
    if (!out) return res.status(404).json({ error: 'Post not found.' });
    res.json(out);
  });
});

// POST /api/public/storefront/blog/impressions  { slugs: [] }
// Counts card impressions for the posts shown in a list.
export const impressStorefrontBlogPosts = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const out = await incrementImpressions({
      companyId: company._id,
      slugs: req.body?.slugs,
    });
    res.json(out);
  });
});

// POST /api/public/storefront/blog/:slug/react  { delta: 1 | -1 }
// Toggles a love reaction. Returns the new love count.
export const reactStorefrontBlogPost = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const out = await reactToPost({
      companyId: company._id,
      slug: req.params.slug,
      delta: req.body?.delta,
      visitorId: req.body?.visitorId,
    });
    if (!out) return res.status(404).json({ error: 'Post not found.' });
    res.json(out);
  });
});

// ─── /contact ────────────────────────────────────────────────────
// Public submission endpoint. Validates the payload, captures the
// requester's IP / UA for spam triage, persists with status='new'
// so the merchant sees it in the portal inbox.
export const postStorefrontContactMessage = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const { name, email, phone, orderNumber, country, message } =
      req.body || {};
    if (!name || !email || !message) {
      return res.status(400).json({
        error: 'name, email and message are required.',
      });
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email.' });
    }
    if (String(message).trim().length < 10) {
      return res
        .status(400)
        .json({ error: 'Message must be at least 10 characters.' });
    }

    await ContactMessage.create({
      companyId: company._id,
      name: String(name).trim().slice(0, 120),
      email: String(email).trim().toLowerCase().slice(0, 200),
      phone: String(phone || '').trim().slice(0, 40),
      orderNumber: String(orderNumber || '').trim().slice(0, 60),
      country: String(country || '').trim().slice(0, 8),
      message: String(message).trim().slice(0, 5000),
      status: 'new',
      ipAddress:
        (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() ||
        req.ip ||
        '',
      userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
    });

    res.status(201).json({
      ok: true,
      message: 'Thanks for reaching out — we will get back to you shortly.',
    });
  });
});

// ─── /pages/:slug ───────────────────────────────────────────────
// Storefront fetches the merged content for a known page (or a
// custom page) by slug. We always return a fully-populated
// `sections` object for known pages thanks to the schema merge,
// so the storefront page can read every field without null checks.
export const getStorefrontPageContent = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const slug = String(req.params.slug || '').toLowerCase();
    const schema = getPageSchema(slug);
    const doc = await PageContent.findOne({
      companyId: company._id,
      slug,
      status: 'published',
    }).lean();

    if (!schema && !doc) {
      return res.status(404).json({ error: 'Page not found.' });
    }

    // For known pages we always merge with the schema so missing
    // fields fall back to defaults. For custom pages we just
    // return whatever the merchant saved.
    const rawSections = schema
      ? mergeSectionsWithSchema(slug, doc?.sections)
      : doc?.sections || {};
    // Make uploaded image paths absolute so they render on the storefront.
    const sections = absolutizeUploads(rawSections);
    // Bangla variant (parallel map, same shape). Sent raw so the
    // storefront can merge it over English per-field for ?lang=bn.
    const sectionsBn = absolutizeUploads(doc?.sectionsBn || {});

    res.json({
      slug,
      kind: schema ? 'fixed' : 'custom',
      title: doc?.title || schema?.title || slug,
      routePath: doc?.routePath || schema?.routePath || '',
      sections,
      sectionsBn,
      blocks: absolutizeUploads(doc?.blocks || []),
      seo: {
        title: doc?.seo?.title || '',
        description: doc?.seo?.description || '',
        keywords: doc?.seo?.keywords || '',
        // Uploaded OG images are relative — make absolute for crawlers.
        ogImageUrl: absoluteAssetUrl(doc?.seo?.ogImageUrl || ''),
        // Merchant's custom JSON-LD for this page (injected into <head>).
        customJsonLd: doc?.seo?.customJsonLd || '',
      },
      updatedAt: doc?.updatedAt || null,
    });
  });
});

// ─── /shop-by-age ────────────────────────────────────────────────
// Landing page for a "Shop By Age" year bucket. Returns the parent
// category + its month-range children with a representative combo
// product per child.
export const getStorefrontAgePackages = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const data = await listAgePackagesForYear(req.params.year);
    if (!data.parent) return res.status(404).json({ error: 'Age bucket not found.' });
    res.json(data);
  });
});

// Lightweight list of the available year-bucket parents for the
// tab strip at the top of the landing page.
export const listStorefrontAgeParents = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async () => {
    const items = await listAgeParents();
    res.json({ items });
  });
});

// ─── /policies ───────────────────────────────────────────────────
// Public-facing legal / policy pages — refund, terms, privacy, etc.
// Looked up by slug; only published pages are served.
export const getStorefrontPolicy = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const policy = await Policy.findOne({
      companyId: company._id,
      slug: req.params.slug,
      status: 'published',
    }).lean();
    if (!policy) return res.status(404).json({ error: 'Policy not found.' });
    res.json({
      id: String(policy._id),
      slug: policy.slug,
      title: policy.title,
      intro: policy.intro || '',
      body: policy.body || '',
      publishedAt: policy.publishedAt,
      updatedAt: policy.updatedAt,
      seo: policy.seo || { title: '', description: '', keywords: '' },
    });
  });
});

// Slim list — slug + title — used by the footer so it only links
// to policies the merchant has actually published.
export const listStorefrontPolicies = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const items = await Policy.find({
      companyId: company._id,
      status: 'published',
    })
      .select('slug title')
      .sort({ title: 1 })
      .lean();
    res.json({
      items: items.map((p) => ({ slug: p.slug, title: p.title })),
    });
  });
});

// ─── /sitemap ─────────────────────────────────────────────────────
// Returns the slugs the Next.js sitemap.ts uses to emit the XML.
// Returning data not XML so Next can add its own URLs (home, about,
// blog) without us coordinating.
export const getStorefrontSitemap = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const [products, categories, blogPosts, policies, videoReviews] = await Promise.all([
      listProductSlugsForSitemap(),
      listCategorySlugsForSitemap(),
      listBlogPostSlugsForSitemap({ companyId: company._id }),
      Policy.find({ companyId: company._id, status: 'published' })
        .select('slug updatedAt')
        .lean()
        .then((rows) =>
          rows.map((r) => ({
            slug: r.slug,
            updatedAt: r.updatedAt || null,
          })),
        )
        .catch(() => []),
      // Approved customer videos, so each product URL can declare them in
      // the sitemap's video entries (Google indexes a video only when it
      // knows the page it lives on).
      ProductVideoReview.find({ companyId: company._id, status: 'approved' })
        .select('wooProductId title reviewer videoUrl posterUrl durationSeconds createdAt')
        .lean()
        .catch(() => []),
    ]);

    const reviewsByProduct = new Map();
    for (const v of videoReviews) {
      const list = reviewsByProduct.get(v.wooProductId) || [];
      list.push(v);
      reviewsByProduct.set(v.wooProductId, list);
    }

    const productsWithVideos = products.map((p) => {
      const videos = [];
      if (p.videoUrl) {
        videos.push({
          url: p.videoUrl,
          title: `${p.name} — product video`,
          description: p.description || p.name,
          thumbnailUrl: p.image || '',
          uploadDate: p.dateCreated || p.updatedAt || null,
        });
      }
      for (const v of reviewsByProduct.get(p.id) || []) {
        videos.push({
          url: v.videoUrl,
          title: v.title || `${v.reviewer || 'Customer'} review — ${p.name}`,
          description:
            v.title ||
            `Customer video review of ${p.name}${v.reviewer ? ` by ${v.reviewer}` : ''}.`,
          thumbnailUrl: v.posterUrl || p.image || '',
          uploadDate: v.createdAt || null,
          durationSeconds: v.durationSeconds || 0,
        });
      }
      // `id`, `videoUrl`, `dateCreated` and `description` were only needed
      // to build the entries above — keep the payload lean.
      return {
        slug: p.slug,
        updatedAt: p.updatedAt,
        name: p.name,
        image: p.image,
        ...(videos.length ? { videos } : {}),
      };
    });

    res.json({ products: productsWithVideos, categories, blogPosts, policies });
  });
});
