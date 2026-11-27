import { Router } from 'express';
import {
  getAnalysisContext,
  analyzeSales,
  analyzeSeo,
  analyzeRanking,
  analyzeSocial,
} from '../controllers/aiAnalysis.controller.js';

// AI business analysis. Every analysis runs only on explicit request
// (button click) — AI tokens cost money, so nothing runs on page load.
const router = Router();

router.get('/context', getAnalysisContext);
router.post('/sales', analyzeSales);
router.post('/seo', analyzeSeo);
router.post('/ranking', analyzeRanking);
router.post('/social', analyzeSocial);

export default router;
