import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import { runAi, aiErrorMessage } from '../services/aiAssist.service.js';
import { extractTrackingKeys } from '../services/trackingKeyExtractor.service.js';

function activeCompanyId(req) {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return company._id;
}

// POST /api/tracking-setup/extract — Body: { text }
// Pulls tracking IDs/secrets out of a pasted script/snippet/message.
// Regex-first (instant, free); falls back to AI only when regex finds
// nothing at all. Returns only the fields it actually found — the
// frontend merges these into the form, never overwriting a field the
// merchant already filled in with an empty value.
export const extractKeysFromText = asyncHandler(async (req, res) => {
  const text = String(req.body?.text || '');
  if (!text.trim()) {
    return res.status(400).json({ error: 'Paste a script or message first.' });
  }
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);
  try {
    const { found, method } = await extractTrackingKeys(company, text);
    res.json({ found, method, count: Object.keys(found).length });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// POST /api/tracking-setup/ask — Body: { question, history? }
// Free-form "ask anything" helper for setting up GTM/GA4/Meta/TikTok
// tracking. `history` is an optional array of { role, content } turns
// (short — the frontend caps it) so the assistant keeps context across
// a short back-and-forth without needing a persisted conversation.
export const askTrackingAssistant = asyncHandler(async (req, res) => {
  const question = String(req.body?.question || '').trim();
  if (!question) {
    return res.status(400).json({ error: 'Ask a question first.' });
  }
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];

  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);

  const system =
    'You are a friendly, precise setup assistant helping a Bangladeshi ' +
    'ecommerce merchant configure Google Tag Manager, GA4, Meta Pixel, ' +
    'TikTok Pixel, and their server-side APIs (GA4 Measurement Protocol, ' +
    'Meta Conversions API, TikTok Events API) for their storefront. ' +
    'Give short, concrete, numbered steps with exact menu names/paths in ' +
    'the relevant platform\'s dashboard (e.g. "Admin → Data Streams → ' +
    'your web stream → Measurement Protocol API secrets → Create"). ' +
    'Assume they are NOT technical — avoid jargon, explain acronyms once. ' +
    'If asked something unrelated to tracking/analytics setup, gently ' +
    'redirect them back to this topic. Keep answers under ~180 words ' +
    'unless the question genuinely needs more.';

  const conversationText = history
    .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'Merchant'}: ${h.content}`)
    .join('\n');
  const user = conversationText
    ? `${conversationText}\nMerchant: ${question}`
    : question;

  try {
    const { provider, text } = await runAi(company, {
      system,
      user,
      json: false,
      maxTokens: 700,
    });
    res.json({ provider, answer: text });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});
