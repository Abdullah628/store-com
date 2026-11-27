import { Router } from 'express';
import {
  listActivity,
  getActivity,
  getFilters,
  deleteActivityRange,
  exportActivityCsv,
} from '../controllers/activityLog.controller.js';

const router = Router();

router.get('/', listActivity);
router.get('/filters', getFilters);
// Export must be registered BEFORE the `/:id` catch-all so "export"
// doesn't get matched as an id.
router.get('/export.csv', exportActivityCsv);
// Owner + passcode-gated bulk delete by date range. POST (not DELETE)
// because the body carries the passcode + range and DELETE bodies are
// poorly supported across some proxies / clients.
router.post('/purge', deleteActivityRange);
router.get('/:id', getActivity);

export default router;
