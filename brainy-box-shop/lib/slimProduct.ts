import type { Product } from './types';

// One slim copy per product object, so a product handed to several Client
// Components (the grid card's buttons AND the page's GA4 list event) is
// the SAME object each time — React writes it into the payload once and
// references it after that, instead of serialising it again.
const slimCache = new WeakMap<Product, Product>();

/**
 * Strip the fields a product CARD never renders, before a list is handed
 * to a Client Component.
 *
 * Anything passed across that boundary is serialised into the RSC payload
 * and inlined into the HTML, so every unused field is paid for twice — in
 * the document the shopper downloads and in the JSON the browser parses.
 * The home page sends 60 products to the packages grid and the shop page
 * sends 100 to the recently-viewed lookup, so this is most of the
 * document's weight — and on a phone the document download is the single
 * biggest part of LCP.
 *
 * Cards, the wishlist, the cart and GA4/pixel list events only ever use
 * the FIRST image, so the rest of the gallery (5 photos on average, ~800
 * bytes per product) goes too. `priceHtml` is a full WooCommerce price
 * fragment (~500 bytes) while we render the price from the numbers.
 * The shape is preserved rather than narrowed so callers and types are
 * untouched — the fields are simply empty.
 */
export function slimProduct<T extends Product>(p: T): T {
  const cached = slimCache.get(p);
  if (cached) return cached as T;
  const slim: T = {
    ...p,
    images: p.images.slice(0, 1),
    description: '',
    shortDescription: '',
    priceHtml: '',
    permalink: '',
    dimensions: null,
    attributes: [],
    tags: [],
    videoUrl: '',
    colorSwatches: {},
    colorImages: {},
    extraSections: [],
  };
  slimCache.set(p, slim);
  return slim;
}

export function slimProducts<T extends Product>(items: T[]): T[] {
  return items.map(slimProduct);
}
