import { Router } from 'express';
import {
  listStores,
  listCities,
  listZones,
  listAreas,
  calcPrice,
  shipOrder,
  trackConsignment,
  trackConsignmentTimeline,
  diagnostic,
  invoiceStats,
  invoiceList,
  invoiceAll,
  invoiceDetail,
  invoicePdf,
  merchantOrderList,
  merchantOrderAll,
  merchantOrderDetail,
  cancelConsignment,
  editConsignment,
  merchantPrice,
  merchantOrderPod,
  merchantOrderStats,
  merchantOrderStatsByDate,
  merchantOrderSummary,
} from '../controllers/pathao.controller.js';

const router = Router();

router.get('/diagnostic', diagnostic);
router.get('/stores', listStores);
router.get('/cities', listCities);
router.get('/cities/:cityId/zones', listZones);
router.get('/zones/:zoneId/areas', listAreas);
router.post('/price', calcPrice);
router.post('/ship/:orderId', shipOrder);
router.get('/track/:consignmentId', trackConsignment);
// Granular activity log — every event Pathao recorded for the
// consignment, oldest → newest. Powers the detailed Timeline on the
// Delivery Detail page.
router.get('/track/:consignmentId/timeline', trackConsignmentTimeline);

// Invoices (Pathao merchant panel API)
router.get('/invoices/stats', invoiceStats);
router.get('/invoices/all', invoiceAll);
router.get('/invoices/:id/pdf', invoicePdf);
router.get('/invoices/:id', invoiceDetail);
router.get('/invoices', invoiceList);

// Pathao orders / deliveries (merchant panel API). Order matters: literal
// segments before /:id so they're not swallowed.
router.get('/orders/all', merchantOrderAll);
router.get('/orders/stats', merchantOrderStats);
router.get('/orders/stats-by-date', merchantOrderStatsByDate);
// Pathao's own merchant-dashboard roll-up (Delivered / Processing /
// Returned / Paid Return / Total) — reconciles with what the operator
// sees on merchant.pathao.com.
router.get('/orders/summary', merchantOrderSummary);
router.get('/orders/:id/pod', merchantOrderPod);
router.post('/orders/:id/cancel', cancelConsignment);
router.put('/orders/:id', editConsignment);
router.get('/orders/:id', merchantOrderDetail);
router.get('/orders', merchantOrderList);

// Merchant-panel price calculator (different shape than Aladdin's /price).
router.post('/merchant-price', merchantPrice);

export default router;
