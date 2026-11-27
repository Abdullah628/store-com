import { asyncHandler } from '../middleware/asyncHandler.js';
import { PopupCampaign } from '../models/popupCampaign.model.js';
import { revalidateStorefront } from '../services/storefrontRevalidate.service.js';

// Portal-side CRUD for lead-capture popup campaigns. Mirrors
// coupons.controller.js's shape exactly (same role gate, same
// find-then-Object.assign-then-save update pattern).

const canManageCampaigns = (role) => ['master', 'owner', 'manager'].includes(role);

const TARGETS = ['both', 'registered', 'unregistered'];
const TRIGGER_MODES = ['add_to_cart', 'delay'];

// The storefront caches its tenant info (which carries the chosen
// campaign's offer and wording) for a few minutes. Refresh it right away
// so an edit shows on the next page view — best-effort, like the company
// settings save does.
const refreshStorefront = (req) =>
  revalidateStorefront({ tag: 'tenant-info', companySlug: req.company.slug });

function normaliseBody(body) {
  const audience = body.audience || {};
  const trigger = body.trigger || {};
  return {
    name: String(body.name || '').trim().slice(0, 100),
    headline: String(body.headline || '').slice(0, 150),
    subheadline: String(body.subheadline || '').slice(0, 250),
    buttonLabel: String(body.buttonLabel || '').trim().slice(0, 40),
    successMessage: String(body.successMessage || '').slice(0, 150),
    successNote: String(body.successNote || '').slice(0, 200),
    continueLabel: String(body.continueLabel || '').trim().slice(0, 40),
    couponId: body.couponId || null,
    targetVisitor: TARGETS.includes(body.targetVisitor) ? body.targetVisitor : 'both',
    audience: {
      segments: Array.isArray(audience.segments) ? audience.segments : [],
      includeTags: Array.isArray(audience.includeTags) ? audience.includeTags : [],
      excludeTags: Array.isArray(audience.excludeTags) ? audience.excludeTags : [],
      minStarRating: Number(audience.minStarRating) || 0,
      minLifetimeOrders: Number(audience.minLifetimeOrders) || 0,
      includeBlocked: !!audience.includeBlocked,
      includeDeleted: !!audience.includeDeleted,
    },
    trigger: {
      mode: TRIGGER_MODES.includes(trigger.mode) ? trigger.mode : 'add_to_cart',
      delaySeconds: Math.min(300, Math.max(1, Number(trigger.delaySeconds) || 8)),
    },
    priority: Number(body.priority) || 0,
    startsAt: body.startsAt ? new Date(body.startsAt) : null,
    endsAt: body.endsAt ? new Date(body.endsAt) : null,
    isActive: body.isActive !== false,
  };
}

export const listCampaigns = asyncHandler(async (req, res) => {
  const items = await PopupCampaign.find({ companyId: req.company._id })
    .sort({ priority: -1, createdAt: -1 })
    .populate('couponId', 'code type value isActive');
  res.json({ count: items.length, items });
});

export const getCampaign = asyncHandler(async (req, res) => {
  const c = await PopupCampaign.findOne({ _id: req.params.id, companyId: req.company._id }).populate(
    'couponId',
    'code type value isActive',
  );
  if (!c) return res.status(404).json({ error: 'Campaign not found' });
  res.json(c);
});

export const createCampaign = asyncHandler(async (req, res) => {
  if (!canManageCampaigns(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const data = normaliseBody(req.body || {});
  if (!data.name) return res.status(400).json({ error: 'A campaign name is required' });
  if (!data.couponId) return res.status(400).json({ error: 'A coupon is required' });
  const created = await PopupCampaign.create({
    ...data,
    companyId: req.company._id,
    createdBy: req.user._id,
  });
  const c = await created.populate('couponId', 'code type value isActive');
  refreshStorefront(req);
  res.status(201).json(c);
});

export const updateCampaign = asyncHandler(async (req, res) => {
  if (!canManageCampaigns(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const c = await PopupCampaign.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Campaign not found' });
  const data = normaliseBody(req.body || {});
  if (!data.name) return res.status(400).json({ error: 'A campaign name is required' });
  if (!data.couponId) return res.status(400).json({ error: 'A coupon is required' });
  Object.assign(c, data);
  await c.save();
  await c.populate('couponId', 'code type value isActive');
  refreshStorefront(req);
  res.json(c);
});

export const toggleCampaign = asyncHandler(async (req, res) => {
  if (!canManageCampaigns(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const c = await PopupCampaign.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Campaign not found' });
  c.isActive = req.body?.isActive !== false;
  await c.save();
  await c.populate('couponId', 'code type value isActive');
  refreshStorefront(req);
  res.json(c);
});

export const deleteCampaign = asyncHandler(async (req, res) => {
  if (!canManageCampaigns(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const out = await PopupCampaign.findOneAndDelete({ _id: req.params.id, companyId: req.company._id });
  if (!out) return res.status(404).json({ error: 'Campaign not found' });
  refreshStorefront(req);
  res.json({ ok: true });
});
