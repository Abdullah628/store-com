import {
  fetchAllProducts,
  fetchProduct,
  fetchProductVariations,
  fetchAllCategories,
  fetchReviewsForProduct,
  createProductReview,
  fetchAllOrders,
} from './woo.service.js';
import { cacheable } from '../utils/cache.js';
import { writebackActive } from './writeback/writeback.service.js';
import { absoluteAssetUrl } from './templateVars.js';

// Storefront-facing product service. Sits on top of `woo.service.js`
// to give the public Next.js storefront a stable, performance-friendly
// shape:
//
//   1. Everything is aggressively cached per-tenant. The storefront
//      reads on EVERY page render; a cold WC roundtrip per request
//      would melt both us and WooCommerce.
//   2. Responses are stripped of operator-only fields (cost, stock
//      adjustment history, internal SKUs, etc.) before they leave
//      the backend — even though the route is gated behind
//      storefrontEnabled, we double up so a config slip doesn't leak.
//   3. The shapes are documented to match what the Next.js pages
//      will read — adding fields is cheap; removing them breaks
//      both apps so we deliberately keep the export surface small.
//
// Cache TTLs are conservative: product/category lists revalidate
// every 5 minutes, individual products every 60 seconds. ISR on the
// Next.js side adds another layer so end-users see edge-cached HTML
// even faster.

// Cache keys below are prefixed `products:` (not `storefront:`) even though
// they're storefront-only — every product-write call site across the portal
// (products.controller.js, stockAdjustments.controller.js, purchaseOrders,
// productPackages, costLots…) already does `invalidate('products:')` to bust
// the portal's own `products:all` cache. Sharing that prefix means those
// same calls also bust these caches for free. Before this, none of them
// did, so a portal edit could sit stale on the live storefront for up to
// LIST_TTL_SECONDS (5 min) after every write.
const LIST_TTL_SECONDS = 300; // 5 min
const DETAIL_TTL_SECONDS = 60; // 1 min
const CATEGORIES_TTL_SECONDS = 600; // 10 min — categories change rarely

// The colour-swatch map is stored as JSON on product meta. Bad/hand-edited
// values must never break a product page, so anything unparseable or
// non-hex is dropped.
function parseColorSwatches(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [name, hex] of Object.entries(parsed)) {
      const clean = String(hex || '').trim();
      if (/^#[0-9a-f]{6}$/i.test(clean)) out[String(name)] = clean.toUpperCase();
    }
    return out;
  } catch {
    return {};
  }
}

// Pull a single meta_data value by key from a WC product. Returns '' when
// absent. WC meta_data is an array of { key, value } objects.
// Colour → photo file name. Same defensive parsing as the swatch map: a
// hand-edited or half-written value must never break a product page.
function parseColorImages(raw) {
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [colour, file] of Object.entries(parsed)) {
      const name = String(file || '').split(/[?#]/)[0].split('/').pop();
      if (name) out[String(colour)] = name.trim().toLowerCase();
    }
    return out;
  } catch {
    return {};
  }
}

function metaValue(p, key) {
  const list = Array.isArray(p?.meta_data) ? p.meta_data : [];
  const hit = list.find((m) => m?.key === key);
  const v = hit?.value;
  return typeof v === 'string' ? v.trim() : v || '';
}

// `_bb_extra_sections` meta stores a JSON-encoded [{ title, html }] array
// (portal's ProductDrawer writes it). Malformed/absent JSON → empty array,
// never throws — a bad value must not break the whole product page.
function parseExtraSections(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && (String(s.title || '').trim() || String(s.html || '').trim()))
      .map((s) => ({ title: String(s.title || ''), html: String(s.html || '') }));
  } catch {
    return [];
  }
}

