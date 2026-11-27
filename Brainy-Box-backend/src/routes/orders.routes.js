import { Router } from 'express';
import multer from 'multer';
import {
  listOrders,
  getOrder,
  patchOrder,
  createOrder,
  addOrderNote,
  listOrderNotes,
  syncPathaoStatuses,
  archiveOrder,
  unarchiveOrder,
  diagnoseOrderPathao,
  importPathaoCsvHandler,
} from '../controllers/orders.controller.js';
import {
  setOrderPortalStatus,
  clearOrderPortalStatus,
} from '../controllers/orderStatuses.controller.js';
import { rebindTenant } from '../middleware/requireAuth.js';

const router = Router();

// CSV import (Pathao exported "archived orders" CSV). Capped at 10MB —
// a year's worth of orders is typically <2MB. Memory storage so we
// never write the upload to disk. rebindTenant runs after multer
// because multer's stream layer drops the AsyncLocalStorage context.
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.get('/', listOrders);
router.post('/', createOrder);
router.post('/sync-pathao', syncPathaoStatuses);
router.post(
  '/import-pathao-csv',
  csvUpload.single('file'),
  rebindTenant,
  importPathaoCsvHandler,
);
router.get('/:id', getOrder);
router.put('/:id', patchOrder);
router.get('/:id/notes', listOrderNotes);
router.post('/:id/notes', addOrderNote);

// Diagnostic — dumps raw meta_data + detection trace so we can see why
// a WP-sent order's tracking ID isn't surfacing on the portal.
router.get('/:id/diagnose-pathao', diagnoseOrderPathao);

// Soft-delete (archive) — does not remove the Woo order, just stamps a
// meta key so it's hidden from the active list. Reversible via unarchive.
router.post('/:id/archive', archiveOrder);
router.post('/:id/unarchive', unarchiveOrder);

// Per-order portal status (the merchant's internal workflow stage).
router.put('/:orderId/portal-status', setOrderPortalStatus);
router.delete('/:orderId/portal-status', clearOrderPortalStatus);

export default router;
