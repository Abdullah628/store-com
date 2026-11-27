import { Router } from 'express';
import multer from 'multer';
import {
  listCapital,
  getBalance,
  getBusinessValue,
  createCapital,
  updateCapital,
  deleteCapital,
  uploadCapitalDocument,
  deleteCapitalDocument,
  serveCapitalDocument,
} from '../controllers/capital.controller.js';
import { requireOwner } from '../middleware/requireAuth.js';

const router = Router();
// Same limits as PO documents — 15 MB ceiling, kept in memory then
// flushed to disk in the controller.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

// Reads — any company-scoped user can see the ledger / balance.
router.get('/', listCapital);
router.get('/balance', getBalance);
router.get('/business-value', getBusinessValue);

// Mutations — owner only.
router.post('/', requireOwner, createCapital);
router.put('/:id', requireOwner, updateCapital);
router.delete('/:id', requireOwner, deleteCapital);

// Attachments — gated on owner the same way as the parent entry's
// CUD ops. Serving (GET) requires only a valid session so anyone
// viewing the ledger can preview the linked receipts.
router.post(
  '/:id/documents',
  requireOwner,
  upload.single('file'),
  uploadCapitalDocument,
);
router.delete(
  '/:id/documents/:docId',
  requireOwner,
  deleteCapitalDocument,
);
router.get('/:id/documents/:docId', serveCapitalDocument);

export default router;
