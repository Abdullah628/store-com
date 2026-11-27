import { Router } from 'express';
import {
  getSettings,
  updateSettings,
  probeChannel,
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  generateDefaultTemplates,
  testSendTemplate,
  composeAndSend,
  listLog,
  getLog,
  resendLog,
} from '../controllers/messaging.controller.js';

const router = Router();

// Settings — owner/master only (enforced inside the controller)
router.get('/settings', getSettings);
router.put('/settings', updateSettings);
router.post('/settings/:channel/probe', probeChannel);

// Templates — manager+ on writes (enforced inside the controller)
router.get('/templates', listTemplates);
router.post('/templates', createTemplate);
router.post('/templates/generate-defaults', generateDefaultTemplates);
router.get('/templates/:id', getTemplate);
router.put('/templates/:id', updateTemplate);
router.delete('/templates/:id', deleteTemplate);
router.post('/templates/:id/test-send', testSendTemplate);

// Compose / send + log
router.post('/send', composeAndSend);
router.get('/log', listLog);
router.get('/log/:id', getLog);
router.post('/log/:id/resend', resendLog);

export default router;
