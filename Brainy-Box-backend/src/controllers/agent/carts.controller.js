import { asyncHandler } from '../../middleware/asyncHandler.js';
import { Cart } from '../../models/cart.model.js';
import { Customer } from '../../models/customer.model.js';
import { escapeRegex, paginate } from '../../utils/agentHelpers.js';

// Carts are written ONLY by the storefront sync + order-creation flows
// (see carts.controller.js's own header comment) — the portal itself is
// read + archive only, and the agent API follows the same convention.
// There is no create/update-lines endpoint here on purpose.

function shapeCart(c) {
  const o = c.toJSON ? c.toJSON() : c;
  return {
    id: o.id,
    status: o.status,
    subtotal: o.subtotal,
    lineCount: (o.lines || []).length,
    lines: o.lines,
    identity: o.identity,
    customerId: o.customerId,
    lastActiveAt: o.lastActiveAt,
    convertedOrderId: o.convertedOrderId,
  };
}

// GET /agent/carts — admin only. Same filters (status/identified/q) and
// search-joins-Customer behaviour as carts.controller.js's listCarts.
export const listAgentCarts = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id, 'lines.0': { $exists: true } };
  if (req.query.includeDeleted === 'true') {
    // no filter
  } else if (req.query.onlyDeleted === 'true') {
    q.isDeleted = true;
  } else {
    q.isDeleted = { $ne: true };
  }
  if (req.query.status && req.query.status !== 'all') q.status = req.query.status;
  if (req.query.identified === 'true') q.customerId = { $ne: null };
  if (req.query.identified === 'false') q.customerId = null;

  if (req.query.q) {
    const re = new RegExp(escapeRegex(req.query.q), 'i');
    const customerIds = await Customer.find({
      companyId: req.company._id,
      $or: [{ firstName: re }, { lastName: re }, { email: re }, { phone: re }],
    })
      .select('_id')
      .limit(500)
      .lean();
    q.$or = [
      { 'identity.fullName': re },
      { 'identity.email': re },
      { 'identity.phone': re },
      { 'lines.name': re },
      ...(customerIds.length ? [{ customerId: { $in: customerIds.map((c) => c._id) } }] : []),
    ];
  }

  const { page = '1', perPage = '20' } = req.query;
  const all = await Cart.find(q).sort({ lastActiveAt: -1 }).limit(500);
  const result = paginate(all, page, perPage);
  res.json({
    count: result.total,
    page: result.page,
    perPage: result.perPage,
    totalPages: result.totalPages,
    items: result.items.map(shapeCart),
  });
});

export const getAgentCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  res.json(shapeCart(cart));
});

// GET /agent/carts/me — customer scope only. Their most recently active
// cart (there's at most one meaningfully "current" cart per customer in
// practice, since sessionId is per-browser, not per-order).
export const getAgentCartSelf = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({
    companyId: req.company._id,
    customerId: req.agentCustomer._id,
    isDeleted: { $ne: true },
  }).sort({ lastActiveAt: -1 });
  if (!cart) return res.status(404).json({ error: 'No cart found for this customer' });
  res.json(shapeCart(cart));
});

export const archiveAgentCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  cart.isDeleted = true;
  cart.deletedAt = new Date();
  cart.deletedBy = null;
  await cart.save();
  res.json({ ok: true, deleted: true });
});

export const restoreAgentCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  cart.isDeleted = false;
  cart.deletedAt = null;
  cart.deletedBy = null;
  await cart.save();
  res.json({ ok: true, restored: true });
});