// Customer-safe product shape. Strips any field that's only useful
// inside the operator portal (cost metadata, internal IDs, etc.).
function publicProductShape(p) {
  if (!p) return null;
  return {
    id: p.id,
    name: p.name || '',
    slug: p.slug || '',
    permalink: p.permalink || '',
    type: p.type || 'simple', // simple | variable | grouped
    status: p.status || 'publish',
    totalSales: Number(p.total_sales || 0), // lifetime units sold (WC)
    shortDescription: p.short_description || '',
    description: p.description || '',
    sku: p.sku || '',
    price: p.price || '',
    regularPrice: p.regular_price || '',
    salePrice: p.sale_price || '',
    onSale: !!p.on_sale,
    priceHtml: p.price_html || '',
    // Creation date (WC) — drives the "New Arrival" badge on the
    // storefront (products created within the last ~30 days).
    dateCreated: p.date_created || p.date_created_gmt || '',
    stockStatus: p.stock_status || 'instock',
    stockQuantity:
      p.stock_quantity == null ? null : Number(p.stock_quantity),
    manageStock: !!p.manage_stock,
    // Absolute (not relative /api/uploads/...) so the storefront's
    // next/image optimizer can fetch these itself — see absolutizeUploads()
    // in publicStorefront.controller.js for the same reasoning applied to
    // page-builder images. A relative src here forces SmartImage to fall
    // back to `unoptimized`, shipping full-size originals to every visitor.
    images: Array.isArray(p.images)
      ? p.images.map((img) => ({
          id: img.id,
          src: absoluteAssetUrl(img.src || ''),
          alt: img.alt || p.name || '',
        }))
      : [],
    // Optional product video (mp4/webm file URL, or a YouTube/Vimeo link).
    // Set by the portal and stored on the product's meta_data. The
    // storefront gallery shows it as the 2nd item, after the main image.
    videoUrl: metaValue(p, '_bb_product_video'),
    // Exact shades the merchant picked off the colour wheel, as
    // { "Colour name": "#HEX" }. The product page draws these behind the
    // colour swatches; names not listed here fall back to the
    // storefront's own name→colour table.
    colorSwatches: parseColorSwatches(metaValue(p, '_bb_color_swatches')),
    // Which photo each colour shows, as { "Sky Blue": "hand-bell-blue.png" }.
    // Matched to images[] by FILE NAME on the storefront, since the same
    // file is served from a different host here.
    colorImages: parseColorImages(metaValue(p, '_bb_color_images')),
    // Merchant-authored extra content blocks (title + rich HTML), shown on
    // the product detail page below the description. Stored as a JSON
    // array in a single meta_data key, same pattern as videoUrl above.
    // No merchant-entered value → empty array, NOT placeholder content.
    extraSections: parseExtraSections(metaValue(p, '_bb_extra_sections')),
    categories: Array.isArray(p.categories)
      ? p.categories.map((c) => ({
          id: c.id,
          name: c.name || '',
          slug: c.slug || '',
        }))
      : [],
    tags: Array.isArray(p.tags)
      ? p.tags.map((t) => ({
          id: t.id,
          name: t.name || '',
          slug: t.slug || '',
        }))
      : [],
    attributes: Array.isArray(p.attributes)
      ? p.attributes
          .filter((a) => a?.visible !== false)
          .map((a) => ({
            id: a.id || null,
            name: a.name || '',
            options: Array.isArray(a.options) ? a.options : [],
            variation: !!a.variation,
          }))
      : [],
    averageRating: p.average_rating || '0',
    ratingCount: Number(p.rating_count) || 0,
    weight: p.weight || '',
    dimensions: p.dimensions || null,
    // Variation IDs only — the storefront calls /products/:slug to get
    // full variation data on demand. Cuts list-page payload.
    variationIds: Array.isArray(p.variations) ? p.variations : [],
  };
}

function publicCategoryShape(c) {
  if (!c) return null;
  return {
    id: c.id,
    name: c.name || '',
    slug: c.slug || '',
    parent: c.parent || 0,
    description: c.description || '',
    count: Number(c.count) || 0,
    image: c.image
      ? { src: absoluteAssetUrl(c.image.src || ''), alt: c.image.alt || '' }
      : null,
  };
}

// ─── Public API ───────────────────────────────────────────────────

// "Visible to the public storefront" — the ONE rule, centralised.
// Anything excluded here NEVER reaches the storefront: not the shop
// grid, not the home carousels, not search, not the sitemap, not
// related-products. Reasons we exclude:
//
//   · status === 'draft' / 'pending' / 'private' / 'trash' — the
//     merchant explicitly hasn't published the product
//   · catalog_visibility === 'hidden' — fully hidden from the
//     storefront in WC's own settings
//   · catalog_visibility === 'search' — the merchant marked the
//     product as only-findable-via-search. We still surface it in
//     /search results (that's the merchant's intent); we just hide
//     it from browse surfaces. The storefront's surfaces all call
//     this filter EXCEPT searchProducts() which uses isSearchable().
//   · catalog_visibility === 'catalog' — visible in catalog only,
//     hidden from search. The mirror of the above; we still show
//     it on browse pages.
//   · password-protected products — WC's per-product password lock
function isBrowsable(p) {
  if (!p) return false;
  if (p.status !== 'publish') return false;
  if (p.catalog_visibility === 'hidden') return false;
  if (p.catalog_visibility === 'search') return false;
  if (p.password) return false;
  return true;
}

// "Visible to search" — same rules as browse EXCEPT we keep
// catalog_visibility==='search' (those are the products the merchant
// flagged as search-only) AND we hide ==='catalog' (catalog-only).
function isSearchable(p) {
  if (!p) return false;
  if (p.status !== 'publish') return false;
  if (p.catalog_visibility === 'hidden') return false;
  if (p.catalog_visibility === 'catalog') return false;
  if (p.password) return false;
  return true;
}

