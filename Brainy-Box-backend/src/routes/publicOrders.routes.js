import { Router } from 'express';
import { createPublicOrder } from '../controllers/publicOrders.controller.js';

// Public guest-checkout order creation. Mounted before requireAuth so
// storefront visitors can place orders without logging in. Tenant comes
// from req.hostCompany (resolveTenantFromHost).
const router = Router();

router.post('/orders', createPublicOrder);

export default router;
