import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';

import { config } from './config/env.js';
import { logger } from './utils/logger.js';
import { connectMongo } from './config/mongo.js';
import { seedAdmin, seedMaster } from './config/seed.js';
import { startMonthlyExpenseCron } from './jobs/monthlyExpenses.js';
import { startCustomerSyncCron } from './jobs/customerSync.js';
import { startAutomationWorker } from './jobs/automationWorker.js';
import { startChildBirthdayCron } from './jobs/childBirthdayJob.js';
import { startReviewRequestCron } from './jobs/reviewRequestJob.js';
import { startCustomerInactiveCron } from './jobs/customerInactiveJob.js';
import { startCartAbandonedCron } from './jobs/cartAbandonedJob.js';
import { startCalendarEventCron } from './jobs/calendarEventJob.js';
import { startRecurringDateCron } from './jobs/recurringDateJob.js';
import { startPoTrackingCron } from './jobs/poTrackingJob.js';
import { startOrderEventsCron } from './jobs/orderEventsJob.js';
import { legacyProductImageRedirect } from './middleware/legacyProductImage.js';
import { startMirrorSyncCron } from './jobs/mirrorSyncJob.js';
import { startStatusSyncCron } from './jobs/statusSyncJob.js';
import { startWooWritebackWorker } from './jobs/wooWritebackJob.js';
import { storageRoot } from './services/mirror/imageMirror.service.js';
import router from './routes/index.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

const app = express();

// Trust the first proxy hop so req.hostname / req.ip reflect what the
// client actually sent, not the proxy's local interface. Critical for
// host-based tenancy (we read req.hostname) and for the activity
// log's accurate IP / geo capture. Set to a number / list when you
// have a known proxy chain.
app.set('trust proxy', 1);

// Helmet's default CORP blocks <img src> from a different origin (the React
// dev server on :5173 fetching a logo from :4000). Disable cross-origin
// resource policy on uploaded assets only.
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
// CORS: when host-based tenancy is on, any subdomain of BASE_DOMAIN
// is a valid origin (apex + arbitrary tenant slugs). We also keep
// allowing the explicit CORS_ORIGIN comma list so dev tunnels / local
// builds still work. The function form lets us pass-through requests
// without an Origin header (curl, server-to-server) too.
function buildCorsOrigin() {
  const explicit = (config.corsOrigin || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const wildcard = explicit.includes('*');
  const base = config.tenancy.enabled ? config.tenancy.baseDomain : '';
  if (wildcard && !base) return '*';
  return (origin, callback) => {
    if (!origin) return callback(null, true);
    if (wildcard) return callback(null, true);
    if (explicit.includes(origin)) return callback(null, true);
    if (base) {
      try {
        const host = new URL(origin).hostname.toLowerCase();
        if (host === base) return callback(null, true);
        if (host.endsWith(`.${base}`)) return callback(null, true);
      } catch {
        /* fall through to deny */
      }
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS`));
  };
}
app.use(cors({ origin: buildCorsOrigin(), credentials: true }));
app.use(compression());
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(morgan(config.nodeEnv === 'production' ? 'combined' : 'dev'));

// Public static for uploaded branding assets (logos / favicons) — no auth.
// Anything that should be private (PO documents) is served by an
// authenticated route, NOT through this static middleware.
const uploadsRoot = path.join(process.cwd(), 'uploads');
const brandingDir = path.join(uploadsRoot, 'branding');
fs.mkdirSync(brandingDir, { recursive: true });
// Every upload URL the portal/storefront emits carries a `?v=<mtime>`
// cache-buster (see the branding + page-image upload responses), so a
// given URL's bytes never change. Serve those immutable for a year
// instead of the 1d/7d default — repeat visits then skip the request
// entirely rather than paying a revalidation round-trip for the logo on
// every page of every session. A URL WITHOUT `?v=` could be overwritten
// in place, so it keeps the short, revalidating window.
const versionedCache = (res) => {
  if (!/[?&]v=/.test(res.req?.originalUrl || '')) return; // keep the mount's own maxAge
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
};

app.use(
  '/api/uploads/branding',
  express.static(brandingDir, {
    maxAge: '1d',
    etag: true,
    setHeaders: (res) => versionedCache(res),
  }),
);

// Mirrored images + per-company assets. Serves the whole storage
// root at /api/uploads so /api/uploads/<slug>/products/... resolves.
// Public (product/category images are public); the .gitignore inside
// keeps the tree out of git. Long cache + etag since filenames are
// content-deterministic (wooImageId-based).
app.use(
  '/api/uploads',
  express.static(storageRoot(), {
    maxAge: '7d',
    etag: true,
    index: false,
    setHeaders: (res) => versionedCache(res),
  }),
);

// Legacy numeric product-image URLs (pre-SEO-rename) redirect to their
// current filename. Sits between the static mount and the API router:
// files that still exist are served by static above at zero cost, and a
// miss gets resolved here instead of falling into the authenticated
// router and coming back as a baffling 401.
app.use('/api/uploads', legacyProductImageRedirect());

app.use('/api', router);

app.use(notFound);
app.use(errorHandler);

async function bootstrap() {
  try {
    await connectMongo();
    await seedMaster();
    await seedAdmin();
    startMonthlyExpenseCron();
    startCustomerSyncCron();
    startAutomationWorker();
    startChildBirthdayCron();
    startReviewRequestCron();
    startCustomerInactiveCron();
    startCartAbandonedCron();
    startCalendarEventCron();
    startRecurringDateCron();
    startPoTrackingCron();
    startOrderEventsCron();
    startMirrorSyncCron();
    startStatusSyncCron();
    startWooWritebackWorker();
  } catch (err) {
    logger.error(`[bootstrap] failed: ${err.message}`);
    process.exit(1);
  }
  app.listen(config.port, () => {
    logger.info(`BrainyBox API listening on http://localhost:${config.port}`);
  });
}

bootstrap();