// Returns the FULL product list for the active tenant, cached.
// Filters / pagination happen in memory in the route — at this scale
// (typical BD tenant has <1000 products) it's faster than re-hitting WC.
//
// Every product is decorated with the real Hot / Best Seller flags here,
// so ANY surface that lists products (home carousel, category page,
// search, related, age packages, the shop grid) shows the same tags —
// not just the shop page. `decorateSalesBadges` is cheap (one cached
// monthly-sales lookup) and only adds two booleans.
export async function listProducts() {
  const raw = await cacheable(
    'products:storefront:all',
    LIST_TTL_SECONDS,
    () => fetchAllProducts(),
  );
  const shaped = (raw || []).filter(isBrowsable).map(publicProductShape);
  return decorateSalesBadges(shaped);
}

// Single product by slug. We pull the full cached list once then
// pick the matching slug — cheaper than a fresh WC roundtrip for
// each detail page. Public-only: drafts / unpublished / hidden
// products return null.
export async function getProductBySlug(slug) {
  if (!slug) return null;
  const list = await listProducts();
  return list.find((p) => p.slug === slug) || null;
}

// Same as above but by numeric id — used by the variations endpoint.
// Also public-only.
export async function getProductById(id) {
  if (!id) return null;
  const list = await listProducts();
  return list.find((p) => String(p.id) === String(id)) || null;
}

// Portal-side lookups — for the SEO editor / blog editor / any
// admin surface that needs to see ALL products (including drafts,
// privates, hidden ones). NEVER call these from a public endpoint.
async function rawProductList() {
  return cacheable('products:storefront:all', LIST_TTL_SECONDS, () =>
    fetchAllProducts(),
  );
}

export async function findProductForEditorBySlug(slug) {
  if (!slug) return null;
  const list = (await rawProductList()) || [];
  const hit = list.find((p) => p.slug === slug);
  return hit ? publicProductShape(hit) : null;
}

export async function findProductForEditorById(id) {
  if (!id) return null;
  const list = (await rawProductList()) || [];
  const hit = list.find((p) => String(p.id) === String(id));
  return hit ? publicProductShape(hit) : null;
}

// Variations for a variable product. Fetched on demand and cached
// per-product so a product page doesn't pay the list-product cache
// miss penalty.
export async function getProductVariations(productId) {
  if (!productId) return [];
  const raw = await cacheable(
    `products:storefront:variations:${productId}`,
    DETAIL_TTL_SECONDS,
    () => fetchProductVariations(productId),
  );
  return (raw || []).map((v) => ({
    id: v.id,
    sku: v.sku || '',
    price: v.price || '',
    regularPrice: v.regular_price || '',
    salePrice: v.sale_price || '',
    onSale: !!v.on_sale,
    stockStatus: v.stock_status || 'instock',
    stockQuantity:
      v.stock_quantity == null ? null : Number(v.stock_quantity),
    image: v.image
      ? { src: absoluteAssetUrl(v.image.src || ''), alt: v.image.alt || '' }
      : null,
    attributes: Array.isArray(v.attributes)
      ? v.attributes.map((a) => ({
          name: a.name || '',
          option: a.option || '',
        }))
      : [],
  }));
}

export async function listCategories() {
  const raw = await cacheable(
    'storefront:categories:all',
    CATEGORIES_TTL_SECONDS,
    () => fetchAllCategories(),
  );
  // Skip the auto-generated "Uncategorized" bucket — it's noise on a
  // public storefront. Operators can rename or empty it if they want.
  return (raw || [])
    .filter((c) => c.slug !== 'uncategorized' && Number(c.count) > 0)
    .map(publicCategoryShape);
}

export async function getCategoryBySlug(slug) {
  if (!slug) return null;
  const list = await listCategories();
  return list.find((c) => c.slug === slug) || null;
}

// Returns products in a specific category. Uses the cached product
// list and filters in memory — same scaling rationale as listProducts.
export async function listProductsInCategory(categorySlug) {
  if (!categorySlug) return [];
  const products = await listProducts();
  return products.filter((p) =>
    p.categories.some((c) => c.slug === categorySlug),
  );
}

