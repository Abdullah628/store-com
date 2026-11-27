import { Router } from 'express';
import multer from 'multer';
import {
  listPageContent,
  getPageContent,
  upsertPageContent,
  createCustomPage,
  deletePageContent,
  listPageSchemas,
  listAgePages,
  uploadPageImage,
  importPageImage,
  deletePageImage,
} from '../controllers/pageContent.controller.js';
import { rebindTenant } from '../middleware/requireAuth.js';

const router = Router();

// In-memory upload for page images. 8 MB cap, images only.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\//.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only image files are allowed.'));
  },
});

// Endpoints with leading underscores sit above the /:slug routes so
// those literal segments aren't mistaken for page slugs.
router.get('/_schemas', listPageSchemas);
router.get('/_age-pages', listAgePages);
// Rebind tenant after multer — its stream layer drops the
// AsyncLocalStorage context (same reason the branding upload does it).
router.post(
  '/_upload-image',
  upload.single('file'),
  rebindTenant,
  uploadPageImage,
);
router.post('/_import-image', importPageImage);
router.delete('/_image', deletePageImage);
router.get('/', listPageContent);
router.post('/', createCustomPage);
router.get('/:slug', getPageContent);
router.put('/:slug', upsertPageContent);
router.delete('/:slug', deletePageContent);

export default router;
