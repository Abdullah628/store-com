import { Router } from 'express';
import {
  listUsers,
  createUser,
  updateUser,
  resetPassword,
  deleteUser,
  userActivity,
} from '../controllers/users.controller.js';

// Auth + role check are handled at the controller level so master gets
// global view while owner gets company-scoped view from a single router.
const router = Router();

router.get('/', listUsers);
router.post('/', createUser);
router.put('/:id', updateUser);
router.post('/:id/reset-password', resetPassword);
router.delete('/:id', deleteUser);
router.get('/:id/activity', userActivity);

export default router;