// Case-insensitive substring match across name + short description.
// Uses the raw cache + isSearchable directly so we also catch
// catalog_visibility === 'search' (the merchant's "only-via-search"
// flag) which listProducts excludes from browse surfaces.
// Cheap and effective up to a few thousand products. Phase 4 swaps
// this for Meilisearch when tenants outgrow it.
// Relevance-scored search.
//
// We tokenise both the query and each product into lowercased word
// tokens and award points per match. The weighting model below is
// tuned for ecommerce search where exact name matches matter most:
//
//   · Exact full-query phrase in the name → 1000 (always wins)
//   · Exact word match in the name → 500 per token (handles
//     multi-word queries like "wooden car")
//   · Word that STARTS with the query token in name → 200 per token
//     (handles "car" matching "cars", "carrier", "carousel")
//   · Word in name CONTAINS the query token → 80 per token
//   · Category name match → 60 per token (e.g. searching "newborn"
//     surfaces all products in the Newborn category)
//   · Tag match → 50 per token
//   · SKU exact match → 800 (typed full SKU = clearly the right item)
//   · SKU contains → 200
//   · Short description contains → 30 per token
//   · Long description contains → 10 per token (lowest weight —
//     these can be very long, lots of accidental matches)
//
// Two tiny bumps so ties break sensibly:
//   · in-stock products score +5 (out-of-stock sinks)
//   · higher-rated products get +rating points (0..5)
//
// Stop-words like "the", "a", "for", "and" are dropped before
// scoring so they don't dilute weight on otherwise specific tokens.

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'for', 'in', 'on', 'with',
  'to', 'or', 'is', 'it', 'this', 'that',
]);

function tokenize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/<[^>]*>/g, ' ') // strip HTML tags
    .replace(/[^a-z0-9\s]/g, ' ') // strip punctuation
    .split(/\s+/)
    .filter((t) => t && !STOP_WORDS.has(t));
}

function scoreProduct(p, qPhrase, qTokens) {
  if (qTokens.length === 0) return 0;
  const name = String(p.name || '').toLowerCase();
  const sku = String(p.sku || '').toLowerCase();
  const shortDesc = String(p.shortDescription || '')
    .replace(/<[^>]*>/g, ' ')
    .toLowerCase();
  const longDesc = String(p.description || '')
    .replace(/<[^>]*>/g, ' ')
    .toLowerCase();
  const categoryStr = (p.categories || []).map((c) => c.name).join(' ').toLowerCase();
  const tagStr = (p.tags || []).map((t) => t.name).join(' ').toLowerCase();

  let score = 0;

  // Exact phrase in name — strongest signal. Bonus for the phrase
  // sitting right at the start of the name (e.g. query "busy cube"
  // against "Busy Cube Premium") so the closest whole-name match wins.
  if (name.includes(qPhrase)) {
    score += 1000;
    if (name.startsWith(qPhrase)) score += 300;
  }
  // Phrase exact match on SKU
  if (sku === qPhrase) score += 800;
  else if (sku.includes(qPhrase)) score += 200;

  // Per-token name tokens for word-boundary precision
  const nameTokens = name.split(/\s+/).filter(Boolean);

  for (const tok of qTokens) {
    // Earlier the matched word sits in the name, the closer the match —
    // "Busy Cube Premium" (busy = word 0) should outrank "Marine Number
    // Busy Book" (busy = word 2) for the query "busy". Only the first
    // three positions get a bonus so it decays quickly.
    const wordIdx = nameTokens.findIndex((w) => w === tok || w.startsWith(tok));
    const positionBonus = wordIdx === -1 ? 0 : Math.max(0, 60 - wordIdx * 20);

    // Name: exact word
    if (nameTokens.includes(tok)) score += 500 + positionBonus;
    // Name: word starts with the token (handles plurals / suffixes)
    else if (nameTokens.some((w) => w.startsWith(tok))) score += 200 + positionBonus;
    // Name: substring fallback (handles compound words)
    else if (name.includes(tok)) score += 80;

    if (categoryStr.includes(tok)) score += 60;
    if (tagStr.includes(tok)) score += 50;
    if (shortDesc.includes(tok)) score += 30;
    if (longDesc.includes(tok)) score += 10;
  }

  // Tiny availability + quality nudges so ties resolve sensibly
  if (p.stockStatus === 'instock') score += 5;
  const rating = Number(p.averageRating) || 0;
  if (rating > 0) score += rating;

  return score;
}

export async function searchProducts(query) {
  const qPhrase = String(query || '').trim().toLowerCase();
  if (!qPhrase) return [];
  const qTokens = tokenize(qPhrase);
  if (qTokens.length === 0) {
    // Query was nothing but stop-words / punctuation — degrade to
    // the raw phrase as a single token so the search still runs.
    qTokens.push(qPhrase);
  }

  const raw = await cacheable(
    'products:storefront:all',
    LIST_TTL_SECONDS,
    () => fetchAllProducts(),
  );

  const scored = (raw || [])
    .filter(isSearchable)
    .map(publicProductShape)
    .map((p) => ({ product: p, score: scoreProduct(p, qPhrase, qTokens) }))
    // Drop anything with no match at all
    .filter((row) => row.score > 0)
    // Highest score first; on tie, alphabetical by name
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return String(a.product.name).localeCompare(String(b.product.name));
    });

  return scored.map((row) => row.product);
}

