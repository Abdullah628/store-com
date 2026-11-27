import { asyncHandler } from '../middleware/asyncHandler.js';
import { ContactMessage } from '../models/contactMessage.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';

// Portal-side CRUD for contact messages. Public POST endpoint lives
// in publicStorefront.controller so unauthenticated visitors can hit
// it; everything else (list / read / archive / delete) sits behind
// requireAuth.

function activeCompanyId(req) {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return String(company._id || company.id || company);
}

function shape(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    name: doc.name,
    email: doc.email,
    phone: doc.phone || '',
    orderNumber: doc.orderNumber || '',
    country: doc.country || '',
    message: doc.message,
    status: doc.status,
    respondedAt: doc.respondedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

// GET /api/contact-messages?status=&q=
export const listContactMessages = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const { status, q } = req.query;
  const filter = { companyId };
  if (status) filter.status = status;
  if (q) {
    const r = new RegExp(String(q), 'i');
    filter.$or = [{ name: r }, { email: r }, { message: r }];
  }
  const items = await ContactMessage.find(filter)
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  res.json({ items: items.map(shape) });
});

// GET /api/contact-messages/:id — also flips status from 'new' to 'read'
// when the merchant opens an unread message.
export const getContactMessage = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const doc = await ContactMessage.findOne({ _id: req.params.id, companyId });
  if (!doc) return res.status(404).json({ error: 'Message not found.' });
  if (doc.status === 'new') {
    doc.status = 'read';
    await doc.save();
  }
  res.json({ item: shape(doc) });
});

// PATCH /api/contact-messages/:id — body: { status?, respondedAt? }
export const updateContactMessage = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const update = {};
  if (req.body?.status && ['new', 'read', 'archived'].includes(req.body.status)) {
    update.status = req.body.status;
  }
  if (req.body?.respondedAt != null) {
    update.respondedAt = req.body.respondedAt
      ? new Date(req.body.respondedAt)
      : null;
  }
  const doc = await ContactMessage.findOneAndUpdate(
    { _id: req.params.id, companyId },
    { $set: update },
    { new: true },
  );
  if (!doc) return res.status(404).json({ error: 'Message not found.' });
  res.json({ item: shape(doc) });
});

// DELETE /api/contact-messages/:id
export const deleteContactMessage = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const out = await ContactMessage.deleteOne({ _id: req.params.id, companyId });
  if (out.deletedCount === 0) {
    return res.status(404).json({ error: 'Message not found.' });
  }
  res.json({ ok: true });
});
