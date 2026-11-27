import { Router } from 'express';
import {
  listPackages,
  getPackage,
  upsertPackage,
  deletePackage,
  recomputePackage,
  previewPackage,
} from '../controllers/productPackages.controller.js';

const router = Router();

router.get('/', listPackages);
router.get('/:productId', getPackage);
router.put('/:productId', upsertPackage);
router.delete('/:productId', deletePackage);
router.post('/:productId/recompute', recomputePackage);
router.get('/:productId/preview', previewPackage);

export default router;
