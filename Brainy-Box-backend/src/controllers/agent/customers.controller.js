import { asyncHandler } from '../../middleware/asyncHandler.js';
import { Customer } from '../../models/customer.model.js';
import {
  canonicalPhone,
  getCustomerSettings,
  applyDerived,
} from '../../services/customer.service.js';
import { phoneKey } from '../../utils/phone.js';
import { escapeRegex, paginate, agentActorLabel } from '../../utils/agentHelpers.js';

// Every handler below is parameterized by `idOf(req)` so the exact same
// logic serves both:
//   · admin scope, acting on an arbitrary customer  → GET/PATCH/DELETE /agent/customers/:id
//   · customer scope, acting on ONLY themselves      → GET/PATCH /agent/customers/me
// idOf never trusts a client-supplied id for customer scope — it always
// resolves to req.agentCustomer, which requireAgentApiKey already
// authenticated via the caller's phone number.
const idOfParam = (req) => req.params.id;
const idOfSelf = (req) => String(req.agentCustomer._id);

function buildListQuery(req) {
  const q = { companyId: req.company._id };
  if (req.query.includeDeleted === 'true') {
    // no filter
  } else if (req.query.onlyDeleted === 'true') {
    q.isDeleted = true;
  } else {
    q.isDeleted = { $ne: true };
  }
  if (req.query.segment && req.query.segment !== 'all') q.segment = req.query.segment;
  if (req.query.minStars) q.starRating = { $gte: Number(req.query.minStars) };
  if (req.query.tag) q.tags = req.query.tag;
  if (req.query.blocked === 'true') q.isBlocked = true;
  if (req.query.ordered === 'yes') q['stats.totalOrders'] = { $gt: 0 };
  if (req.query.ordered === 'no') q['stats.totalOrders'] = { $lte: 0 };
  if (req.query.q) {
    const re = new RegExp(escapeRegex(req.query.q), 'i');
    q.$or = [{ firstName: re }, { lastName: re }, { email: re }, { phone: re }];
  }
  return q;
}

function sortOf(sort) {
  switch (sort) {
    case 'spent': return { 'stats.totalSpent': -1 };
    case 'orders': return { 'stats.totalOrders': -1 };
    case 'recent': return { 'stats.lastOrderAt': -1 };
    case 'stars': return { starRating: -1 };
    default: return { 'stats.lastOrderAt': -1 };
  }
}

function shapeCustomerSummary(c) {
  return {
    id: c.id || c._id,
    firstName: c.firstName,
    lastName: c.lastName,
    phone: c.phone,
    email: c.email,
    segment: c.segment,
    starRating: c.starRating,
    tags: c.tags,
    isBlocked: c.isBlocked,
    childrenCount: (c.children || []).length,
    stats: c.stats,
  };
}

// GET /agent/customers — admin only (customer scope has no reason to list
// other shoppers; use GET /agent/customers/me for self).
export const listAgentCustomers = asyncHandler(async (req, res) => {
  const q = buildListQuery(req);
  const { page = '1', perPage = '20' } = req.query;
  const all = await Customer.find(q).sort(sortOf(req.query.sort)).limit(500).lean();
  const result = paginate(all, page, perPage);
  res.json({
    count: result.total,
    page: result.page,
    perPage: result.perPage,
    totalPages: result.totalPages,
    items: result.items.map(shapeCustomerSummary),
  });
});

function makeGetOne(idOf) {
  return asyncHandler(async (req, res) => {
    const c = await Customer.findOne({ _id: idOf(req), companyId: req.company._id });
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    res.json(c);
  });
}
export const getAgentCustomer = makeGetOne(idOfParam);
export const getAgentCustomerSelf = makeGetOne(idOfSelf);

// POST /agent/customers — admin only. Mirrors customers.controller.js's
// createCustomer validation/dedup exactly (phone required, dedup by
// phoneKey OR canonical phone, child gender whitelist).
export const createAgentCustomer = asyncHandler(async (req, res) => {
  const {
    phone, email, firstName, lastName, notes,
    billingAddress, shippingAddress, children, manualTags,
  } = req.body || {};
  const canon = canonicalPhone(phone);
  if (!canon) return res.status(400).json({ error: 'Phone number is required' });

  const inputKey = phoneKey(phone);
  const existing = await Customer.findOne({
    companyId: req.company._id,
    $or: [{ phoneKey: inputKey }, { phone: canon }],
  });
  if (existing) {
    if (existing.isDeleted) {
      return res.status(409).json({
        error: 'A deleted customer with this phone exists. Restore them or use a different phone.',
      });
    }
    return res.status(409).json({ error: 'Customer with this phone already exists' });
  }

  const c = new Customer({
    companyId: req.company._id,
    phone: canon,
    email: (email || '').toLowerCase().trim(),
    firstName: (firstName || '').trim(),
    lastName: (lastName || '').trim(),
    notes: (notes || '').trim(),
    billingAddress: billingAddress || {},
    shippingAddress: shippingAddress || {},
    children: Array.isArray(children)
      ? children.filter((ch) => ch?.name).map((ch) => ({
          name: ch.name.trim(),
          gender: ['Male', 'Female', 'Other'].includes(ch.gender) ? ch.gender : null,
          dob: ch.dob ? new Date(ch.dob) : null,
          notes: ch.notes || '',
          sourceOrderId: null,
        }))
      : [],
    manualTags: Array.isArray(manualTags)
      ? manualTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : [],
  });
  const settings = await getCustomerSettings(req.company._id);
  applyDerived(c, settings);
  await c.save();
  res.status(201).json(c);
});

