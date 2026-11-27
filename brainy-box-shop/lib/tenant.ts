import { headers } from 'next/headers';
import type { TenantInfo } from './types';

/**
 * Strip the tenant slug from the incoming request's hostname.
 *
 * Returns `null` for:
 *   - The apex domain itself (yourdomain.com)
 *   - Reserved subdomains (www, admin, api, ...)
 *   - Hostnames that don't end in BASE_DOMAIN
 *   - Local dev when DEV_FALLBACK_TENANT_SLUG isn't set and we're on
 *     plain localhost
 */
export function extractSlug(host: string | null | undefined): string | null {
  if (!host) return null;
  const hostname = host.toLowerCase().split(':')[0];

  const baseDomain = (process.env.BASE_DOMAIN || '').toLowerCase().trim();
  const reserved = new Set(
    (process.env.RESERVED_SLUGS || 'www,admin,api,app,assets,static,cdn,help,docs,status,mail,ftp')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const devFallback = (process.env.DEV_FALLBACK_TENANT_SLUG || '').toLowerCase().trim();
  // Which tenant the APEX domain itself serves. Set this when one store
  // lives on the bare domain (e.g. brainyboxbd.com) instead of a
  // `<slug>.<base>` subdomain. Also covers `www.<base>`. Empty = the apex
  // has no store (master/picker behaviour).
  const apexSlug = (process.env.APEX_TENANT_SLUG || '').toLowerCase().trim();

  // Local dev escape hatch: when running on plain localhost / 127.0.0.1
  // with no subdomain, use the dev fallback slug so the storefront
  // can be tested without setting up *.localhost.
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return devFallback || null;
  }

  if (!baseDomain) return null;
  // Apex (bare domain) or www.<apex> → the store configured for the apex.
  if (hostname === baseDomain || hostname === `www.${baseDomain}`) {
    return apexSlug || null;
  }

  const suffix = `.${baseDomain}`;
  if (!hostname.endsWith(suffix)) return null;

  const prefix = hostname.slice(0, -suffix.length);
  if (prefix.includes('.')) return null;
  if (reserved.has(prefix)) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(prefix)) return null;

  return prefix;
}

/**
 * Server-only — reads the active request's Host header and extracts
 * the tenant slug. Wrap in cache() at the call site if you want
 * once-per-request memoisation.
 */
export async function currentSlug(): Promise<string | null> {
  const h = await headers();
  return extractSlug(h.get('host'));
}

/**
 * Server-only — build the canonical origin (scheme://host) for the
 * current tenant. Used to emit canonical URLs in <head> and to
 * generate absolute URLs in JSON-LD / OpenGraph tags.
 */
export async function currentOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get('host') || '';
  // x-forwarded-proto is what Nginx / Cloudflare set; fall back to
  // 'https' in production and 'http' in dev.
  const proto =
    h.get('x-forwarded-proto') ||
    (process.env.NODE_ENV === 'production' ? 'https' : 'http');
  return `${proto}://${host}`;
}

/**
 * Build the absolute URL for any storefront path. The canonical link
 * in <head> and the canonical URLs in JSON-LD both go through this so
 * a single place defines what "this page's URL" means.
 */
export async function absoluteUrl(path: string): Promise<string> {
  const origin = await currentOrigin();
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${clean}`;
}

/**
 * Type guard helpers — narrows the published / unpublished union from
 * the API so consumers don't have to repeat the check.
 */
export function isPublished(
  info: TenantInfo,
): info is Extract<TenantInfo, { published: true }> {
  return info.published === true;
}
