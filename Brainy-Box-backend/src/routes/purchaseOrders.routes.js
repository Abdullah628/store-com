import { Router } from 'express';
import multer from 'multer';
import {
  listPOs,
  getPO,
  createPO,
  updatePO,
  updatePOTracking,
  submitPO,
  approvePO,
  rejectPO,
  receivePO,
  deletePO,
  uploadDocument,
  deleteDocument,
  serveDocument,
} from '../controllers/purchaseOrders.controller.js';
import { requireManager, rebindTenant } from '../middleware/requireAuth.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
});

router.get('/', listPOs);
router.post('/', requireManager, createPO);
router.get('/:id', getPO);
router.put('/:id', requireManager, updatePO);
router.delete('/:id', deletePO);

// Workflow
router.post('/:id/submit', requireManager, submitPO);
router.post('/:id/approve', approvePO);
router.post('/:id/reject', rejectPO);
// Tracking — quick path for changing parcel stage / order + ETA dates
router.post('/:id/tracking', requireManager, updatePOTracking);
// Receive — turn an approved PO's line items into cost lots + bump stock
router.post('/:id/receive', requireManager, receivePO);

// Documents
router.post(
  '/:id/documents',
  upload.single('file'),
  rebindTenant,
  uploadDocument,
);
router.delete('/:id/documents/:docId', deleteDocument);
router.get('/:id/documents/:docId', serveDocument);

export default router;
