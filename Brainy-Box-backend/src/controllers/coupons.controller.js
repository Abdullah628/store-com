import { asyncHandler } from '../middleware/asyncHandler.js';
import { Coupon } from '../models/coupon.model.js';
import { Customer } from '../models/customer.model.js';
import { CouponRedemption } from '../models/couponRedemption.model.js';
import { evaluateCoupon } from '../services/coupon.service.js';

// Portal-side coupon CRUD + the trusted-operator validate endpoint used by
// OrderEditor.jsx's manual "apply a coupon to this order" field. Mirrors
// automations.controller.js's shape (same role gate, same
// find-then-Object.assign-then-save update pattern).

const canManageCoupons = (role) => ['master', 'owner', 'manager'].includes(role);

const TYPES = ['percentage', 'fixed', 'free_shipping'];

function normaliseBody(body) {
  const audience = body.audience || {};
  return {
    code: String(body.code || '').trim().toUpperCase().slice(0, 40),
    type: TYPES.includes(body.type) ? body.type : 'percentage',
    value: Math.max(0, Number(body.value) || 0),
    description: String(body.description || '').slice(0, 300),
    internalNote: String(body.internalNote || '').slice(0, 500),
    audience: {
      segments: Array.isArray(audience.segments) ? audience.segments : [],
      includeTags: Array.isArray(audience.includeTags) ? audience.includeTags : [],
      excludeTags: Array.isArray(audience.excludeTags) ? audience.excludeTags : [],
      minStarRating: Number(audience.minStarRating) || 0,
      minLifetimeOrders: Number(audience.minLifetimeOrders) || 0,
      includeBlocked: !!audience.includeBlocked,
      includeDeleted: !!audience.includeDeleted,
    },
    minOrderAmount: Math.max(0, Number(body.minOrderAmount) || 0),
    maxLifetimeOrders:
      body.maxLifetimeOrders === '' || body.maxLifetimeOrders == null
        ? null
        : Math.max(0, Number(body.maxLifetimeOrders) || 0),
    requireEmail: !!body.requireEmail,
    requirePhone: !!body.requirePhone,
    // Redemption mode — the portal's 3-way radio (One-time / Limited /
    // Unlimited) sends usageLimitTotal directly: 1, N, or null.
    usageLimitTotal:
      body.usageLimitTotal === '' || body.usageLimitTotal == null
        ? null
        : Math.max(1, Number(body.usageLimitTotal) || 1),
    usageLimitPerCustomer:
      body.usageLimitPerCustomer === '' || body.usageLimitPerCustomer == null
        ? null
        : Math.max(1, Number(body.usageLimitPerCustomer) || 1),
    startsAt: body.startsAt ? new Date(body.startsAt) : null,
    endsAt: body.endsAt ? new Date(body.endsAt) : null,
    assignedCustomerId: body.assignedCustomerId || null,
    isPopupOffer: !!body.isPopupOffer,
    popupCodeMode: body.popupCodeMode === 'unique' ? 'unique' : 'shared',
    isActive: body.isActive !== false,
  };
}

// A 'unique' popup coupon's own usedCount never moves — every redemption
// lands on a disposable per-customer clone (see coupon.service.js's
// resolveCouponForLead). Without this, the portal would show such a coupon
// as permanently unused even after real redemptions. Attaches
// `aggregateUsedCount`/`clonesIssued` alongside the coupon's own fields;
// 'shared' coupons are untouched — their own `usedCount` is already the
// true count.
async function attachAggregateUsage(companyId, coupons) {
  const uniqueIds = coupons.filter((c) => c.popupCodeMode === 'unique').map((c) => c._id);
  const byParent = new Map();
  if (uniqueIds.length) {
    const agg = await Coupon.aggregate([
      { $match: { companyId, clonedFromCouponId: { $in: uniqueIds } } },
      { $group: { _id: '$clonedFromCouponId', clonesIssued: { $sum: 1 }, clonesUsed: { $sum: '$usedCount' } } },
    ]);
    agg.forEach((row) => byParent.set(String(row._id), row));
  }
  return coupons.map((c) => {
    const o = c.toJSON();
    if (c.popupCodeMode === 'unique') {
      const stat = byParent.get(String(c._id));
      o.aggregateUsedCount = c.usedCount + (stat?.clonesUsed || 0);
      o.clonesIssued = stat?.clonesIssued || 0;
    }
    return o;
  });
}

export const listCoupons = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.active === 'true') q.isActive = true;
  if (req.query.active === 'false') q.isActive = false;
  // Exclude disposable per-customer clones spawned from a 'unique' popup
  // coupon (see coupon.service.js's resolveCouponForLead) — they'd
  // otherwise flood this list with one row per person the popup ever
  // issued a code to. The parent row already surfaces them in aggregate
  // via attachAggregateUsage()'s `clonesIssued`; the individual clones are
  // browsable via GET /:id/generated-codes instead.
  q.clonedFromCouponId = null;
  const items = await Coupon.find(q).sort({ createdAt: -1 });
  res.json({ count: items.length, items: await attachAggregateUsage(req.company._id, items) });
});

export const getCoupon = asyncHandler(async (req, res) => {
  const c = await Coupon.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Coupon not found' });
  const [withUsage] = await attachAggregateUsage(req.company._id, [c]);
  res.json(withUsage);
});