const UPDATABLE_FIELDS = ['email', 'firstName', 'lastName', 'notes', 'billingAddress', 'shippingAddress'];
const ADMIN_ONLY_FIELDS = ['isBlocked'];

function makeUpdate(idOf, { allowAdminFields }) {
  return asyncHandler(async (req, res) => {
    const c = await Customer.findOne({ _id: idOf(req), companyId: req.company._id });
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const body = req.body || {};

    if (body.phone !== undefined) {
      const canon = canonicalPhone(body.phone);
      if (!canon) return res.status(400).json({ error: 'Invalid phone number' });
      const key = phoneKey(body.phone);
      const clash = await Customer.findOne({
        _id: { $ne: c._id },
        companyId: req.company._id,
        $or: [{ phoneKey: key }, { phone: canon }],
      });
      if (clash) return res.status(409).json({ error: 'Another customer already uses this phone' });
      c.phone = canon;
    }

    const fields = allowAdminFields ? [...UPDATABLE_FIELDS, ...ADMIN_ONLY_FIELDS] : UPDATABLE_FIELDS;
    for (const f of fields) {
      if (body[f] !== undefined) c[f] = body[f];
    }
    if (allowAdminFields && Array.isArray(body.manualTags)) {
      c.manualTags = body.manualTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean);
    }

    const settings = await getCustomerSettings(req.company._id);
    applyDerived(c, settings);
    await c.save();
    res.json(c);
  });
}
export const updateAgentCustomer = makeUpdate(idOfParam, { allowAdminFields: true });
// Self-service edit — a shopper (via the voice agent) can correct their own
// contact/address details, never isBlocked/tags/segment.
export const updateAgentCustomerSelf = makeUpdate(idOfSelf, { allowAdminFields: false });

// DELETE /agent/customers/:id — admin only, soft delete (same convention
// as customers.controller.js's deleteCustomer).
export const deleteAgentCustomer = asyncHandler(async (req, res) => {
  const c = await Customer.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  c.isDeleted = true;
  c.deletedAt = new Date();
  c.deletedBy = null; // agent-originated — no staff User id to attribute to
  await c.save();
  res.json({ ok: true, deleted: true, by: agentActorLabel(req) });
});

// ─── Children ────────────────────────────────────────────────────────

function makeAddChild(idOf) {
  return asyncHandler(async (req, res) => {
    const c = await Customer.findOne({ _id: idOf(req), companyId: req.company._id });
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const { name, gender, dob, notes } = req.body || {};
    if (!name?.trim()) return res.status(400).json({ error: 'Name is required' });
    c.children.push({
      name: name.trim(),
      gender: ['Male', 'Female', 'Other'].includes(gender) ? gender : null,
      dob: dob ? new Date(dob) : null,
      notes: notes || '',
      sourceOrderId: null,
    });
    await c.save();
    res.status(201).json(c);
  });
}
export const addAgentChild = makeAddChild(idOfParam);
export const addAgentChildSelf = makeAddChild(idOfSelf);

function makeUpdateChild(idOf) {
  return asyncHandler(async (req, res) => {
    const c = await Customer.findOne({ _id: idOf(req), companyId: req.company._id });
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const child = c.children.id(req.params.childId);
    if (!child) return res.status(404).json({ error: 'Child not found' });
    for (const k of ['name', 'gender', 'dob', 'notes']) {
      if (req.body?.[k] !== undefined) {
        child[k] = k === 'dob' ? (req.body[k] ? new Date(req.body[k]) : null) : req.body[k];
      }
    }
    await c.save();
    res.json(c);
  });
}
export const updateAgentChild = makeUpdateChild(idOfParam);
export const updateAgentChildSelf = makeUpdateChild(idOfSelf);

function makeDeleteChild(idOf) {
  return asyncHandler(async (req, res) => {
    const c = await Customer.findOne({ _id: idOf(req), companyId: req.company._id });
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const child = c.children.id(req.params.childId);
    if (!child) return res.status(404).json({ error: 'Child not found' });
    child.deleteOne();
    await c.save();
    res.json(c);
  });
}
export const deleteAgentChild = makeDeleteChild(idOfParam);
export const deleteAgentChildSelf = makeDeleteChild(idOfSelf);
