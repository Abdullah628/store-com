import mongoose from 'mongoose';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { EmailSender } from '../models/emailSender.model.js';
import { Automation } from '../models/automation.model.js';
import {
  sendEmail,
  verifySmtp,
  invalidateSenderTransport,
} from '../services/email.service.js';

// Extra "send from" emails picked per automation email step. The main
// email settings (email.controller.js) stay the default everywhere else.

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// Same gate as the main SMTP settings.
function canEditEmailSettings(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

// Counts send-email steps pointing at each sender, walking condition
// branches too (their sub-trees are Mixed, so ids there are plain strings).
function countSenderUsage(automations) {
  const counts = new Map();
  const walk = (actions, seen) => {
    for (const a of Array.isArray(actions) ? actions : []) {
      if (a?.type === 'send-email' && a.senderId) seen.add(String(a.senderId));
      walk(a?.yesActions, seen);
      walk(a?.noActions, seen);
      for (const b of Array.isArray(a?.branches) ? a.branches : []) walk(b?.actions, seen);
    }
  };
  for (const automation of automations) {
    const seen = new Set();
    walk(automation.actions, seen);
    for (const id of seen) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

// Validates + copies the editable fields. Returns { updates } or { error }.
function readSenderBody(body, { creating }) {
  const b = body || {};
  const updates = {};
  if (creating || b.fromAddress !== undefined) {
    const fromAddress = String(b.fromAddress || '').trim().toLowerCase();
    if (!EMAIL_RE.test(fromAddress)) return { error: 'A valid From address is required' };
    updates.fromAddress = fromAddress;
  }
  if (b.replyTo !== undefined) {
    const replyTo = String(b.replyTo || '').trim();
    if (replyTo && !EMAIL_RE.test(replyTo)) return { error: 'Reply-To must be a valid email address' };
    updates.replyTo = replyTo;
  }
  for (const f of ['label', 'fromName', 'smtpHost', 'smtpUser']) {
    if (b[f] !== undefined) updates[f] = String(b[f] || '').trim();
  }
  if (b.smtpMode !== undefined) updates.smtpMode = b.smtpMode === 'main' ? 'main' : 'own';
  if (b.smtpPort !== undefined) updates.smtpPort = Number(b.smtpPort) || 587;
  if (b.smtpSecure !== undefined) updates.smtpSecure = !!b.smtpSecure;
  // Empty = keep the stored password, so other fields can be edited
  // without re-typing it.
  if (b.smtpPassword) updates.smtpPassword = String(b.smtpPassword);
  return { updates };
}

// A sender with its own login needs host + user + password to ever send.
function missingOwnLogin(sender) {
  if (sender.smtpMode === 'main') return null;
  if (!sender.smtpHost) return 'SMTP host is required';
  if (!sender.smtpUser) return 'SMTP username is required';
  if (!sender.smtpPassword) return 'SMTP password is required';
  return null;
}

async function loadSender(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    res.status(404).json({ error: 'Sender not found' });
    return null;
  }
  const sender = await EmailSender.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!sender) res.status(404).json({ error: 'Sender not found' });
  return sender;
}

// GET /email/senders — plus the main email, so pickers can label the default.
export const listSenders = asyncHandler(async (req, res) => {
  const [senders, automations] = await Promise.all([
    EmailSender.find({ companyId: req.company._id }).sort({ createdAt: 1 }),
    Automation.find({ companyId: req.company._id }).select('actions').lean(),
  ]);
  const usage = countSenderUsage(automations);
  res.json({
    items: senders.map((s) => ({ ...s.toJSON(), automationsUsing: usage.get(String(s._id)) || 0 })),
    main: {
      fromName: req.company.emailFromName || req.company.name || '',
      fromAddress: req.company.emailFromAddress || req.company.smtpUser || '',
    },
  });
});

export const createSender = asyncHandler(async (req, res) => {
  if (!canEditEmailSettings(req.user.role)) {
    return res.status(403).json({ error: 'Owner or manager required' });
  }
  const { updates, error } = readSenderBody(req.body, { creating: true });
  if (error) return res.status(400).json({ error });
  const sender = new EmailSender({ ...updates, companyId: req.company._id });
  const missing = missingOwnLogin(sender);
  if (missing) return res.status(400).json({ error: missing });
  await sender.save();
  res.status(201).json(sender.toJSON());
});

export const updateSender = asyncHandler(async (req, res) => {
  if (!canEditEmailSettings(req.user.role)) {
    return res.status(403).json({ error: 'Owner or manager required' });
  }
  const sender = await loadSender(req, res);
  if (!sender) return;
  const { updates, error } = readSenderBody(req.body, { creating: false });
  if (error) return res.status(400).json({ error });
  Object.assign(sender, updates);
  const missing = missingOwnLogin(sender);
  if (missing) return res.status(400).json({ error: missing });
  await sender.save();
  invalidateSenderTransport(sender._id);
  res.json(sender.toJSON());
});

// Steps still pointing at a deleted sender fall back to the main email.
export const deleteSender = asyncHandler(async (req, res) => {
  if (!canEditEmailSettings(req.user.role)) {
    return res.status(403).json({ error: 'Owner or manager required' });
  }
  const sender = await loadSender(req, res);
  if (!sender) return;
  await sender.deleteOne();
  invalidateSenderTransport(sender._id);
  res.json({ ok: true });
});

export const verifySender = asyncHandler(async (req, res) => {
  if (!canEditEmailSettings(req.user.role)) {
    return res.status(403).json({ error: 'Owner or manager required' });
  }
  const sender = await loadSender(req, res);
  if (!sender) return;
  try {
    await verifySmtp(req.company, sender);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

export const testSendSender = asyncHandler(async (req, res) => {
  if (!canEditEmailSettings(req.user.role)) {
    return res.status(403).json({ error: 'Owner or manager required' });
  }
  const sender = await loadSender(req, res);
  if (!sender) return;
  const to = String(req.body?.to || '').trim();
  if (!EMAIL_RE.test(to)) {
    return res.status(400).json({ error: 'A valid recipient email is required' });
  }
  const log = await sendEmail(req.company, {
    to,
    subject: `Test email from ${sender.fromAddress}`,
    html: `<p>This is a test email from your BrainyBox portal.</p>
           <p>If you received this, the sender <strong>${sender.fromAddress}</strong> is configured correctly.</p>
           <hr>
           <p style="color:#64748b;font-size:12px">Sent at ${new Date().toISOString()}</p>`,
    triggeredBy: 'test',
    sentBy: req.user._id,
    sender,
  });
  res.json({ ok: true, log });
});
