import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  MessageTemplate,
  MESSAGE_TEMPLATE_KINDS,
  MESSAGE_TEMPLATE_CHANNELS,
} from '../models/messageTemplate.model.js';
import { MessageLog } from '../models/messageLog.model.js';
import {
  sendMessage,
  renderMessageTemplate,
  channelStatus,
} from '../services/messaging.service.js';
import { verifyWhatsAppCreds } from '../services/providers/whatsapp.provider.js';
import { ensureDefaultMessageTemplatesForCompany } from '../services/seedMessageTemplates.js';

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}
const isOwnerOrMaster = isManagerOrAbove;

// Fields the messaging-settings PUT will accept. Encrypted secrets are
// explicit so an empty string means "clear" while undefined means "leave
// alone" — same pattern as the email controller.
const PLAIN_SETTINGS_FIELDS = [
  // SMS
  'smsEnabled',
  'smsProvider',
  'smsApiBaseUrl',
  'smsSenderId',
  'smsFromNumber',
  // WhatsApp
  'whatsappEnabled',
  'whatsappProvider',
  'whatsappPhoneNumberId',
  'whatsappBusinessAccountId',
  'whatsappFromNumber',
  // Facebook
  'facebookEnabled',
  'facebookPageId',
  'facebookAppId',
  // Instagram
  'instagramEnabled',
  'instagramAccountId',
  'instagramLinkedPageId',
];

const SECRET_FIELDS = [
  'smsApiKey',
  'smsApiSecret',
  'whatsappAccessToken',
  'facebookPageAccessToken',
  'facebookAppSecret',
  'instagramAccessToken',
];

// ─── Settings ──────────────────────────────────────────────────────────
export const getSettings = asyncHandler(async (req, res) => {
  // toJSON exposes which secrets are set without revealing them.
  res.json(req.company.toJSON());
});

export const updateSettings = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  for (const f of PLAIN_SETTINGS_FIELDS) {
    if (req.body[f] !== undefined) req.company[f] = req.body[f];
  }
  // Secrets — only assign when a non-empty value was supplied. Empty
  // string explicitly clears (mirror email.controller behaviour).
  for (const f of SECRET_FIELDS) {
    if (req.body[f] !== undefined) {
      req.company[f] = req.body[f] || '';
    }
  }
  await req.company.save();
  res.json(req.company.toJSON());
});

// Probe a channel. For WhatsApp this actually hits Meta Graph to confirm
// the phone-number-id + access token resolve to a live business number;
// other channels still return a creds-set / enabled summary until their
// real adapters land.
export const probeChannel = asyncHandler(async (req, res) => {
  const channel = req.params.channel;
  if (!MESSAGE_TEMPLATE_CHANNELS.includes(channel)) {
    return res.status(400).json({ error: 'Unknown channel' });
  }
  const creds = req.company.decryptCreds();
  const status = channelStatus(creds, channel);

  if (
    channel === 'whatsapp' &&
    creds.whatsappProvider === 'meta_cloud' &&
    status.configured
  ) {
    const r = await verifyWhatsAppCreds({
      phoneNumberId: creds.whatsappPhoneNumberId,
      accessToken: creds.whatsappAccessToken,
    });
    if (r.ok) {
      return res.json({
        channel,
        ...status,
        verified: true,
        note: `Verified · ${r.displayPhoneNumber || ''} · ${r.verifiedName || ''} · quality: ${r.qualityRating || 'unknown'}`,
        details: r,
      });
    }
    return res.json({
      channel,
      ...status,
      verified: false,
      note: `Credentials saved but Meta rejected the probe: ${r.error}`,
    });
  }

  res.json({
    channel,
    ...status,
    note: status.configured
      ? 'Channel credentials look complete. A real provider handshake will run here once the adapter for this channel lands.'
      : 'Channel is not fully configured — sends will be recorded in the log as scaffolded.',
  });
});

