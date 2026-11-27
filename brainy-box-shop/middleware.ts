import { NextResponse, type NextRequest } from 'next/server';
import { LANG_COOKIE } from './lib/lang-constants';

/**
 * Query params `/shop` actually reads (see app/shop/page.tsx). Anything
 * else is dead weight: the page ignores it, but Next still treats the
 * URL as a distinct dynamic render because `searchParams` is awaited.
 * That's the crawl trap — an unbounded URL space where every variant
 * costs a full SSR of the same identical HTML.
 */
const SHOP_PARAMS = new Set([
  'page',
  'sort',
  'view',
  'categories',
  'tags',
  'inStock',
  'minPrice',
  'maxPrice',
  'lang',
]);

// Attribute facets are dynamic (attr_<slug>), so they're matched by
// prefix rather than listed.
const SHOP_PARAM_PREFIX = 'attr_';

// Hard ceiling on pagination. The grid is 16/page, so even a full
// catalogue can't legitimately reach page 500 — anything past it is a
// crawler walking ?page=N to infinity.
const MAX_PAGE = 500;

function isKnownShopParam(key: string) {
  return SHOP_PARAMS.has(key) || key.startsWith(SHOP_PARAM_PREFIX);
}

/**
 * Strip unrecognised params off /shop and 308 to the canonical URL.
 *
 * A redirect out of middleware costs a few microseconds and zero
 * backend calls; rendering the page costs a full React SSR plus four
 * API round trips for a 90-180KB document. Collapsing the junk-param
 * space here is what keeps a scraper swarm from saturating the box.
 *
 * Returns null when the URL is already clean, so normal traffic and
 * real filter navigations pass straight through untouched.
 */
function normaliseShopUrl(req: NextRequest): URL | null {
  const { searchParams } = req.nextUrl;
  let dirty = false;

  const clean = new URLSearchParams();
  for (const [key, value] of searchParams) {
    if (!isKnownShopParam(key)) {
      dirty = true;
      continue;
    }
    if (key === 'page') {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) {
        dirty = true;
        continue;
      }
    }
    clean.append(key, value);
  }

  if (!dirty) return null;

  const url = req.nextUrl.clone();
  url.search = clean.toString();
  return url;
}

/**
 * Exposes the full request URL to Server Components via an `x-url`
 * header (Next doesn't surface the URL in headers() otherwise), so the
 * language resolver can read ?lang=. Also persists the chosen language
 * in a cookie when ?lang= is present, so it sticks across navigations
 * even after the query param drops off.
 */
export function middleware(req: NextRequest) {
  if (req.nextUrl.pathname === '/shop' && req.nextUrl.search) {
    const canonical = normaliseShopUrl(req);
    if (canonical) {
      // 308 keeps the method and tells crawlers the clean URL is the
      // permanent one, so the junk variants drop out of their frontier
      // instead of being re-crawled forever.
      return NextResponse.redirect(canonical, 308);
    }
  }

  // Set on the FORWARDED REQUEST headers, not the outgoing response —
  // only `request.headers` here is visible to headers() in a Server
  // Component. Setting it via res.headers.set() (the old code) only
  // reached the browser, so currentLang()'s x-url lookup silently never
  // saw it and fell back to the unreliable `referer` header instead.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-url', req.url);
  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // Storefront pages render per-request (host-based tenancy reads
  // `headers()`), and Next marks every dynamic response
  // `private, no-cache, no-store, max-age=0, must-revalidate`. The
  // `no-store` part is the problem: it disqualifies the page from the
  // browser's back/forward cache, so tapping Back re-runs the whole SSR +
  // API round trip instead of restoring the page instantly — on a phone
  // that's the difference between an instant Back and a 2-3 s reload, and
  // Lighthouse fails the page for it too.
  //
  // `private` is kept deliberately: the HTML carries per-visitor bits
  // (language cookie, which popup campaign was picked), so shared caches
  // and CDNs must still never store it. `max-age=0, must-revalidate`
  // means the browser revalidates on every normal navigation exactly as
  // before — only the bf-cache restriction goes away.
  res.headers.set('Cache-Control', 'private, max-age=0, must-revalidate');

  const lang = req.nextUrl.searchParams.get('lang');
  if (lang === 'bn' || lang === 'en') {
    res.cookies.set(LANG_COOKIE, lang, {
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      sameSite: 'lax',
    });
  }
  return res;
}

export const config = {
  // Run on pages, skip static assets + the API/image optimizer.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api).*)'],
};
