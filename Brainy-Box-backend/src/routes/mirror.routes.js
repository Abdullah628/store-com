import { Router } from 'express';
import {
  triggerSync,
  syncStatus,
  setMirrorEnabled,
  setImageSource,
  setWooDisconnected,
  writebackStatus,
  writebackRetry,
  writebackDrain,
} from '../controllers/mirror.controller.js';

const router = Router();

router.post('/sync', triggerSync);
router.get('/status', syncStatus);
router.put('/enabled', setMirrorEnabled);
router.put('/image-source', setImageSource);
router.put('/woo-disconnected', setWooDisconnected);

// DB-first write-back queue controls.
router.get('/writeback/status', writebackStatus);
router.post('/writeback/retry', writebackRetry);
router.post('/writeback/drain', writebackDrain);

export default router;
