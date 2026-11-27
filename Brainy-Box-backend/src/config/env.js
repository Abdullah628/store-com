import 'dotenv/config';

// Multi-tenant: per-company credentials live encrypted in MongoDB. The
// only env values that MUST be present are mongo + jwt + the master seed
// (so somebody can log in on first boot). Everything else is optional and
// only used as a one-shot seed for the legacy "BrainyBox" tenant via
// `node src/scripts/migrateTenant.js`.
const requireEnv = (key) => {
  const v = process.env[key];
  if (!v) console.warn(`[config] Missing required env var: ${key}`);
  return v;
};

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  // Absolute URL the backend is reachable at — used to build absolute
  // links for emails (logos, asset uploads). Falls back to the listening
  // port for local dev so emails render without setup.
  publicUrl:
    process.env.PUBLIC_URL ||
    `http://localhost:${parseInt(process.env.PORT || '4000', 10)}`,

  // ── Multi-tenant subdomain routing ───────────────────────────────
  // When enabled, the host the request arrived on decides the tenant.
  // For example, with BASE_DOMAIN=brainybox.app:
  //   · acme.brainybox.app → resolves to the "acme" company (by slug)
  //   · brainybox.app      → apex / master picker (no auto-tenant)
  //
  // `enabled` flips the whole feature off for local dev or
  // single-tenant installs. `baseDomain` is the suffix the middleware
  // strips off `req.hostname` to extract the slug. `apexHosts` is an
  // extra allow-list of hostnames that count as "apex" (e.g. www. or a
  // staging URL); the apex never auto-picks a tenant.
  tenancy: {
    enabled: process.env.TENANCY_HOSTBASED === 'true',
    baseDomain: (process.env.BASE_DOMAIN || '').toLowerCase().trim(),
    apexHosts: (process.env.APEX_HOSTS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    // Slug of the tenant served on the APEX domain itself (and www.<apex>).
    // Set this when one store lives on the bare domain (brainyboxbd.com)
    // instead of a <slug>.<base> subdomain. Empty = apex has no tenant
    // (master/picker takes over).
    apexTenantSlug: (process.env.APEX_TENANT_SLUG || '').toLowerCase().trim(),
    // The hostname merchants point their custom domain's CNAME at (the
    // Cloudflare custom-hostname / edge entry that forwards to our nginx).
    // Shown in the portal's "connect domain" instructions. e.g.
    // "cname.brainyboxbd.com".
    customDomainTarget: (process.env.CUSTOM_DOMAIN_TARGET || '')
      .toLowerCase()
      .trim(),
    // Slugs that look like a subdomain but should NEVER be resolved to
    // a tenant — they're reserved for infra / app surfaces. The
    // middleware treats hits on these as apex so the master picker
    // takes over.
    reservedSlugs: new Set(
      (process.env.RESERVED_SLUGS || 'www,admin,api,app,assets,static,cdn,help,docs,status,mail,ftp')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  },
  mockMode: process.env.MOCK_MODE === 'true',
  mock: {
    woo:
      process.env.MOCK_WOO === 'true' ||
      (process.env.MOCK_WOO !== 'false' && process.env.MOCK_MODE === 'true'),
    pathao:
      process.env.MOCK_PATHAO === 'true' ||
      (process.env.MOCK_PATHAO !== 'false' && process.env.MOCK_MODE === 'true'),
    steadfast:
      process.env.MOCK_STEADFAST === 'true' ||
      (process.env.MOCK_STEADFAST !== 'false' && process.env.MOCK_MODE === 'true'),
  },

  // ── Optional one-shot seed values for the legacy BrainyBox tenant ──
  // Only consumed by `migrateTenant.js`. Safe to omit on a fresh install.
  woo: {
    url: process.env.WOO_URL || '',
    consumerKey: process.env.WOO_CONSUMER_KEY || '',
    consumerSecret: process.env.WOO_CONSUMER_SECRET || '',
    version: process.env.WOO_VERSION || 'wc/v3',
    pageSize: Math.min(parseInt(process.env.WOO_PAGE_SIZE || '100', 10), 100),
    costMetaKey: process.env.WOO_COST_META_KEY || '_wc_cog_cost',
    pathaoConsignmentMetaKey:
      process.env.WOO_PATHAO_META_KEY || '_pathao_consignment_id',
  },
  wp: {
    username: process.env.WP_USERNAME || '',
    appPassword: process.env.WP_APP_PASSWORD || '',
  },
  pathao: {
    baseUrl: process.env.PATHAO_BASE_URL || 'https://api-hermes.pathao.com',
    clientId: process.env.PATHAO_CLIENT_ID || '',
    clientSecret: process.env.PATHAO_CLIENT_SECRET || '',
    username: process.env.PATHAO_USERNAME || '',
    password: process.env.PATHAO_PASSWORD || '',
    storeId: process.env.PATHAO_STORE_ID || '',
  },

  // Meta Graph API origin. Only ever overridden to point tests at a local
  // stand-in server; production always talks to graph.facebook.com.
  facebookGraph: {
    origin: (process.env.FACEBOOK_GRAPH_ORIGIN || 'https://graph.facebook.com').replace(/\/+$/, ''),
  },

  cache: {
    ttl: parseInt(process.env.CACHE_TTL_SECONDS || '300', 10),
  },
  inventory: {
    lowStockThreshold: parseInt(process.env.LOW_STOCK_THRESHOLD || '5', 10),
  },

  // ── Data mirror (WooCommerce + Pathao → MongoDB + local images) ────
  // One-way pull: WC/Pathao stay the source of truth. The sync engine
  // copies all data into Mirror* collections + downloads every image
  // to per-company folders under `storage.root`. Reads only switch to
  // the mirror when BOTH config.mirror.readFromDb is true AND the
  // company has mirrorEnabled=true — so rollout is per-tenant and
  // instantly reversible.
  mirror: {
    // Master kill-switch for reading from the DB mirror. When false,
    // every read stays live to WC/Pathao regardless of per-company flag.
    readFromDb: process.env.MIRROR_READ_FROM_DB !== 'false', // default ON
    // Run the scheduled background sync cron.
    scheduleEnabled: process.env.MIRROR_SCHEDULE !== 'false', // default ON
    // Incremental sync cadence (cron expr). Default every 10 min.
    incrementalCron: process.env.MIRROR_INCREMENTAL_CRON || '*/10 * * * *',
    // Full reconcile cadence (tombstones deletes). Default 03:30 daily.
    fullCron: process.env.MIRROR_FULL_CRON || '30 3 * * *',
    // Per-company concurrency when pulling sources / downloading images.
    concurrency: parseInt(process.env.MIRROR_CONCURRENCY || '4', 10),
    // Skip image downloads entirely (data-only mirror) when true.
    skipImages: process.env.MIRROR_SKIP_IMAGES === 'true',
  },

  // Local file storage root for mirrored images + company assets.
  // Per-company folders live at `<root>/<companySlug>/{products,
  // categories,pages,pathao}` and are served at /api/uploads/<slug>/...
  storage: {
    root: process.env.STORAGE_DIR || 'uploads',
  },

  auth: {
    mongoUri: requireEnv('MONGODB_URI'),
    jwtSecret: process.env.JWT_SECRET || 'change-me-in-production',
    jwtExpiry: process.env.JWT_EXPIRY || '7d',
    // Storefront customer-session JWT — deliberately a SEPARATE secret from
    // jwtSecret above (staff/portal auth). A customer-session token must be
    // cryptographically incapable of being accepted by requireAuth (staff
    // routes) even if someone tried to replay it there — using the same
    // secret would only rely on the `type` claim being checked correctly
    // everywhere, forever; a different secret makes cross-use fail
    // jwt.verify() outright. Long-lived by default since its whole purpose
    // is "remember this shopper's browser for next time."
    customerSessionSecret:
      process.env.CUSTOMER_SESSION_JWT_SECRET || 'change-me-customer-session-in-production',
    customerSessionExpiry: process.env.CUSTOMER_SESSION_JWT_EXPIRY || '30d',
    // Master account — auto-created on first boot if absent.
    masterEmail: process.env.BB_MASTER_EMAIL || '',
    masterPassword: process.env.BB_MASTER_PASSWORD || '',
    masterName: process.env.BB_MASTER_NAME || 'Master Admin',
    // Legacy single-tenant seed (only meaningful if BrainyBox company exists).
    seedAdminEmail: process.env.SEED_ADMIN_EMAIL || '',
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
    seedAdminName: process.env.SEED_ADMIN_NAME || 'Admin',
  },
};