// ─── Templates ─────────────────────────────────────────────────────────
export const listTemplates = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.channel && MESSAGE_TEMPLATE_CHANNELS.includes(req.query.channel)) {
    q.channel = req.query.channel;
  }
  if (req.query.kind && MESSAGE_TEMPLATE_KINDS.includes(req.query.kind)) {
    q.kind = req.query.kind;
  }
  const items = await MessageTemplate.find(q).sort({ channel: 1, kind: 1, updatedAt: -1 });
  res.json({ count: items.length, items });
});

export const getTemplate = asyncHandler(async (req, res) => {
  const t = await MessageTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!t) return res.status(404).json({ error: 'Template not found' });
  res.json(t);
});

function validateTemplatePayload(body) {
  const { name, kind, channel, body: text, isActive } = body || {};
  if (!name || !name.trim()) {
    return { error: 'Template name is required' };
  }
  if (!MESSAGE_TEMPLATE_CHANNELS.includes(channel)) {
    return { error: 'channel must be one of: ' + MESSAGE_TEMPLATE_CHANNELS.join(', ') };
  }
  if (kind && !MESSAGE_TEMPLATE_KINDS.includes(kind)) {
    return { error: 'kind must be one of: ' + MESSAGE_TEMPLATE_KINDS.join(', ') };
  }
  if (!text || !text.trim()) {
    return { error: 'Message body is required' };
  }
  return {
    payload: {
      name: name.trim(),
      kind: kind || 'custom',
      channel,
      body: text,
      isActive: isActive !== false,
    },
  };
}

export const createTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const { error, payload } = validateTemplatePayload(req.body);
  if (error) return res.status(400).json({ error });
  const created = await MessageTemplate.create({
    ...payload,
    companyId: req.company._id,
    createdBy: req.user._id,
  });
  res.status(201).json(created);
});

export const updateTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const t = await MessageTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!t) return res.status(404).json({ error: 'Template not found' });
  // Partial update — only validate provided fields.
  const updates = {};
  if (req.body.name !== undefined) {
    if (!req.body.name.trim()) {
      return res.status(400).json({ error: 'Name cannot be empty' });
    }
    updates.name = req.body.name.trim();
  }
  if (req.body.kind !== undefined) {
    if (!MESSAGE_TEMPLATE_KINDS.includes(req.body.kind)) {
      return res.status(400).json({ error: 'Invalid kind' });
    }
    updates.kind = req.body.kind;
  }
  if (req.body.channel !== undefined) {
    if (!MESSAGE_TEMPLATE_CHANNELS.includes(req.body.channel)) {
      return res.status(400).json({ error: 'Invalid channel' });
    }
    updates.channel = req.body.channel;
  }
  if (req.body.body !== undefined) {
    if (!req.body.body.trim()) {
      return res.status(400).json({ error: 'Body cannot be empty' });
    }
    updates.body = req.body.body;
  }
  if (req.body.isActive !== undefined) updates.isActive = !!req.body.isActive;
  Object.assign(t, updates);
  await t.save();
  res.json(t);
});

export const deleteTemplate = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const out = await MessageTemplate.deleteOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (out.deletedCount === 0)
    return res.status(404).json({ error: 'Template not found' });
  res.json({ ok: true });
});

export const generateDefaultTemplates = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager required' });
  }
  const out = await ensureDefaultMessageTemplatesForCompany(req.company._id);
  res.json(out);
});

// Test-send a template to an operator-supplied recipient with dummy vars
// so the operator can preview the rendered output without waiting for a
// real automation trigger.
export const testSendTemplate = asyncHandler(async (req, res) => {
  const t = await MessageTemplate.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!t) return res.status(404).json({ error: 'Template not found' });

  const recipient = (req.body.to || '').toString().trim();
  if (!recipient) {
    return res.status(400).json({ error: 'Recipient is required for test send' });
  }
  const vars = {
    customerFirstName: 'Test',
    customerName: 'Test Customer',
    childName: 'Sam',
    orderNumber: 'TEST-0001',
    orderTotal: '৳ 1,234',
    productName: 'Sample product',
    companyName: req.company.name,
    companyStoreUrl: req.company.wooUrl || '',
    ...(req.body.variables || {}),
  };
  const rendered = renderMessageTemplate(t.body, vars);
  const log = await sendMessage(req.company, {
    channel: t.channel,
    to: recipient,
    body: rendered,
    template: t,
    triggeredBy: 'test',
    triggeredById: t.id,
    sentBy: req.user._id,
    recipientName: vars.customerName,
  });
  res.json({ rendered, log });
});

