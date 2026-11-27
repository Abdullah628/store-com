import { Router } from 'express';
import {
  listCustomers,
  getCustomer,
  createCustomer,
  updateCustomer,
  addChild,
  updateChild,
  deleteChild,
  listAllChildren,
  syncFromOrders,
  lookupByPhones,
  deleteCustomer,
  restoreCustomer,
  getSettings,
  updateSettings,
} from '../controllers/customers.controller.js';
import {
  getExportFields,
  getExportCount,
  startExport,
  getExportStatus,
  downloadExport,
} from '../controllers/customerExport.controller.js';

const router = Router();

// Export endpoints are registered BEFORE the `/:id` routes below, or
// Express would match "export" as a customer id and 404 every call.
router.get('/export/fields', getExportFields);
router.get('/export/count', getExportCount);
router.post('/export', startExport);
router.get('/export/:jobId', getExportStatus);
router.get('/export/:jobId/download', downloadExport);

router.get('/settings', getSettings);
router.put('/settings', updateSettings);

router.get('/children', listAllChildren);

router.get('/', listCustomers);
router.post('/', createCustomer);
router.post('/sync', syncFromOrders);
router.post('/lookup', lookupByPhones);
router.get('/:id', getCustomer);
router.put('/:id', updateCustomer);
router.delete('/:id', deleteCustomer);
router.post('/:id/restore', restoreCustomer);

// Children
router.post('/:id/children', addChild);
router.put('/:id/children/:childId', updateChild);
router.delete('/:id/children/:childId', deleteChild);

export default router;
