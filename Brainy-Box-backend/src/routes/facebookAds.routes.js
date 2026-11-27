import { Router } from 'express';
import {
  getConnectUrl,
  getStatus,
  listAccounts,
  selectAccount,
  disconnect,
  getInsights,
  getDashboardReport,
  updateSettings,
} from '../controllers/facebookAds.controller.js';

// Authenticated Facebook Ads routes — mounted in routes/index.js AFTER
// requireAuth + requireCompany, alongside the other tenant-scoped routers.
// The one unauthenticated route (the OAuth callback) is registered
// directly in routes/index.js, before the requireAuth gate — see the
// comment there for why.
const router = Router();

router.get('/connect-url', getConnectUrl);
router.get('/status', getStatus);
router.get('/accounts', listAccounts);
router.post('/select-account', selectAccount);
router.post('/disconnect', disconnect);
router.post('/settings', updateSettings);
router.get('/insights', getInsights);
router.get('/dashboard', getDashboardReport);

export default router;
