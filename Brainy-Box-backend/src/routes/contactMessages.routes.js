import { Router } from 'express';
import {
  listContactMessages,
  getContactMessage,
  updateContactMessage,
  deleteContactMessage,
} from '../controllers/contactMessages.controller.js';

// Portal-side inbox. The PUBLIC submission endpoint lives in
// publicStorefront.routes (POST /api/public/storefront/contact) so
// unauthenticated visitors can hit it. These routes are for the
// merchant's portal inbox view — mounted behind requireAuth +
// requireCompany.

const router = Router();

router.get('/', listContactMessages);
router.get('/:id', getContactMessage);
router.patch('/:id', updateContactMessage);
router.delete('/:id', deleteContactMessage);

export default router;