// Slim list for sitemap generation — slug + updatedAt so the Next.js
// sitemap.ts can emit URLs with lastmod timestamps, plus the bits a VIDEO
// sitemap entry needs (name, thumbnail, the product's own clip). Google
// only indexes a video it is told about, and a <video:video> entry
// requires a title, description and thumbnail.
// Anything not browsable is omitted — Google doesn't need to crawl
// products the merchant has unpublished.
export async function listProductSlugsForSitemap() {
  const raw = await cacheable(
    'products:storefront:all',
    LIST_TTL_SECONDS,
    () => fetchAllProducts(),
  );
  return (raw || [])
    .filter(isBrowsable)
    .map((p) => ({
      id: p.id,
      slug: p.slug || '',
      updatedAt: p.date_modified_gmt || p.date_modified || null,
      name: p.name || '',
      image: absoluteAssetUrl(p.images?.[0]?.src || ''),
      videoUrl: metaValue(p, '_bb_product_video') || '',
      dateCreated: p.date_created_gmt || p.date_created || null,
      description: stripHtml(p.short_description || p.description || '').slice(0, 300),
    }))
    .filter((p) => p.slug);
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function listCategorySlugsForSitemap() {
  const cats = await listCategories();
  return cats.map((c) => ({ slug: c.slug }));
}

// ─── Facets ───────────────────────────────────────────────────────
// Returns the data the storefront's filter sidebar needs to render:
//   · price range across the active catalog
//   · in-stock vs out-of-stock counts
//   · every category (slug + label + how many products are in it)
//   · every tag (likewise)
//   · every product attribute (e.g. "Age", "Challenges") with its
//     unique values and per-value counts
//
// Computed in memory from the cached product list so it's basically
// free after the first hit. Returns counts AFTER excluding hidden /
// out-of-stock filtering — same source as listProducts() — so the
// numbers in the sidebar always match what the grid would show.
export async function getFacets() {
  // Pull products + the raw category catalogue in parallel. The
  // category list is what carries the `parent` field WC uses to
  // model the tree (e.g. "0-03 Months" sits under "1 Year Old").
  const [products, allCategories] = await Promise.all([
    listProducts(),
    listCategories(),
  ]);

  // slug → id and id → slug maps so we can resolve every category's
  // parent slug from the numeric `parent` ID WC stores.
  const slugToId = new Map();
  const idToSlug = new Map();
  for (const c of allCategories) {
    slugToId.set(c.slug, c.id);
    idToSlug.set(c.id, c.slug);
  }

  let inStock = 0;
  let outOfStock = 0;
  let minPrice = Infinity;
  let maxPrice = 0;
  // slug → { slug, name, parent, count }. `parent` is the slug of
  // the parent category, or empty string for top-level.
  const categories = new Map();
  // The same shelf can exist twice under one name ("Cloth" and "Cloth-2"),
  // and the storefront offers those as ONE filter option. Adding their two
  // counts would double-count any product filed under both, so track the
  // DISTINCT products per name group: `${parent}|${name}` → Set(product id).
  const categoryGroups = new Map();
  const tags = new Map();
  const attributes = new Map();

  for (const p of products) {
    if (p.stockStatus === 'instock') inStock++;
    else outOfStock++;

    const price = Number(p.price);
    if (Number.isFinite(price) && price > 0) {
      if (price < minPrice) minPrice = price;
      if (price > maxPrice) maxPrice = price;
    }

    for (const c of p.categories) {
      const meta = allCategories.find((m) => m.slug === c.slug);
      const parentSlug = meta && meta.parent ? idToSlug.get(meta.parent) || '' : '';
      const entry = categories.get(c.slug) || {
        slug: c.slug,
        name: c.name,
        parent: parentSlug,
        count: 0,
      };
      entry.count += 1;
      categories.set(c.slug, entry);

      const groupKey = `${parentSlug}|${String(c.name || '').trim().toLowerCase()}`;
      const group = categoryGroups.get(groupKey) || new Set();
      group.add(p.id);
      categoryGroups.set(groupKey, group);
    }

    for (const t of p.tags) {
      const entry = tags.get(t.slug) || { slug: t.slug, name: t.name, count: 0 };
      entry.count += 1;
      tags.set(t.slug, entry);
    }

    for (const a of p.attributes) {
      // Build a stable slug from the attribute name so the URL is
      // human readable (e.g. ?attr_age=04-06+Months).
      const attrSlug = slugify(a.name);
      if (!attrSlug) continue;
      let attrEntry = attributes.get(attrSlug);
      if (!attrEntry) {
        attrEntry = { slug: attrSlug, name: a.name, values: new Map() };
        attributes.set(attrSlug, attrEntry);
      }
      for (const opt of a.options) {
        const valueLabel = String(opt).trim();
        if (!valueLabel) continue;
        const valueSlug = slugify(valueLabel);
        const existing = attrEntry.values.get(valueSlug) || {
          slug: valueSlug,
          label: valueLabel,
          count: 0,
        };
        existing.count += 1;
        attrEntry.values.set(valueSlug, existing);
      }
    }
  }

  if (!Number.isFinite(minPrice)) minPrice = 0;

  // Inject any parent categories that have children with products
  // but no direct products of their own — otherwise the tree would
  // be missing its parent nodes ("1 Year Old" might have no direct
  // products, only "04-06 Months" / etc.).
  for (const meta of allCategories) {
    if (categories.has(meta.slug)) continue;
    const isParentOfPresent = [...categories.values()].some(
      (c) => c.parent === meta.slug,
    );
    if (isParentOfPresent) {
      categories.set(meta.slug, {
        slug: meta.slug,
        name: meta.name,
        parent: meta.parent && idToSlug.get(meta.parent) ? idToSlug.get(meta.parent) : '',
        count: 0,
      });
    }
  }

  return {
    total: products.length,
    inStock,
    outOfStock,
    priceMin: Math.floor(minPrice),
    priceMax: Math.ceil(maxPrice),
    // `groupCount` = products under ALL same-named categories at this level,
    // counted once each. Same as `count` unless the name is duplicated.
    categories: [...categories.values()]
      .map((c) => ({
        ...c,
        groupCount:
          categoryGroups.get(`${c.parent}|${c.name.trim().toLowerCase()}`)?.size ?? c.count,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    tags: [...tags.values()].sort((a, b) => a.name.localeCompare(b.name)),
    attributes: [...attributes.values()].map((a) => ({
      slug: a.slug,
      name: a.name,
      values: [...a.values.values()].sort((x, y) => x.label.localeCompare(y.label)),
    })),
  };
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Re-export the slugify helper so the controller can match incoming
// query-string values against the same canonical form used by getFacets.
export { slugify as slugifyForFacet };

// ─── Reviews ─────────────────────────────────────────────────────
const REVIEWS_TTL_SECONDS = 120; // 2 min

// Customer-safe shape. Strip e-mail/IP and only expose the reviewer's
// display name + rating + content. The WC API returns the avatar
// gravatar URL inside `reviewer_avatar_urls` — we cherry-pick the 96
// px size for the storefront cards.
function publicReviewShape(r) {
  if (!r) return null;
  return {
    id: r.id,
    productId: r.product_id,
    reviewer: r.reviewer || 'Anonymous',
    rating: Number(r.rating) || 0,
    content: r.review || '',
    createdAt: r.date_created || r.date_created_gmt || null,
    verified: !!r.verified,
    avatarUrl:
      r.reviewer_avatar_urls?.['96'] ||
      r.reviewer_avatar_urls?.['48'] ||
      r.reviewer_avatar_urls?.['24'] ||
      '',
  };
}

// All approved reviews for a product, cached. Same in-memory-cache
// pattern as listProducts so subsequent visits are basically free.
export async function listReviewsForProduct(productId) {
  if (!productId) return [];
  const raw = await cacheable(
    `storefront:reviews:${productId}`,
    REVIEWS_TTL_SECONDS,
    () => fetchReviewsForProduct(productId),
  );
  return (raw || []).map(publicReviewShape);
}

// Aggregate review counts by rating bucket. Used by the rating
// histogram bar chart in the Review tab.
export async function getReviewSummary(productId) {
  const reviews = await listReviewsForProduct(productId);
  const buckets = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  for (const r of reviews) {
    if (r.rating >= 1 && r.rating <= 5) {
      buckets[r.rating] += 1;
      sum += r.rating;
    }
  }
  const total = reviews.length;
  return {
    total,
    average: total === 0 ? 0 : Math.round((sum / total) * 10) / 10,
    buckets,
  };
}

// Submit a review. WC's POST /products/reviews requires reviewer +
// reviewer_email + rating + review. We trust the caller to have
// validated already; this is a thin pass-through. WC returns the
// approved/holding review verbatim.
export async function submitProductReview({
  productId,
  reviewer,
  email,
  rating,
  content,
}) {
  if (!productId) throw new Error('productId required');
  const payload = {
    product_id: productId,
    reviewer,
    reviewer_email: email,
    rating: Math.max(1, Math.min(5, Number(rating) || 0)),
    review: String(content || '').trim(),
  };
  try {
    return await createProductReview(payload);
  } catch (err) {
    // DB-first resilience: if Woo is unreachable, don't lose the review or
    // 500 the shopper — queue it for the write-back worker and tell them it's
    // pending moderation.
    if (writebackActive()) {
      const { enqueue } = await import('./writeback/writeback.service.js');
      await enqueue({
        entity: 'review',
        op: 'create',
        payload,
        source: 'storefront-review',
      });
      return { status: 'hold', _queued: true };
    }
    throw err;
  }
}

// ─── Shop By Age ─────────────────────────────────────────────────
// For a "year" parent category (e.g. "1 Year Old"), return the
// month-range CHILD categories with the most recently published
// product in each — used as the big combo / package tile on the
// /shop-by-age/<year> landing page.
//
// Falls back to category-only entries (no product) when the
// merchant hasn't published a combo for a child yet, so the layout
// always renders all month-range buckets even before the catalogue
// is fully populated.
export async function listAgePackagesForYear(parentSlug) {
  if (!parentSlug) return { parent: null, packages: [] };

  const [products, allCategories] = await Promise.all([
    listProducts(),
    listCategories(),
  ]);

  const parent = allCategories.find((c) => c.slug === parentSlug);
  if (!parent) return { parent: null, packages: [] };

  const children = allCategories
    .filter((c) => c.parent === parent.id)
    // Sort by name so the month ranges read naturally (0-03, 04-06, …).
    .sort((a, b) => a.name.localeCompare(b.name));

  const packages = children.map((child) => {
    // Products in this child category. We pick the most recent
    // (id desc — WC returns newest first by default) as the "combo"
    // representative for the tile.
    const inChild = products.filter((p) =>
      p.categories.some((cc) => cc.slug === child.slug),
    );
    const combo = inChild[0] || null;
    return {
      category: {
        slug: child.slug,
        name: child.name,
        count: child.count,
        image: child.image,
      },
      product: combo,
      productCount: inChild.length,
    };
  });

  return {
    parent: {
      slug: parent.slug,
      name: parent.name,
      count: parent.count,
      description: parent.description || '',
      image: parent.image || null,
    },
    packages,
  };
}

// Helper: list all top-level age parents (used by the tabs row on
// the landing page so it knows which year tabs to render).
export async function listAgeParents() {
  const cats = await listCategories();
  // Top-level = parent === 0. Filter to ones whose name follows the
  // "X Year(s) Old" pattern so we don't pull random top-level
  // categories like "Books" or "Toys".
  return cats
    .filter((c) => c.parent === 0 && /year(s)?\s+old/i.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ slug: c.slug, name: c.name }));
}

// ─── Top selling (this month) ────────────────────────────────────
// Mirrors the portal dashboard's "Top Selling Products": aggregate
// order line-items by units sold over the current calendar month,
// rank descending, then resolve each to a browsable storefront
// product (so we have slug + price + images for the hero showcase).
//
// Orders that never became a sale (cancelled / refunded / failed /
// trash) are excluded — same intent as the dashboard's realized-sales
// gating. New stores with no sales yet fall back to top-rated so the
// hero is never empty.
// Units sold per product over a calendar month, as a plain object keyed
// by WC product id ({ "123": 7, ... }). Cached (per tenant) so the shop
// list + home showcase don't each re-fetch every order. Used to rank
// products by "best-selling this month".
export async function getMonthlySalesQty({ monthsBack = 0 } = {}) {
  return cacheable(`storefront:sales-qty:${monthsBack}`, 15 * 60, async () => {
    const now = new Date();
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack, 1),
    ).toISOString();
    const end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsBack + 1, 0, 23, 59, 59),
    ).toISOString();

    let orders = [];
    try {
      orders = await fetchAllOrders({ startDate: start, endDate: end });
    } catch {
      orders = [];
    }

    const EXCLUDE = new Set(['cancelled', 'refunded', 'failed', 'trash']);
    const qty = {};
    for (const o of orders) {
      if (EXCLUDE.has(o.status)) continue;
      for (const item of o.line_items || []) {
        const pid = item.product_id;
        if (!pid) continue;
        qty[pid] = (qty[pid] || 0) + (Number(item.quantity) || 0);
      }
    }
    return qty;
  });
}

