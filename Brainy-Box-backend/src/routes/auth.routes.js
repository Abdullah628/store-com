import { Router } from 'express';
import {
  login,
  logout,
  me,
  changePassword,
  switchCompany,
  exitCompany,
  startImpersonation,
  stopImpersonation,
} from '../controllers/auth.controller.js';
import { requireAuth, requireMaster } from '../middleware/requireAuth.js';

const router = Router();

router.post('/login', login);
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, me);
router.post('/change-password', requireAuth, changePassword);

// Master-only: switch active company / clear active company.
router.post(
  '/switch-company/:companyId',
  requireAuth,
  requireMaster,
  switchCompany,
);
router.post('/exit-company', requireAuth, requireMaster, exitCompany);

// Impersonation: master / owner only. Issues a token for the target user.
router.post('/impersonate/:id', requireAuth, startImpersonation);
router.post('/stop-impersonating', requireAuth, stopImpersonation);

export default router;
