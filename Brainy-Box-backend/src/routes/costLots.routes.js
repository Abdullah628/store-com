import { Router } from 'express';
import {
  listCostLots,
  createCostLot,
  updateCostLot,
  deleteCostLot,
  migrateCostLots,
  listVariations,
  getCurrentStock,
} from '../controllers/costLots.controller.js';

const router = Router();

router.post('/migrate', migrateCostLots);
router.get('/variations/:productId', listVariations);
router.get('/current-stock', getCurrentStock);
router.get('/', listCostLots);
router.post('/', createCostLot);
router.put('/:id', updateCostLot);
router.delete('/:id', deleteCostLot);

export default router;
