import { Router } from 'express';
import { validatePublicCoupon } from '../controllers/publicCoupons.controller.js';

const router = Router();

router.post('/validate', validatePublicCoupon);

export default router;
