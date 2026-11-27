import { Router } from 'express';
import {
  getSeoOverview,
  updatePageSeo,
  suggestPageSeo,
  getSeoSpeed,
  analyzeSpeed,
  writeCopy,
  translateToBangla,
  suggestStoreSeoDefaults,
} from '../controllers/seo.controller.js';

// SEO dashboard + AI suggestions. Mounted under /api/seo behind
// requireAuth + requireCompany. AI endpoints use the company's own
// API key and only run on explicit request (button click).
const router = Router();

router.get('/', getSeoOverview);
router.post('/write', writeCopy);
router.post('/translate-bn', translateToBangla);
router.post('/defaults/suggest', suggestStoreSeoDefaults);
router.post('/speed', getSeoSpeed);
router.post('/speed/analyze', analyzeSpeed);
router.post('/:slug/suggest', suggestPageSeo);
router.put('/:slug', updatePageSeo);

export default router;
