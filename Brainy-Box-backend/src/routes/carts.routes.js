import { Router } from 'express';
import {
  listCarts,
  getCart,
  deleteCart,
  restoreCart,
  getFollowUpSettings,
  updateFollowUpSettings,
  previewFollowUp,
  sendFollowUpEmail,
  recordFollowUp,
  issueCoupon,
} from '../controllers/carts.controller.js';

const router = Router();

// Registered BEFORE '/:id' so "follow-up-settings" isn't matched as an id.
router.get('/follow-up-settings', getFollowUpSettings);
router.put('/follow-up-settings', updateFollowUpSettings);

router.get('/', listCarts);
router.get('/:id', getCart);
router.delete('/:id', deleteCart);
router.post('/:id/restore', restoreCart);
router.get('/:id/follow-up/preview', previewFollowUp);
router.post('/:id/follow-up/email', sendFollowUpEmail);
router.post('/:id/follow-up/record', recordFollowUp);
router.post('/:id/issue-coupon', issueCoupon);

export default router;
