# BrainyBox Storefront

The public, customer-facing Next.js app for every BrainyBox tenant.

- One Next.js install, many tenants — the active tenant is decided by the
  request's `Host` header.
- Reads products / categories / search from the BrainyBox backend's
  `/api/public/storefront/*` endpoints.
- Server-rendered HTML on every page → SEO friendly.

## Local dev

```bash
# 1. Install
cd storefront
npm install

# 2. Backend must be running on :4000 (or set BACKEND_URL)
# In another terminal:
cd ../backend && npm run dev

# 3. Set a fallback tenant slug so localhost:3000 works without subdomain
echo "DEV_FALLBACK_TENANT_SLUG=acme" >> .env
echo "BASE_DOMAIN=localhost" >> .env
echo "BACKEND_URL=http://localhost:4000/api" >> .env

# 4. Start the storefront
npm run dev
# Visit http://localhost:3000 — it'll resolve to the "acme" tenant
# Or visit http://acme.localhost:3000 directly for subdomain routing
```

## Pre-flight checklist before going live

1. The active tenant company in BrainyBox has `storefrontEnabled: true`.
2. The tenant has a working WooCommerce integration (products fetch
   returns data).
3. Wildcard DNS `*.yourdomain.com` points at this server.
4. Wildcard TLS is in place (Cloudflare Universal SSL or certbot).
5. Nginx routes `acme.yourdomain.com/admin/*` → portal, everything else
   → this storefront on :3000.

## Architecture quick map

- `app/page.tsx` — home page (hero + featured products + categories)
- `app/products/[slug]/page.tsx` — product detail with JSON-LD
- `app/categories/[slug]/page.tsx` — category listing
- `app/shop/page.tsx` — all-products listing with sort
- `app/search/page.tsx` — keyword search results
- `app/sitemap.ts` + `app/robots.ts` — per-tenant SEO files
- `lib/tenant.ts` — host → slug + URL helpers
- `lib/api.ts` — server-side fetcher with X-Tenant-Slug forwarding
- `lib/seo.ts` — JSON-LD builders (Product / Organization / etc.)

## Caching strategy

| Route                | Revalidate | Source TTL (backend cache) |
|----------------------|------------|----------------------------|
| `/` (home)           | 5 min      | 5 min                      |
| `/shop`              | 5 min      | 5 min                      |
| `/products/[slug]`   | 1 min      | 1 min                      |
| `/categories`        | 10 min     | 10 min                     |
| `/categories/[slug]` | 5 min      | 5 min                      |
| `/search`            | none       | none                       |
| `/sitemap.xml`       | 1 hr       | 5 min                      |
| `/robots.txt`        | per-request| 5 min                      |
