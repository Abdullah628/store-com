import { asyncHandler } from '../middleware/asyncHandler.js';
import { Vendor } from '../models/vendor.model.js';

export const listVendors = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.q) {
    const re = new RegExp(
      req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    q.name = re;
  }
  if (req.query.activeOnly === 'true') q.isActive = true;
  const items = await Vendor.find(q).sort({ name: 1 });
  res.json({ count: items.length, items });
});

export const createVendor = asyncHandler(async (req, res) => {
  const { name, contactName, phone, email, address, notes } = req.body || {};
  if (!name?.trim()) {
    return res.status(400).json({ error: 'Vendor name is required' });
  }
  try {
    const vendor = await Vendor.create({
      companyId: req.company._id,
      name: name.trim(),
      contactName: contactName?.trim() || '',
      phone: phone?.trim() || '',
      email: email?.trim() || '',
      address: address?.trim() || '',
      notes: notes?.trim() || '',
      createdBy: req.user?._id || null,
    });
    res.status(201).json(vendor);
  } catch (err) {
    if (err.code === 11000) {
      return res
        .status(409)
        .json({ error: `A vendor named "${name}" already exists` });
    }
    throw err;
  }
});

export const updateVendor = asyncHandler(async (req, res) => {
  const updates = {};
  for (const k of [
    'name',
    'contactName',
    'phone',
    'email',
    'address',
    'notes',
    'isActive',
  ]) {
    if (req.body[k] !== undefined) updates[k] = req.body[k];
  }
  const v = await Vendor.findOneAndUpdate(
    { _id: req.params.id, companyId: req.company._id },
    updates,
    { new: true },
  );
  if (!v) return res.status(404).json({ error: 'Vendor not found' });
  res.json(v);
});

export const deleteVendor = asyncHandler(async (req, res) => {
  const v = await Vendor.findOneAndDelete({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!v) return res.status(404).json({ error: 'Vendor not found' });
  res.json({ ok: true });
});
