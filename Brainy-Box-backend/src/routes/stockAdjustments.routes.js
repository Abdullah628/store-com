import { Router } from 'express';
import {
  listStockAdjustments,
  createStockAdjustment,
  deleteStockAdjustment,
  getProductMovements,
  listReasons,
} from '../controllers/stockAdjustments.controller.js';

const router = Router();

router.get('/reasons', listReasons);
router.get('/movements/:productId', getProductMovements);
router.get('/', listStockAdjustments);
router.post('/', createStockAdjustment);
router.delete('/:id', deleteStockAdjustment);

export default router;
