import { config } from '../config/env.js';
import { Company } from '../models/company.model.js';
import { companyIdForDomain } from '../services/customDomain.service.js';

// Extract the candidate slug from a hostname. Returns `null` when
// the host is the apex domain itself, when host-based tenancy is
// disabled, when the slug is in the reserved list (`www`, `admin`,
// etc.), or when the host doesn't end with the configured base
// domain (e.g. somebody hit the IP directly or an unrelated host).
//
// Why static rules and not a DB lookup here: we want this to be
// safe to call thousands of times per second without DB load. The
// actual Company lookup happens in `resolveTenantFromHost()` only
// when this returns a non-null slug.
function extractSlugFromHost(host) {
  if (!config.tenancy.enabled) return null;
  if (!host) return null;
  const hostname = String(host).toLowerCase().split(':')[0]; // strip port
  const base = config.tenancy.baseDomain;
  if (!base) return null;
  const apexSlug = config.tenancy.apexTenantSlug;
  // Apex hits (the bare domain, `www.<base>`, or any configured apex host):
  // serve the apex tenant when one is configured, otherwise fall through to
  // the master / picker UI (null).
  if (
    hostname === base ||
    hostname === `www.${base}` ||
    config.tenancy.apexHosts.includes(hostname)
  ) {
    return apexSlug || null;
  }
  // Must be `<something>.<base>` to count as a tenant subdomain.
  const suffix = `.${base}`;
  if (!hostname.endsWith(suffix)) return null;
  const prefix = hostname.slice(0, -suffix.length);
  // Disallow nested subdomains for now (e.g. `dev.acme.brainybox.app`).
  // Operators can opt into supporting them later by relaxing this.
  if (prefix.includes('.')) return null;
  // Reserved slugs route to apex / picker. The master / admin UI
  // lives there; we never want `admin.brainybox.app` to be a tenant.
  if (config.tenancy.reservedSlugs.has(prefix)) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(prefix)) return null;
  return prefix;
}

// Resolve the host to a Company doc. Populates `req.tenantSlug` and
// `req.hostCompany` so downstream middleware can read them without
// re-doing the DB lookup. Failures (unknown slug, inactive company)
// are recorded on `req` but DON'T 4xx the request — the auth layer
// still needs to fire so unauthenticated visitors get the login
// page instead of a 404. The hard-reject decision lives in
// `requireAuth` which has the full context.
// Header-based tenant override. Used when the SPA and API live on
// different subdomains — the SPA forwards its own hostname-derived
// slug via X-Tenant-Slug so the API can still identify the tenant.
// We accept the header only when host-based resolution didn't pick
// up a tenant on its own (host always wins, by design).
function slugFromHeader(req) {
  const raw = (req.headers['x-tenant-slug'] || '').toString().trim().toLowerCase();
  if (!raw) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(raw)) return null;
  if (config.tenancy.reservedSlugs.has(raw)) return null;
  return raw;
}

export async function resolveTenantFromHost(req, _res, next) {
  try {
    const hostSlug = extractSlugFromHost(req.hostname || req.headers.host);
    const headerSlug = slugFromHeader(req);

    // Try the host-derived slug first (it wins by design), but if it
    // doesn't map to a real company, fall back to the X-Tenant-Slug
    // header. This matters when the storefront is served from a host
    // whose subdomain ISN'T the company slug (e.g. shop.brainyboxbd.com
    // for the "portal" company): host extraction yields "shop", which
    // has no company, so we use the slug the storefront forwarded.
    let slug = null;
    let company = null;
    for (const candidate of [hostSlug, headerSlug]) {
      if (!candidate || candidate === slug) continue;
      const found = await Company.findOne({ slug: candidate, isActive: true }).lean();
      if (found) {
        slug = candidate;
        company = found;
        break;
      }
      // Remember the first looked-up slug so a clean 404 is still possible
      // when neither candidate resolves.
      if (!slug) slug = candidate;
    }

    // Custom-domain fallback: when the host isn't one of our own subdomains
    // (so no slug matched), it may be a merchant's VERIFIED custom domain
    // (e.g. mystore.com). Look it up by the full hostname and resolve the
    // owning company. Only runs when the slug paths didn't already match, so
    // it adds no DB cost to normal subdomain traffic.
    if (!company) {
      // Candidate hosts, most-specific first. `X-Forwarded-Host` carries the
      // real visitor host when the storefront makes a server-to-server API
      // call (its own req.headers.host would be the backend's host).
      const candidates = [
        req.headers['x-forwarded-host'],
        req.hostname,
        req.headers.host,
      ]
        .map((h) => String(h || '').toLowerCase().split(',')[0].trim().split(':')[0])
        .filter(Boolean);
      for (const rawHost of candidates) {
        const domainCompanyId = await companyIdForDomain(rawHost);
        if (!domainCompanyId) continue;
        const found = await Company.findOne({
          _id: domainCompanyId,
          isActive: true,
        }).lean();
        if (found) {
          company = found;
          slug = found.slug;
          break;
        }
      }
    }

    req.tenantSlug = slug;
    req.hostCompany = company || null;
    // Distinct flag so the auth layer can return a clean 404 for a
    // valid-looking but unknown slug, rather than letting it fall
    // through to apex behaviour.
    req.tenantSlugKnown = !!company;
    next();
  } catch (err) {
    req.tenantSlug = null;
    req.hostCompany = null;
    next();
  }
}
