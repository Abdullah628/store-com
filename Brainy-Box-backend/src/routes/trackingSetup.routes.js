import { Router } from 'express';
import {
  extractKeysFromText,
  askTrackingAssistant,
} from '../controllers/trackingSetup.controller.js';

// AI helpers for the portal's Tracking & Analytics setup guide.
// Mounted under /api/tracking-setup behind requireAuth + requireCompany.
// Both endpoints use the company's own AI key (Anthropic/Groq) and only
// run on explicit request (paste / ask button).
const router = Router();

router.post('/extract', extractKeysFromText);
router.post('/ask', askTrackingAssistant);

export default router;
