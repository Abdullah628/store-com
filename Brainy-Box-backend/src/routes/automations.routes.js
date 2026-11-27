import { Router } from 'express';
import {
  listAutomations,
  getAutomation,
  createAutomation,
  updateAutomation,
  toggleAutomation,
  deleteAutomation,
  previewAudience,
  testFire,
  fireForAudience,
  listLogs,
  getAnalytics,
  getLiveStats,
  getHolidays,
  getHolidayCountries,
} from '../controllers/automations.controller.js';

const router = Router();

router.get('/', listAutomations);
router.post('/', createAutomation);
router.get('/logs', listLogs); // company-wide logs across all automations
router.get('/holidays', getHolidays); // ?country=BD&year=2026
router.get('/holiday-countries', getHolidayCountries);
// Test fire for a single customer using the in-flight automation payload
// from the body — no save / no active flag required, works on a draft.
router.post('/test', testFire);

router.get('/:id', getAutomation);
router.put('/:id', updateAutomation);
router.delete('/:id', deleteAutomation);
router.post('/:id/toggle', toggleAutomation);
router.get('/:id/audience-preview', previewAudience);
router.post('/:id/test', testFire);
router.post('/:id/fire-all', fireForAudience);
router.get('/:id/logs', listLogs);
router.get('/:id/analytics', getAnalytics);
router.get('/:id/live-stats', getLiveStats);

export default router;
