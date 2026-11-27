import { Router } from 'express';
import multer from 'multer';
import {
  getSettings,
  updateSettings,
  testSmtp,
  sendTestEmail,
  previewTopProducts,
  validateMarkup,
  listTemplates,
  getTemplate,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  generateDefaultTemplates,
  importTemplates,
  downloadImportTemplate,
  testSendTemplate,
  composeAndSend,
  listLog,
  listLogCategories,
  getLog,
  resendLog,
  listTemplateKinds,
  createTemplateKind,
  renameTemplateKind,
  deleteTemplateKind,
  listSuppressions,
  addSuppression,
  updateSuppression,
  deleteSuppression,
} from '../controllers/email.controller.js';
import {
  listSenders,
  createSender,
  updateSender,
  deleteSender,
  verifySender,
  testSendSender,
} from '../controllers/emailSenders.controller.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB — generous for CSV/JSON
});

// Settings (owner / master only — controller enforces)
router.get('/settings', getSettings);
router.put('/settings', updateSettings);
router.post('/settings/verify', testSmtp);
router.post('/settings/test-send', sendTestEmail);
router.get('/preview-top-products', previewTopProducts);

// Extra sender emails, picked per automation email step (owner/manager
// on writes — controller enforces). Unset = the main settings above.
router.get('/senders', listSenders);
router.post('/senders', createSender);
router.put('/senders/:id', updateSender);
router.delete('/senders/:id', deleteSender);
router.post('/senders/:id/verify', verifySender);
router.post('/senders/:id/test-send', testSendSender);
router.post('/validate-markup', validateMarkup);

// Template kinds (per-tenant catalog — manager+ on writes). Mounted
// BEFORE /templates/:id so 'template-kinds' isn't mistaken for an id.
router.get('/template-kinds', listTemplateKinds);
router.post('/template-kinds', createTemplateKind);
router.put('/template-kinds/:id', renameTemplateKind);
router.delete('/template-kinds/:id', deleteTemplateKind);

// Templates (manager+ on writes)
router.get('/templates', listTemplates);
router.post('/templates', createTemplate);
router.post('/templates/generate-defaults', generateDefaultTemplates);
// Bulk import — accepts either multipart `file` (CSV / JSON) or
// a JSON body `{ items: [...] }`. Sample download served alongside
// so operators can grab the exact column shape we expect.
router.post('/templates/import', upload.single('file'), importTemplates);
router.get('/templates/import-template/:format', downloadImportTemplate);
router.get('/templates/:id', getTemplate);
router.put('/templates/:id', updateTemplate);
router.delete('/templates/:id', deleteTemplate);
router.post('/templates/:id/test-send', testSendTemplate);

// Compose / send + log
router.post('/send', composeAndSend);
router.get('/log', listLog);
// Before '/log/:id' — otherwise 'categories' is read as a log id.
router.get('/log/categories', listLogCategories);
router.get('/log/:id', getLog);
router.post('/log/:id/resend', resendLog);

// Suppression list — blacklist / whitelist (manager+ on writes, enforced
// in the controller). Checked before every send so a blacklisted address
// never receives mail from automation, manual compose, test, or resend.
router.get('/suppressions', listSuppressions);
router.post('/suppressions', addSuppression);
router.patch('/suppressions/:id', updateSuppression);
router.delete('/suppressions/:id', deleteSuppression);

export default router;