export const createCoupon = asyncHandler(async (req, res) => {
  if (!canManageCoupons(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const data = normaliseBody(req.body || {});
  if (!data.code) return res.status(400).json({ error: 'A coupon code is required' });
  try {
    const c = await Coupon.create({
      ...data,
      companyId: req.company._id,
      createdBy: req.user._id,
    });
    res.status(201).json(c);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: `Coupon code "${data.code}" already exists.` });
    }
    throw err;
  }
});

export const updateCoupon = asyncHandler(async (req, res) => {
  if (!canManageCoupons(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const c = await Coupon.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Coupon not found' });
  const data = normaliseBody(req.body || {});
  if (!data.code) return res.status(400).json({ error: 'A coupon code is required' });
  Object.assign(c, data);
  try {
    await c.save();
    res.json(c);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: `Coupon code "${data.code}" already exists.` });
    }
    throw err;
  }
});

export const toggleCoupon = asyncHandler(async (req, res) => {
  if (!canManageCoupons(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const c = await Coupon.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Coupon not found' });
  c.isActive = req.body?.isActive !== false;
  await c.save();
  res.json(c);
});

export const deleteCoupon = asyncHandler(async (req, res) => {
  if (!canManageCoupons(req.user.role)) {
    return res.status(403).json({ error: 'Owner, master, or manager required' });
  }
  const out = await Coupon.findOneAndDelete({ _id: req.params.id, companyId: req.company._id });
  if (!out) return res.status(404).json({ error: 'Coupon not found' });
  res.json({ ok: true });
});

// POST /api/coupons/validate — used by OrderEditor.jsx for the admin
// "apply a coupon to this order" field. Trusted-operator variant: audience/
// min-purchase mismatches come back as a `warning` the UI can show while
// still letting the operator apply it (a manual application is a
// deliberate exception — phone order, goodwill, price-match). Usage limits
// and dates are still hard-enforced — those are real capacity/timing
// constraints, not soft eligibility.
export const validateCouponForOrder = asyncHandler(async (req, res) => {
  const { code, subtotal, customerId, billingEmail, billingPhone } = req.body || {};
  const coupon = await Coupon.findOne({
    companyId: req.company._id,
    code: String(code || '').trim().toUpperCase(),
  });
  if (!coupon) return res.status(404).json({ eligible: false, reason: 'Coupon not found.' });

  const customer = customerId
    ? await Customer.findOne({ _id: customerId, companyId: req.company._id })
    : null;

  const result = await evaluateCoupon(coupon, {
    customer,
    subtotal,
    billingEmail,
    billingPhone,
    trustedOverride: true,
  });
  res.json({ ...result, coupon: { code: coupon.code, type: coupon.type, value: coupon.value } });
});

// GET /api/coupons/:id/redemptions — who actually used this coupon, on
// which orders, and for how much. The summary is computed over the FULL
// set (a Mongo aggregate), not just the page of rows returned, so it's
// accurate even for a coupon with thousands of redemptions.
export const listCouponRedemptions = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

  // 'unique' mode spreads redemptions across disposable per-customer
  // clones (see coupon.service.js's resolveCouponForLead) — widen to every
  // coupon this one spawned so the panel reflects the whole campaign, not
  // just the (always-empty) template.
  let couponIds = [coupon._id];
  if (coupon.popupCodeMode === 'unique') {
    const clones = await Coupon.find({ companyId: req.company._id, clonedFromCouponId: coupon._id })
      .select('_id')
      .lean();
    couponIds = couponIds.concat(clones.map((c) => c._id));
  }

  const [items, summaryAgg] = await Promise.all([
    CouponRedemption.find({ companyId: req.company._id, couponId: { $in: couponIds } })
      .sort({ createdAt: -1 })
      .limit(500)
      .populate('customerId', 'firstName lastName phone email'),
    CouponRedemption.aggregate([
      { $match: { companyId: coupon.companyId, couponId: { $in: couponIds } } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalDiscount: { $sum: '$discountAmount' },
          totalSpent: { $sum: '$orderTotal' },
        },
      },
    ]),
  ]);

  const summary = summaryAgg[0] || { count: 0, totalDiscount: 0, totalSpent: 0 };
  res.json({
    count: items.length,
    items,
    summary: {
      redemptions: summary.count,
      totalDiscount: summary.totalDiscount,
      totalSpent: summary.totalSpent,
      averageOrderValue: summary.count ? summary.totalSpent / summary.count : 0,
    },
  });
});

// GET /api/coupons/:id/generated-codes — every disposable per-customer code
// a 'unique'-mode popup coupon has spawned (see coupon.service.js's
// resolveCouponForLead), so the portal can show them nested under the
// template instead of as their own rows on the main Coupons list (which
// now excludes clones — see listCoupons above).
export const listCouponGeneratedCodes = asyncHandler(async (req, res) => {
  const coupon = await Coupon.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

  const items = await Coupon.find({
    companyId: req.company._id,
    clonedFromCouponId: coupon._id,
  })
    .sort({ createdAt: -1 })
    .limit(500)
    .populate('assignedCustomerId', 'firstName lastName phone email');

  res.json({ count: items.length, items });
});
