import { Router } from 'express';
import {
  listPolicies,
  getPolicy,
  createPolicy,
  updatePolicy,
  deletePolicy,
} from '../controllers/policies.controller.js';

// Portal-side routes. Public read endpoint for the storefront lives
// in publicStorefront.routes (GET /api/public/storefront/policies/:slug).

const router = Router();

router.get('/', listPolicies);
router.post('/', createPolicy);
router.get('/:id', getPolicy);
router.put('/:id', updatePolicy);
router.delete('/:id', deletePolicy);

export default router;
