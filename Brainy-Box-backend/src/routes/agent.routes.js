import { Router } from 'express';
import {
  requireAgentApiKey,
  requireAgentAdminScope,
  requireAgentCustomerScope,
} from '../middleware/requireAgentKey.js';

import {
  listAgentProducts,
  getAgentProduct,
  createAgentProduct,
  updateAgentProduct,
  deleteAgentProduct,
} from '../controllers/agent/products.controller.js';

import {
  listAgentOrders,
  getAgentOrder,
  createAgentOrder,
  updateAgentOrder,
  archiveAgentOrder,
  unarchiveAgentOrder,
  addAgentOrderNote,
} from '../controllers/agent/orders.controller.js';

import {
  listAgentCustomers,
  getAgentCustomer,
  getAgentCustomerSelf,
  createAgentCustomer,
  updateAgentCustomer,
  updateAgentCustomerSelf,
  deleteAgentCustomer,
  addAgentChild,
  addAgentChildSelf,
  updateAgentChild,
  updateAgentChildSelf,
  deleteAgentChild,
  deleteAgentChildSelf,
} from '../controllers/agent/customers.controller.js';

import {
  listAgentCoupons,
  getAgentCouponByCode,
  createAgentCoupon,
  updateAgentCoupon,
  issueAgentCoupon,
} from '../controllers/agent/coupons.controller.js';

import {
  listAgentCarts,
  getAgentCart,
  getAgentCartSelf,
  archiveAgentCart,
  restoreAgentCart,
} from '../controllers/agent/carts.controller.js';

import { getAgentDashboard } from '../controllers/agent/dashboard.controller.js';
import { listCapital, getBalance, getBusinessValue } from '../controllers/capital.controller.js';
import { agentSearch } from '../controllers/agent/search.controller.js';

const router = Router();

// Every route here is authenticated by the X-Agent-Api-Key header, not the
// staff JWT — see requireAgentKey.js. requireAgentApiKey also resolves
// req.agentScope ('admin' | 'customer') and, for customer scope,
// req.agentCustomer (the Customer doc matched by X-Agent-Customer-Phone).
router.use(requireAgentApiKey);

// ─── Search ──────────────────────────────────────────────────────────
// One aggregated, capped lookup across products/orders/customers/coupons —
// see search.controller.js for why this exists (no portal equivalent).
router.get('/search', agentSearch);

// ─── Products ────────────────────────────────────────────────────────
// Catalog reads are open to both scopes; writes are company-wide and
// therefore admin-only.
router.get('/products', listAgentProducts);
router.get('/products/:id', getAgentProduct);
router.post('/products', requireAgentAdminScope, createAgentProduct);
router.patch('/products/:id', requireAgentAdminScope, updateAgentProduct);
router.delete('/products/:id', requireAgentAdminScope, deleteAgentProduct);

// ─── Orders ──────────────────────────────────────────────────────────
// Reads are allowed in customer scope too, but listAgentOrders/getAgentOrder
// hard-filter/verify ownership against req.agentCustomer internally — see
// orders.controller.js. Writes are admin-only.
router.get('/orders', listAgentOrders);
router.get('/orders/:id', getAgentOrder);
router.post('/orders', requireAgentAdminScope, createAgentOrder);
router.patch('/orders/:id', requireAgentAdminScope, updateAgentOrder);
router.post('/orders/:id/archive', requireAgentAdminScope, archiveAgentOrder);
router.post('/orders/:id/unarchive', requireAgentAdminScope, unarchiveAgentOrder);
router.post('/orders/:id/notes', requireAgentAdminScope, addAgentOrderNote);

// ─── Customers (+ children) ─────────────────────────────────────────
// "/me" routes MUST be registered before "/:id" — otherwise Express would
// match a literal "me" as the :id param on the customer-scope routes.
router.get('/customers/me', requireAgentCustomerScope, getAgentCustomerSelf);
router.patch('/customers/me', requireAgentCustomerScope, updateAgentCustomerSelf);
router.post('/customers/me/children', requireAgentCustomerScope, addAgentChildSelf);
router.patch('/customers/me/children/:childId', requireAgentCustomerScope, updateAgentChildSelf);
router.delete('/customers/me/children/:childId', requireAgentCustomerScope, deleteAgentChildSelf);

router.get('/customers', requireAgentAdminScope, listAgentCustomers);
router.get('/customers/:id', requireAgentAdminScope, getAgentCustomer);
router.post('/customers', requireAgentAdminScope, createAgentCustomer);
router.patch('/customers/:id', requireAgentAdminScope, updateAgentCustomer);
router.delete('/customers/:id', requireAgentAdminScope, deleteAgentCustomer);
router.post('/customers/:id/children', requireAgentAdminScope, addAgentChild);
router.patch('/customers/:id/children/:childId', requireAgentAdminScope, updateAgentChild);
router.delete('/customers/:id/children/:childId', requireAgentAdminScope, deleteAgentChild);

// ─── Coupons ─────────────────────────────────────────────────────────
// Code lookup is open to both scopes: admin gets the raw coupon, customer
// scope gets an eligibility check for themselves (see coupons.controller).
router.get('/coupons/code/:code', getAgentCouponByCode);
router.get('/coupons', requireAgentAdminScope, listAgentCoupons);
router.post('/coupons', requireAgentAdminScope, createAgentCoupon);
router.patch('/coupons/:id', requireAgentAdminScope, updateAgentCoupon);
router.post('/coupons/issue', requireAgentAdminScope, issueAgentCoupon);

// ─── Carts ───────────────────────────────────────────────────────────
router.get('/carts/me', requireAgentCustomerScope, getAgentCartSelf);
router.get('/carts', requireAgentAdminScope, listAgentCarts);
router.get('/carts/:id', requireAgentAdminScope, getAgentCart);
router.post('/carts/:id/archive', requireAgentAdminScope, archiveAgentCart);
router.post('/carts/:id/restore', requireAgentAdminScope, restoreAgentCart);

// ─── Dashboard / Finance ─────────────────────────────────────────────
// Company-wide analytics and cash/inventory figures — admin scope only,
// always (a customer-scoped caller never sees these regardless of query
// params, matching the middleware's own contract).
router.get('/dashboard', requireAgentAdminScope, getAgentDashboard);
router.get('/finance/capital', requireAgentAdminScope, listCapital);
router.get('/finance/balance', requireAgentAdminScope, getBalance);
router.get('/finance/business-value', requireAgentAdminScope, getBusinessValue);

export default router;
