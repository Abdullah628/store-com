import { Router } from 'express';
import multer from 'multer';
import {
  listCompanies,
  getCompany,
  createCompany,
  updateCompany,
  deleteCompany,
  uploadBranding,
} from '../controllers/companies.controller.js';
import { requireMaster, rebindTenant } from '../middleware/requireAuth.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

// Master-only CRUD on companies. Mounted after requireAuth.
router.use(requireMaster);

router.get('/', listCompanies);
router.get('/:id', getCompany);
router.post('/', createCompany);
router.put('/:id', updateCompany);
router.delete('/:id', deleteCompany);

// Branding upload — kind ∈ {logo, favicon}. Rebind tenant after multer to
// keep AsyncLocalStorage context alive (multer's stream layer drops it).
router.post(
  '/:id/branding/:kind',
  upload.single('file'),
  rebindTenant,
  uploadBranding,
);

export default router;
