import type { NextConfig } from 'next';
import path from 'node:path';

/**
 * Multi-tenant storefront config.
 *
 * Per-tenant images come from each merchant's WooCommerce instance, so we
 * can't whitelist a fixed remotePatterns list at build time. Two strategies
 * coexist:
 *
 *   - During local dev we whitelist a generous "any HTTPS host" pattern so
 *     trying tenants on the fly Just Works. Acceptable because the dev
 *     surface is internal only.
 *
 *   - In production we also accept any HTTPS host. Next/Image proxies the
 *     fetch through our own server so the SSRF surface is bounded; we
 *     mitigate further by setting `unoptimized` paths for unknown domains
 *     via the loader, OR by configuring a strict remotePatterns list at
 *     deploy time once the tenant set is stable.
 *
 * Revisit this once we have > 10 tenants and a known image-host set.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,

  // Client-side Router Cache tuning. The shop's filter/sort navigations are
  // soft navigations (router.replace) to dynamic, param-driven URLs. Next's
  // default Router Cache can serve a STALE cached RSC tree for a
  // just-visited filtered URL — which shows up as the grid not updating and
  // the page feeling "stuck" until a hard reload. Setting the dynamic stale
  // time to 0 makes every filter navigation fetch a fresh tree, so the grid
  // always reflects the current filters. (Static/prefetched pages keep a
  // short cache for snappy back/forward.)
  experimental: {
    staleTimes: {
      dynamic: 0,
      static: 180,
    },
    // Ship the stylesheet INSIDE the HTML instead of as a separate
    // <link rel="stylesheet">. That file is render-blocking: on a phone the
    // browser downloads the page, discovers the CSS, and only then makes a
    // second round trip for it before drawing anything — Lighthouse put
    // that at ~0.6 s on every page. Inlined, it arrives with the document.
    // The cost is ~17 KB (compressed) more per HTML response and no
    // cross-page CSS cache; for a mobile-first store whose visitors mostly
    // land from an ad and view a few pages, the first paint matters more.
    inlineCss: true,
  },

  // Pin the workspace root to this directory. Without this, Next.js
  // walks up the tree looking for a lockfile and may pick an unrelated
  // package-lock.json (e.g. one accidentally created in C:/projects/),
  // which produces a noisy warning and can break file tracing.
  outputFileTracingRoot: path.resolve(__dirname),

  // Tenancy is hostname-driven — the storefront app receives the Host
  // header and resolves the tenant from it. Trailing slashes off so
  // canonical URLs match what we emit in JSON-LD.
  trailingSlash: false,

  // Allow any HTTPS image. See note above. Locked to https:// only —
  // http:// is rejected so a mis-configured tenant can't serve mixed
  // content.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      // Local dev only: the backend serves uploaded assets (logo,
      // banners) over http://localhost:4000. Allow http on localhost
      // so next/image can optimise them during development. Production
      // stays https-only — this pattern is not added when built for prod.
      ...(process.env.NODE_ENV === 'development'
        ? [
            {
              protocol: 'http' as const,
              hostname: 'localhost',
            },
            {
              protocol: 'http' as const,
              hostname: '127.0.0.1',
            },
          ]
        : []),
    ],
    // Serve modern formats — AVIF first (best compression), WebP
    // fallback. Cuts mobile image payload ~30-50% vs JPEG/PNG, which
    // is the single biggest LCP win on a phone.
    formats: ['image/avif', 'image/webp'],
    // Breakpoints next/image generates srcset entries for. Tuned for
    // a mobile-first storefront (lots of 360-414px phones) up through
    // desktop. Keeps the candidate set small so the browser picks a
    // tight fit without over-generating.
    deviceSizes: [360, 414, 640, 750, 828, 1080, 1200, 1920],
    imageSizes: [64, 96, 128, 200, 256, 384],
    // Allowed quality levels. IMPORTANT: in Next 15 an <Image> whose
    // `quality` isn't in this list FAILS to render — so this must
    // include 75 (next/image's built-in default, used by any <Image>
    // with no explicit quality) plus every value our code passes.
    qualities: [50, 65, 75, 80, 100],
    // 30-day minimum cache so optimised images aren't re-encoded on
    // every request (they're content-addressed by the WC image id).
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },

  // `/product/<slug>` (singular) was WooCommerce's default single-product
  // permalink on the old WP site. This storefront uses `/products/<slug>`
  // (plural) — redirect the legacy singular form so old indexed links,
  // shares, and ads still land on the same product page instead of 404ing.
  // Permanent (308) since /products/<slug> is the one true canonical URL
  // (see the `alternates.canonical` set in app/products/[slug]/page.tsx).
  async redirects() {
    return [
      {
        source: '/product/:slug',
        destination: '/products/:slug',
        permanent: true,
      },
    ];
  },

  // Proxy /api/* requests during dev to the backend on :4000 so the
  // storefront can call the BrainyBox API as same-origin during local
  // development. In production Nginx handles this; here we let Next.js
  // do it so `fetch('/api/public/storefront/info')` works without CORS.
  async rewrites() {
    if (process.env.NODE_ENV !== 'development') return [];
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.BACKEND_URL || 'http://localhost:4000/api'}/:path*`,
      },
    ];
  },

  // Headers shared by every route. Security-first defaults; storefront
  // content is non-interactive so a strict CSP is feasible — we'll
  // tighten it in Phase 4 once the JS bundle is stable.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Allow the portal page-editor to embed the storefront in an
          // iframe for live preview. We use CSP `frame-ancestors`
          // (the modern replacement for X-Frame-Options) instead of a
          // blanket SAMEORIGIN so the portal — which runs on a
          // different origin (localhost:5173 or a *.devtunnels.ms
          // host) — can frame it. Everyone else is still blocked.
          // Override PREVIEW_FRAME_ANCESTORS in production to your real
          // portal domain.
          {
            key: 'Content-Security-Policy',
            value: `frame-ancestors 'self' ${
              process.env.PREVIEW_FRAME_ANCESTORS ||
              'http://localhost:5173 https://*.devtunnels.ms'
            };`,
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
      // Long-lived immutable cache for content-addressed build assets
      // (filenames carry a content hash, so they're safe to cache for a
      // year). Fixes Lighthouse's "serve static assets with an efficient
      // cache policy" for repeat visitors.
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      // Lead-popup artwork. File names carry a version (…-v1.webp), so a
      // changed image gets a new name and these can be cached for a year.
      {
        source: '/popup/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      // Next's optimized image endpoint — cache hard at the edge/browser.
      {
        source: '/_next/image',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