// ─── Compose & send (manual) ───────────────────────────────────────────
export const composeAndSend = asyncHandler(async (req, res) => {
  const {
    channel,
    to,
    body,
    templateId,
    variables,
    // WhatsApp-only: when set, the message ships as a pre-approved
    // template instead of free-form text. Required outside the 24h
    // customer-service window. Shape:
    //   { name: 'hello_world', languageCode: 'en_US', components?: [...] }
    whatsappTemplate,
  } = req.body || {};
  if (!MESSAGE_TEMPLATE_CHANNELS.includes(channel)) {
    return res.status(400).json({ error: 'channel is required' });
  }
  const recipient = (to || '').toString().trim();
  if (!recipient) return res.status(400).json({ error: 'Recipient is required' });

  let template = null;
  let finalBody = (body || '').toString();
  if (templateId) {
    template = await MessageTemplate.findOne({
      _id: templateId,
      companyId: req.company._id,
    });
    if (!template) return res.status(404).json({ error: 'Template not found' });
    if (template.channel !== channel) {
      return res
        .status(400)
        .json({ error: `Template channel (${template.channel}) does not match send channel (${channel})` });
    }
    if (!finalBody) finalBody = template.body;
  }
  // Template sends carry the template payload instead of a body, so we
  // only require a body when this isn't a WhatsApp template send.
  if (!whatsappTemplate?.name && !finalBody.trim()) {
    return res.status(400).json({ error: 'Message body is required' });
  }

  const vars = {
    customerFirstName: '',
    customerName: '',
    companyName: req.company.name,
    companyStoreUrl: req.company.wooUrl || '',
    ...(variables || {}),
  };
  const rendered = renderMessageTemplate(finalBody, vars);

  const log = await sendMessage(req.company, {
    channel,
    to: recipient,
    body: rendered,
    template,
    whatsappTemplate,
    triggeredBy: 'manual',
    sentBy: req.user._id,
    recipientName: vars.customerName,
  });
  res.json({ rendered, log });
});

// ─── Log ───────────────────────────────────────────────────────────────
export const listLog = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.channel && MESSAGE_TEMPLATE_CHANNELS.includes(req.query.channel)) {
    q.channel = req.query.channel;
  }
  if (req.query.status) q.status = req.query.status;
  if (req.query.triggeredBy) q.triggeredBy = req.query.triggeredBy;
  const items = await MessageLog.find(q)
    .sort({ createdAt: -1 })
    .limit(500)
    .populate('sentBy', 'name email');
  res.json({ count: items.length, items });
});

export const getLog = asyncHandler(async (req, res) => {
  const item = await MessageLog.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  }).populate('sentBy', 'name email');
  if (!item) return res.status(404).json({ error: 'Log entry not found' });
  res.json(item);
});

export const resendLog = asyncHandler(async (req, res) => {
  const original = await MessageLog.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!original) return res.status(404).json({ error: 'Log entry not found' });

  const { to, body, channel } = req.body || {};
  const finalChannel = channel || original.channel;
  if (!MESSAGE_TEMPLATE_CHANNELS.includes(finalChannel)) {
    return res.status(400).json({ error: 'Invalid channel' });
  }
  const recipient = (to || original.recipient || '').toString().trim();
  if (!recipient) return res.status(400).json({ error: 'Recipient is required' });
  const finalBody = (body || original.body || '').toString();
  if (!finalBody.trim()) {
    return res.status(400).json({ error: 'Message body is required' });
  }

  const log = await sendMessage(req.company, {
    channel: finalChannel,
    to: recipient,
    body: finalBody,
    triggeredBy: 'resend',
    triggeredById: original.id,
    sentBy: req.user._id,
    recipientName: original.recipientName,
  });
  res.json({ log });
});
