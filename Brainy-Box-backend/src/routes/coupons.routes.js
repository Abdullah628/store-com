import { Router } from 'express';
import {
  listCoupons,
  getCoupon,
  createCoupon,
  updateCoupon,
  toggleCoupon,
  deleteCoupon,
  validateCouponForOrder,
  listCouponRedemptions,
  listCouponGeneratedCodes,
} from '../controllers/coupons.controller.js';

const router = Router();

router.get('/', listCoupons);
router.post('/', createCoupon);
router.post('/validate', validateCouponForOrder);
router.get('/:id', getCoupon);
router.put('/:id', updateCoupon);
router.delete('/:id', deleteCoupon);
router.post('/:id/toggle', toggleCoupon);
router.get('/:id/redemptions', listCouponRedemptions);
router.get('/:id/generated-codes', listCouponGeneratedCodes);

export default router;
