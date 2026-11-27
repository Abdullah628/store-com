import { Router } from 'express';
import { config } from '../config/env.js';
import { pingWoo } from '../services/woo.service.js';
import { pingPathao } from '../services/pathao.service.js';
import { pingSteadfast } from '../services/steadfast.service.js';
import {
  requireAuth,
  requireCompany,
} from '../middleware/requireAuth.js';
import { resolveTenantFromHost } from '../middleware/tenantFromHost.js';
import { attachCustomerSession } from '../middleware/customerSession.js';
import { wooDisconnected } from '../utils/tenantContext.js';
import authRoutes from './auth.routes.js';
import agentRoutes from './agent.routes.js';
import facebookAdsRoutes from './facebookAds.routes.js';
import {
  getMarketingDashboard,
  getMarketingReport,
} from '../controllers/marketing.controller.js';
import { handleCallback as facebookAdsCallback } from '../controllers/facebookAds.controller.js';
import companiesRoutes from './companies.routes.js';
import myCompanyRoutes from './myCompany.routes.js';
import dashboardRoutes from './dashboard.routes.js';
import productsRoutes from './products.routes.js';
import ordersRoutes from './orders.routes.js';
import deliveriesRoutes from './deliveries.routes.js';
import pathaoRoutes from './pathao.routes.js';
import steadfastRoutes from './steadfast.routes.js';
import expensesRoutes from './expenses.routes.js';
import costLotsRoutes from './costLots.routes.js';
import stockAdjustmentsRoutes from './stockAdjustments.routes.js';
import productPackagesRoutes from './productPackages.routes.js';
import notificationsRoutes from './notifications.routes.js';
import orderStatusesRoutes from './orderStatuses.routes.js';
import capitalRoutes from './capital.routes.js';
import usersRoutes from './users.routes.js';
import vendorsRoutes from './vendors.routes.js';
import purchaseOrdersRoutes from './purchaseOrders.routes.js';
import emailRoutes from './email.routes.js';
import messagingRoutes from './messaging.routes.js';
import customersRoutes from './customers.routes.js';
import automationsRoutes from './automations.routes.js';
import blogPostsRoutes from './blogPosts.routes.js';
import contactMessagesRoutes from './contactMessages.routes.js';
import policiesRoutes from './policies.routes.js';
import pageContentRoutes from './pageContent.routes.js';
import seoRoutes from './seo.routes.js';
import trackingSetupRoutes from './trackingSetup.routes.js';
import aiAnalysisRoutes from './aiAnalysis.routes.js';
import mirrorRoutes from './mirror.routes.js';
import customDomainRoutes from './customDomain.routes.js';
import publicTrackingRoutes from './publicTracking.routes.js';
import publicStorefrontRoutes from './publicStorefront.routes.js';
import publicOrdersRoutes from './publicOrders.routes.js';
import publicCouponsRoutes from './publicCoupons.routes.js';
import couponsRoutes from './coupons.routes.js';
import cartsRoutes from './carts.routes.js';
import popupCampaignsRoutes from './popupCampaigns.routes.js';
import activityLogRoutes from './activityLog.routes.js';
import { activityLogger } from '../middleware/activityLogger.js';

const router = Router();

// Resolve host → tenant slug / Company BEFORE any auth middleware so
// requireAuth can apply the "subdomain wins" rule. No-op when
// TENANCY_HOSTBASED is unset. Also runs before public routes so a
// tenant-scoped tracking page on acme.brainybox.app can read
// req.hostCompany without a JWT.
router.use(resolveTenantFromHost);
// Soft-optional — sets req.customerSession when a storefront shopper's
// session cookie is present, null otherwise. Harmless no-op for staff
// portal requests (they never carry this cookie).
router.use(attachCustomerSession);

router.get('/health', (req, res) =>
  res.json({ ok: true, ts: Date.now(), tenantSlug: req.tenantSlug || null }),
);

router.get('/meta', requireAuth, async (req, res) => {
  // When Woo is intentionally disconnected (standalone mode), skip the live
  // ping — it's meant to be unreachable — and report 'disconnected' so the
  // portal doesn't show the "WooCommerce unreachable" warning.
  const wooOff = wooDisconnected();
  const [wooOk, pathaoOk, steadfastOk] = await Promise.all([
    wooOff ? Promise.resolve(false) : pingWoo(),
    pingPathao(),
    pingSteadfast(),
  ]);
  const sourceStatus = (mockFlag, ok) => {
    if (mockFlag) return 'mock';
    return ok ? 'live' : 'down';
  };
  res.json({
    mockMode: config.mockMode,
    nodeEnv: config.nodeEnv,
    sources: {
      woo: wooOff ? 'disconnected' : sourceStatus(config.mock.woo, wooOk),
      pathao: sourceStatus(config.mock.pathao, pathaoOk),
      steadfast: sourceStatus(config.mock.steadfast, steadfastOk),
    },
    company: req.company ? req.company.toJSON() : null,
    isMaster: req.isMaster,
    ts: Date.now(),
  });
});

