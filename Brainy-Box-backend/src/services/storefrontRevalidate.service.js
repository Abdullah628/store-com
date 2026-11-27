import { config } from '../config/env.js';

// Tells the Next.js storefront to drop its cached copy of a page (or a
// chrome fetch tag) right after the merchant saves it in the portal, so
// edits show up immediately instead of after the ISR window.
//
// Best-effort + non-blocking: any failure (storefront down, env not set)
// is swallowed — the page still refreshes on its normal ISR schedule.
//
// Config (env):
//   · REVALIDATE_SECRET — shared secret, must match the storefront's
//   · STOREFRONT_URL or STOREFRONT_PUBLIC_URL — base URL of the
//                         storefront. If neither is set we derive
//                         https://shop.<BASE_DOMAIN> for single-tenant
//                         installs.

function storefrontBaseUrl(companySlug) {
  // STOREFRONT_PUBLIC_URL is the one deployments already set (emails, the
  // blog writer and restock notices all use it); accept either name so
  // revalidation doesn't quietly no-op just because the newer variable is
  // missing.
  const configured = process.env.STOREFRONT_URL || process.env.STOREFRONT_PUBLIC_URL || '';
  if (configured) return configured.replace(/\/+$/, '');
  const base = config.tenancy.baseDomain;
  if (!base) return '';
  // Multi-tenant: <slug>.<base>. Single-tenant deployments usually serve
  // the storefront from shop.<base>; STOREFRONT_URL overrides either way.
  const host = companySlug ? `${companySlug}.${base}` : `shop.${base}`;
  return `https://${host}`;
}

export async function revalidateStorefront({ tag, path, companySlug } = {}) {
  const secret = process.env.REVALIDATE_SECRET || '';
  const base = storefrontBaseUrl(companySlug);
  if (!secret || !base) return; // not configured → silent no-op

  try {
    await fetch(`${base}/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidate-secret': secret,
      },
      body: JSON.stringify({ tag, path }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    /* best-effort — the storefront still revalidates on its ISR window */
  }
}
