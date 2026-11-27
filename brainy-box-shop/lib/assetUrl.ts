/**
 * Normalize an uploaded-asset URL so it loads from any environment.
 *
 * The backend returns absolute URLs for uploaded branding/media (logo,
 * favicon, banners, OG images) built from its own PUBLIC_URL.
 *
 *   · In DEV that PUBLIC_URL is `http://localhost:4000`, which is
 *     unreachable from a dev tunnel or a phone. We rewrite ONLY those
 *     localhost URLs to the RELATIVE `/api/uploads/…` path so Next's dev
 *     `/api` proxy serves them from whatever host the browser is on.
 *
 *   · In PRODUCTION the URL is a real public host (e.g.
 *     `https://api.brainyboxbd.com/api/uploads/…`) which the browser can
 *     fetch directly. We must NOT relativize those — the storefront host
 *     (`shop.…`) does not necessarily proxy `/api/uploads`, so a relative
 *     path would 404. Leave real absolute hosts untouched.
 *
 * External absolute URLs (a CDN / WooCommerce image) are also left as-is.
 */
export function assetSrc(url?: string | null): string {
  const s = String(url || '').trim();
  if (!s) return '';
  // Already relative — use as-is.
  if (s.startsWith('/')) return s;
  // ONLY rewrite localhost / 127.0.0.1 upload URLs (the dev case) to a
  // relative path. Real public hosts stay absolute so they load directly.
  const m = s.match(
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/api\/uploads\/.*)$/i,
  );
  if (m) return m[1];
  return s;
}