// Units sold per product over a ROLLING window of the last N calendar
// months INCLUDING the current one (e.g. months = 3 → this month + the
// previous two). Sums the per-month maps (each cached) keyed by WC product
// id. Used to rank "Best Seller" on recent momentum rather than all-time.
export async function getRecentSalesQty({ months = 3 } = {}) {
  const totals = {};
  for (let m = 0; m < months; m++) {
    // eslint-disable-next-line no-await-in-loop
    const monthQty = await getMonthlySalesQty({ monthsBack: m });
    for (const [pid, n] of Object.entries(monthQty)) {
      totals[pid] = (totals[pid] || 0) + n;
    }
  }
  return totals;
}

// Tag products with sales badges, ranked across the WHOLE catalogue:
//   · isHot        — among the top sellers THIS month (units sold)
//   · isBestSeller — among the top sellers over the current + last month
//                    (a rolling 2-month window of actual units sold)
// Returns new product objects (does not mutate the cached list).
const BADGE_TOP_N = 8;
const BEST_SELLER_MONTHS = 2; // current + previous calendar month
export async function decorateSalesBadges(products) {
  if (!Array.isArray(products) || products.length === 0) return products;

  // Best Seller — by units actually sold over the rolling 2-month window
  // (this month + the previous one), not all-time WC total_sales. So the
  // badge reflects CURRENT best-sellers, and drops off products that only
  // sold well long ago.
  const recentQty = await getRecentSalesQty({ months: BEST_SELLER_MONTHS });
  const bestIds = new Set(
    [...products]
      .filter((p) => (recentQty[p.id] || 0) > 0)
      .sort((a, b) => (recentQty[b.id] || 0) - (recentQty[a.id] || 0))
      .slice(0, BADGE_TOP_N)
      .map((p) => p.id),
  );

  // Monthly hot — by units sold this calendar month.
  const qty = await getMonthlySalesQty();
  const hotIds = new Set(
    [...products]
      .filter((p) => (qty[p.id] || 0) > 0)
      .sort((a, b) => (qty[b.id] || 0) - (qty[a.id] || 0))
      .slice(0, BADGE_TOP_N)
      .map((p) => p.id),
  );

  // "New Arrival" — computed SERVER-SIDE (once) so it's deterministic and
  // never causes a hydration mismatch. A product is new if the merchant
  // tagged it (a Woo product tag like "new" / "new-arrival") OR it was
  // created within the last 30 days.
  const NEW_MS = 30 * 24 * 60 * 60 * 1000;
  const NEW_TAG_RE = /^(new|new-arrival|new-arrivals|newarrival)$/i;
  const now = Date.now();
  const isNewArrival = (p) => {
    const tagged = (p.tags || []).some(
      (t) => NEW_TAG_RE.test(t.slug || '') || NEW_TAG_RE.test(t.name || ''),
    );
    if (tagged) return true;
    if (!p.dateCreated) return false;
    const created = new Date(p.dateCreated).getTime();
    return Number.isFinite(created) && now - created <= NEW_MS;
  };

  return products.map((p) => ({
    ...p,
    isBestSeller: bestIds.has(p.id),
    isHot: hotIds.has(p.id),
    isNew: isNewArrival(p),
  }));
}

