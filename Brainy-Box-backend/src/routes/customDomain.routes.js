import { Router } from 'express';
import {
  getDomains,
  postDomain,
  postVerifyDomain,
  deleteDomain,
} from '../controllers/customDomain.controller.js';

// Per-tenant custom-domain management. Mounted behind requireAuth +
// requireCompany, so every handler is scoped to the active company.
const router = Router();

router.get('/', getDomains);
router.post('/', postDomain);
router.post('/:id/verify', postVerifyDomain);
router.delete('/:id', deleteDomain);

export default router;