router.use('/auth', authRoutes);

// Public order tracking. Mounted BEFORE requireAuth so customers can
// hit it without a login. Takes consignment_id + phone as proof.
router.use('/public', publicTrackingRoutes);

// Storefront public read API — mounted BEFORE requireAuth so
// unauthenticated visitors on the Next.js storefront can hit it.
// Tenant comes from req.hostCompany (set by resolveTenantFromHost).
router.use('/public/storefront', publicStorefrontRoutes);

// Public guest checkout (storefront order creation). Also before requireAuth.
router.use('/public', publicOrdersRoutes);

// Public coupon validation for the storefront checkout's CouponField.
router.use('/public/coupons', publicCouponsRoutes);

// External "agent" API (delivery/support partners) — its OWN auth
// (X-Agent-Api-Key, per-company) is applied inside agent.routes.js, not
// requireAuth. Mounted before the JWT gate for the same reason as /public/*.
router.use('/agent', agentRoutes);

// Facebook's OAuth redirect lands here directly on the user's BROWSER —
// there's no Authorization header to check (it's Facebook's server
// redirecting, not our own SPA calling in), so this one route
// self-authenticates via the signed `state` param instead of requireAuth.
// The rest of the Facebook Ads API (connect-url, status, insights, …) is
// mounted below, after requireAuth, like any other tenant route.
router.get('/facebook-ads/callback', facebookAdsCallback);

// Everything below requires a valid JWT.
router.use(requireAuth);

// Audit every authenticated mutation (no-op on GETs and on noisy paths).
router.use(activityLogger);

// User management — master sees all, owner sees their company. Permission
// checks are inside the controller. No requireCompany so master can use it
// before picking a company.
router.use('/users', usersRoutes);

// Master-only company CRUD. Does NOT require an active company since the
// master may be using this page to create the very first company.
router.use('/companies', companiesRoutes);

// Profile dropdown — read/edit the user's OWN active company. Requires
// an active tenant context (master must switch in first).
router.use('/company/me', requireCompany, myCompanyRoutes);

// All tenant-scoped data routes require an active company. Master users
// who haven't switched into a company yet get a 409 with a clear message.
router.use('/dashboard', requireCompany, dashboardRoutes);
router.use('/products', requireCompany, productsRoutes);
router.use('/orders', requireCompany, ordersRoutes);
router.use('/order-statuses', requireCompany, orderStatusesRoutes);
router.use('/deliveries', requireCompany, deliveriesRoutes);
router.use('/pathao', requireCompany, pathaoRoutes);
router.use('/steadfast', requireCompany, steadfastRoutes);
router.use('/expenses', requireCompany, expensesRoutes);
router.use('/cost-lots', requireCompany, costLotsRoutes);
router.use('/stock-adjustments', requireCompany, stockAdjustmentsRoutes);
router.use('/product-packages', requireCompany, productPackagesRoutes);
router.use('/notifications', requireCompany, notificationsRoutes);
router.use('/capital', requireCompany, capitalRoutes);
router.use('/vendors', requireCompany, vendorsRoutes);
router.use('/purchase-orders', requireCompany, purchaseOrdersRoutes);
router.use('/email', requireCompany, emailRoutes);
router.use('/messaging', requireCompany, messagingRoutes);
router.use('/facebook-ads', requireCompany, facebookAdsRoutes);
// Marketing dashboard — ad spend joined to the portal's own order
// data, so sales are counted from real orders rather than Meta's
// pixel attribution.
router.get('/marketing/dashboard', requireCompany, getMarketingDashboard);
router.get('/marketing/report', requireCompany, getMarketingReport);
router.use('/customers', requireCompany, customersRoutes);
router.use('/coupons', requireCompany, couponsRoutes);
router.use('/carts', requireCompany, cartsRoutes);
router.use('/popup-campaigns', requireCompany, popupCampaignsRoutes);
router.use('/automations', requireCompany, automationsRoutes);
router.use('/blog-posts', requireCompany, blogPostsRoutes);
router.use('/contact-messages', requireCompany, contactMessagesRoutes);
router.use('/policies', requireCompany, policiesRoutes);
router.use('/page-content', requireCompany, pageContentRoutes);
router.use('/seo', requireCompany, seoRoutes);
router.use('/tracking-setup', requireCompany, trackingSetupRoutes);
router.use('/ai-analysis', requireCompany, aiAnalysisRoutes);
router.use('/mirror', requireCompany, mirrorRoutes);
router.use('/domains', requireCompany, customDomainRoutes);
// Activity log — does NOT require an active company. Masters can read
// their own actions globally; tenant-scoped users get scoped by the
// controller. The middleware that fills the log lives at line 67.
router.use('/activity-log', activityLogRoutes);

export default router;
