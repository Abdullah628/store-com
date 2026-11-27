import { Router } from 'express';
import {
  listOrderStatuses,
  createOrderStatus,
  updateOrderStatus,
  deleteOrderStatus,
  reorderOrderStatuses,
} from '../controllers/orderStatuses.controller.js';

const router = Router();

router.get('/', listOrderStatuses);
router.post('/', createOrderStatus);
router.post('/reorder', reorderOrderStatuses);
router.put('/:id', updateOrderStatus);
router.delete('/:id', deleteOrderStatus);

export default router;