export async function listTopSellingProducts({ limit = 6, monthsBack = 0 } = {}) {
  const qty = await getMonthlySalesQty({ monthsBack });
  const ranked = Object.entries(qty)
    .sort((a, b) => b[1] - a[1])
    .map(([pid]) => pid);

  const all = await listProducts(); // browsable + customer-safe shapes
  // Key by string id — `ranked` pids come from object keys (strings).
  const byId = new Map(all.map((p) => [String(p.id), p]));

  const out = [];
  const seen = new Set();
  for (const pid of ranked) {
    const p = byId.get(String(pid));
    if (p && !seen.has(p.id)) {
      out.push(p);
      seen.add(p.id);
    }
    if (out.length >= limit) break;
  }

  // Pad with top-rated when there aren't enough sales this month.
  if (out.length < limit) {
    const padded = all
      .filter((p) => !seen.has(p.id))
      .sort(
        (a, b) =>
          (Number(b.averageRating) || 0) - (Number(a.averageRating) || 0),
      );
    for (const p of padded) {
      out.push(p);
      if (out.length >= limit) break;
    }
  }

  return out;
}

// ─── Home product showcase resolver ──────────────────────────────
// The home hero + carousel are merchant-configurable. The portal
// stores a `source` (and an optional hand-picked id list) on the
// home page content; this resolves that config into an ordered,
// browsable product list. Sources:
//   · best-selling — units sold this month (default)
//   · most-stock   — highest stock_quantity first
//   · top-rated    — highest average rating first
//   · newest       — WC default order (newest first)
//   · hand-picked  — the exact products the merchant chose, in order
export async function resolveShowcaseProducts({
  source = 'best-selling',
  limit = 12,
  ids = [],
} = {}) {
  const lim = Math.min(Math.max(1, Number(limit) || 12), 24);

  if (source === 'hand-picked') {
    const all = await listProducts();
    const byId = new Map(all.map((p) => [p.id, p]));
    const out = [];
    for (const id of ids) {
      const p = byId.get(Number(id));
      if (p) out.push(p);
      if (out.length >= lim) break;
    }
    return out;
  }

  if (source === 'most-stock') {
    const all = await listProducts();
    return [...all]
      .filter((p) => typeof p.stockQuantity === 'number')
      .sort((a, b) => (b.stockQuantity || 0) - (a.stockQuantity || 0))
      .slice(0, lim);
  }

  if (source === 'top-rated') {
    const all = await listProducts();
    return [...all]
      .sort(
        (a, b) =>
          (Number(b.averageRating) || 0) - (Number(a.averageRating) || 0),
      )
      .slice(0, lim);
  }

  if (source === 'newest') {
    // listProducts preserves WC's natural order (newest first).
    const all = await listProducts();
    return all.slice(0, lim);
  }

  // default → best-selling this month
  return listTopSellingProducts({ limit: lim });
}
