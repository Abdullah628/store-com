import { Router } from 'express';
import multer from 'multer';
import {
  getMyCompany,
  updateMyCompany,
  uploadMyCompanyBranding,
  getMyAppearance,
  updateMyAppearance,
  getMyAgentApiKeyStatus,
  regenerateMyAgentApiKey,
} from '../controllers/companies.controller.js';
import { rebindTenant } from '../middleware/requireAuth.js';

// Tenant-scoped company settings — backs the profile dropdown's Company
// Profile + Settings modals. Anyone with an active company can READ
// (toJSON already redacts secrets); only owner/manager/master can write.
const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

router.get('/', getMyCompany);
router.put('/', updateMyCompany);
router.get('/appearance', getMyAppearance);
router.put('/appearance', updateMyAppearance);
router.get('/agent-key', getMyAgentApiKeyStatus);
router.post('/agent-key', regenerateMyAgentApiKey);
router.post(
  '/branding/:kind',
  upload.single('file'),
  rebindTenant,
  uploadMyCompanyBranding,
);

export default router;
