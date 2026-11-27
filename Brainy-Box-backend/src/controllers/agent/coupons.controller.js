import { asyncHandler } from '../../middleware/asyncHandler.js';
import { Coupon } from '../../models/coupon.model.js';
import { Customer } from '../../models/customer.model.js';
import {
  findCouponByCode,
  evaluateCoupon,
  resolveCouponForLead,
  formatCouponDiscount,
} from '../../services/coupon.service.js';
import { couponStatusOf, paginate } from '../../utils/agentHelpers.js';

const TYPES = ['percentage', 'fixed', 'free_shipping'];

// Mirrors coupons.controller.js's normaliseBody exactly (module-private
// there, so duplicated here rather than imported).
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

function shapeCoupon(c) {
  const o = c.toJSON ? c.toJSON() : c;
  return { ...o, computedStatus: couponStatusOf(c) };
}

// GET /agent/coupons — admin only (company-wide code list isn't something
// a customer-scoped caller needs; they look up ONE code via /code/:code).
export const listAgentCoupons = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id, clonedFromCouponId: null };
  if (req.query.active === 'true') q.isActive = true;
  if (req.query.active === 'false') q.isActive = false;
  const { page = '1', perPage = '20' } = req.query;
  const all = await Coupon.find(q).sort({ createdAt: -1 });
  const result = paginate(all, page, perPage);
  res.json({
    count: result.total,
    page: result.page,
    perPage: result.perPage,
    totalPages: result.totalPages,
    items: result.items.map(shapeCoupon),
  });
});

// GET /agent/coupons/code/:code — admin gets the raw coupon + a computed
// status label. Customer scope gets an ELIGIBILITY CHECK for themselves
// instead of the raw doc (a voice agent should be able to say "yes that
// code works for you" without ever seeing coupons meant for other
// customers or internal notes) — pass ?subtotal= to also get the discount
// amount that would apply.
export const getAgentCouponByCode = asyncHandler(async (req, res) => {
  const coupon = await findCouponByCode(req.company._id, req.params.code);
  if (!coupon) return res.status(404).json({ error: 'Coupon not found' });

  if (req.agentScope === 'customer') {
    const evaluation = await evaluateCoupon(coupon, {
      customer: req.agentCustomer,
      subtotal: req.query.subtotal,
      billingEmail: req.agentCustomer.email,
      billingPhone: req.agentCustomer.phone,
    });
    return res.json({ code: coupon.code, ...evaluation });
  }
  res.json(shapeCoupon(coupon));
});

export const createAgentCoupon = asyncHandler(async (req, res) => {
  const data = normaliseBody(req.body || {});
  if (!data.code) return res.status(400).json({ error: 'A coupon code is required' });
  try {
    const c = await Coupon.create({ ...data, companyId: req.company._id, createdBy: null });
    res.status(201).json(c);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: `Coupon code "${data.code}" already exists.` });
    }
    throw err;
  }
});

export const updateAgentCoupon = asyncHandler(async (req, res) => {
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

// POST /agent/coupons/issue — admin only. { customerId, code } → issues
// (or reuses) a coupon for that customer via the SAME resolver the popup
// lead-capture flow and the portal's manual "issue coupon" cart action use.
export const issueAgentCoupon = asyncHandler(async (req, res) => {
  const { customerId, code } = req.body || {};
  if (!customerId || !code) {
    return res.status(400).json({ error: 'customerId and code are required' });
  }
  const customer = await Customer.findOne({ _id: customerId, companyId: req.company._id });
  if (!customer) return res.status(404).json({ error: 'Customer not found' });
  const template = await findCouponByCode(req.company._id, code);
  if (!template) return res.status(404).json({ error: 'Coupon not found' });
  if (!template.isActive) return res.status(400).json({ error: 'That coupon is disabled.' });

  const issued = await resolveCouponForLead(req.company._id, {
    customer,
    coupon: template,
    source: 'merchant',
  });
  res.json({ code: issued.code, discount: formatCouponDiscount(issued) });
});
