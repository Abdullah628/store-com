import { Router } from 'express';
import {
  listVendors,
  createVendor,
  updateVendor,
  deleteVendor,
} from '../controllers/vendors.controller.js';
import { requireManager } from '../middleware/requireAuth.js';

const router = Router();

router.get('/', listVendors);
router.post('/', requireManager, createVendor);
router.put('/:id', requireManager, updateVendor);
router.delete('/:id', requireManager, deleteVendor);

export default router;
