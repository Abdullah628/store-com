import { Router } from 'express';
import {
  shipOrder,
  trackConsignment,
  balance,
  diagnostic,
} from '../controllers/steadfast.controller.js';

const router = Router();

router.get('/diagnostic', diagnostic);
router.get('/balance', balance);
router.post('/ship/:orderId', shipOrder);
router.get('/track/:consignmentId', trackConsignment);

export default router;
