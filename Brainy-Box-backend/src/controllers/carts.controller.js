import { asyncHandler } from '../middleware/asyncHandler.js';
import { Cart } from '../models/cart.model.js';
import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { Coupon } from '../models/coupon.model.js';
import { phoneKey } from '../utils/phone.js';
import { sendEmail } from '../services/email.service.js';
import {
  DEFAULT_CART_FOLLOWUP_SETTINGS,
  getCartFollowUpSettings,
  buildCartFollowUpVars,
  renderCartFollowUp,
  resolveFollowUpEmail,
  whatsappDeepLink,
} from '../services/cartFollowUp.service.js';
import { buildRecoveryProgress } from '../services/cartRecovery.service.js';
import { resolveCustomersForCarts } from '../services/cartCustomerLink.service.js';
import { resolveCouponForLead, formatCouponDiscount } from '../services/coupon.service.js';

// Portal-side read access to synced shopper carts (see cart.service.js /
// publicStorefront.controller.js's syncStorefrontCart). Read + archive only
// — carts are written exclusively by the storefront sync + order-creation
// flows, never edited from the portal.

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

export const listCarts = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  // Hide archived (soft-deleted) carts unless explicitly asked for —
  // same convention as listCustomers.
  if (req.query.includeDeleted === 'true') {
    // no filter — return everyone
  } else if (req.query.onlyDeleted === 'true') {
    q.isDeleted = true;
  } else {
    q.isDeleted = { $ne: true };
  }
  if (req.query.status && req.query.status !== 'all') {
    q.status = req.query.status;
  }
  if (req.query.identified === 'true') q.customerId = { $ne: null };
  if (req.query.identified === 'false') q.customerId = null;
  // Reachable at all? A cart with neither phone nor email can't be
  // followed up, by hand or by automation — worth filtering out when the
  // operator is working the list rather than browsing it.
  const contactable = [
    { 'identity.phone': { $nin: ['', null] } },
    { 'identity.email': { $nin: ['', null] } },
    { customerId: { $ne: null } },
  ];
  if (req.query.contactable === 'true') q.$and = [...(q.$and || []), { $or: contactable }];
  if (req.query.contactable === 'false') q.$and = [...(q.$and || []), { $nor: contactable }];
  // Whether anyone has followed up yet (manual follow-ups from this page
  // — the automation's own sends are the Recovery column's business).
  if (req.query.contacted === 'true') q.lastFollowUpAt = { $ne: null };
  if (req.query.contacted === 'false') q.lastFollowUpAt = null;
  // Cart value band.
  const minValue = Number(req.query.minValue);
  const maxValue = Number(req.query.maxValue);
  if (Number.isFinite(minValue) || Number.isFinite(maxValue)) {
    q.subtotal = {
      ...(Number.isFinite(minValue) ? { $gte: minValue } : {}),
      ...(Number.isFinite(maxValue) ? { $lte: maxValue } : {}),
    };
  }
  // Last-activity window — `to` covers the whole day.
  const from = req.query.from ? new Date(`${req.query.from}T00:00:00`) : null;
  const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : null;
  const validFrom = from && !Number.isNaN(from.getTime()) ? from : null;
  const validTo = to && !Number.isNaN(to.getTime()) ? to : null;
  if (validFrom || validTo) {
    q.lastActiveAt = {
      ...(validFrom ? { $gte: validFrom } : {}),
      ...(validTo ? { $lte: validTo } : {}),
    };
  }
  // Only carts with at least one item are useful to an operator — an empty
  // just-browsed session isn't "abandoned cart" material.
  q['lines.0'] = { $exists: true };

  // Free-text search. A cart carries its own `identity` snapshot, but an
  // identified cart's real name/email live on the linked Customer — so
  // match both, or searching a known shopper by name silently misses
  // every cart that was linked to their customer record.
  if (req.query.q) {
    const re = new RegExp(
      String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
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
      ...(customerIds.length
        ? [{ customerId: { $in: customerIds.map((c) => c._id) } }]
        : []),
    ];
  }

  const items = await Cart.find(q)
    .sort({ lastActiveAt: -1 })
    .limit(500)
    .populate('customerId', 'firstName lastName phone email');

  // Attach each identified cart's progress through the company's attached
  // recovery automation (if any) — one batched lookup for the whole page,
  // not one query per row.
  //
  // A cart that was never linked to its Customer still gets its progress:
  // the cart_abandoned automation resolves its customer by phone, so a
  // cart carrying only an identity snapshot can have been emailed already.
  // Resolving the same way here is what stops those rows showing "—".
  const settings = await getCartFollowUpSettings(req.company._id);
  const linked = await resolveCustomersForCarts(req.company._id, items);
  const customerIdFor = (c) =>
    c.customerId?._id || linked.get(String(c._id)) || null;
  const progress = await buildRecoveryProgress(
    req.company._id,
    settings.automationId,
    items.map(customerIdFor).filter(Boolean),
  );
  const withProgress = items.map((c) => {
    const o = c.toJSON();
    const customerId = customerIdFor(c);
    if (progress && customerId) {
      o.recoveryStages = progress.byCustomerId.get(String(customerId)) || null;
      o.recoveryAutomationTitle = progress.automationTitle;
    }
    return o;
  });

  res.json({ count: withProgress.length, items: withProgress });
});

export const getCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  }).populate('customerId', 'firstName lastName phone email');
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  res.json(cart);
});

// Soft-delete ("archive") — keeps the record (and its lines/identity) for
// the operator's history instead of destroying it outright. Same
// isDeleted/deletedAt/deletedBy convention as deleteCustomer.
export const deleteCart = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const cart = await Cart.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  cart.isDeleted = true;
  cart.deletedAt = new Date();
  cart.deletedBy = req.user._id;
  await cart.save();
  res.json({ ok: true, deleted: true });
});

export const restoreCart = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const cart = await Cart.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  cart.isDeleted = false;
  cart.deletedAt = null;
  cart.deletedBy = null;
  await cart.save();
  res.json({ ok: true, restored: true });
});

// ─── Cart follow-up ───────────────────────────────────────────────────
// The Carts page's "Follow up" action: one operator nudging one shopper,
// separate from the scheduled cart_abandoned automation.

export const getFollowUpSettings = asyncHandler(async (req, res) => {
  const settings = await getCartFollowUpSettings(req.company._id);
  res.json({ settings, defaults: DEFAULT_CART_FOLLOWUP_SETTINGS });
});

export const updateFollowUpSettings = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const body = req.body || {};
  const patch = {};
  for (const key of ['emailSubject', 'emailBody', 'whatsappMessage']) {
    if (typeof body[key] === 'string') patch[`cartFollowUpSettings.${key}`] = body[key];
  }
  if ('emailTemplateId' in body) {
    patch['cartFollowUpSettings.emailTemplateId'] = body.emailTemplateId || null;
  }
  if ('automationId' in body) {
    patch['cartFollowUpSettings.automationId'] = body.automationId || null;
  }
  if (Object.keys(patch).length) {
    await Company.updateOne({ _id: req.company._id }, { $set: patch });
  }
  res.json({ settings: await getCartFollowUpSettings(req.company._id) });
});

/**
 * Render a cart's follow-up without sending it.
 *
 * Powers BOTH the settings drawer preview and the WhatsApp action — the
 * portal cannot build the wa.me link itself, because rendering needs the
 * company's templates and the cart's lines, neither of which the browser
 * holds.
 */
export const previewFollowUp = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id }).lean();
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  const customer = await resolveCartCustomer(req.company._id, cart);
  const settings = await getCartFollowUpSettings(req.company._id);
  const vars = buildCartFollowUpVars(req.company, cart, customer);

  const resolved = await resolveFollowUpEmail(settings);
  const email = renderCartFollowUp(
    { ...settings, emailSubject: resolved.subject, emailBody: resolved.body },
    vars,
    'email',
  );
  const { text } = renderCartFollowUp(settings, vars, 'whatsapp');
  const phone = vars.customerPhone;

  res.json({
    email,
    emailSource: resolved.source,
    whatsapp: {
      text,
      phone,
      link: phone ? whatsappDeepLink(phone, text) : '',
    },
    recipientEmail: vars.customerEmail,
  });
});

/**
 * Send the email follow-up and record it.
 *
 * WhatsApp has no send path here on purpose: we cannot message on the
 * merchant's behalf, so the portal opens wa.me and then calls
 * recordFollowUp to log that it happened.
 */
export const sendFollowUpEmail = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  const customer = await resolveCartCustomer(req.company._id, cart);
  const vars = buildCartFollowUpVars(req.company, cart, customer);
  if (!vars.customerEmail) {
    return res
      .status(400)
      .json({ error: 'This cart has no email address to send to.' });
  }

  const settings = await getCartFollowUpSettings(req.company._id);
  const resolved = await resolveFollowUpEmail(settings);
  const { subject, html } = renderCartFollowUp(
    { ...settings, emailSubject: resolved.subject, emailBody: resolved.body },
    vars,
    'email',
  );

  await sendEmail(req.company, {
    to: vars.customerEmail,
    subject,
    html,
    triggeredBy: 'cart_followup',
    triggeredById: String(cart._id),
    sentBy: req.user._id,
  });

  await recordFollowUpOnCart(cart, 'email', req.user);
  res.json({ ok: true, sentTo: vars.customerEmail, lastFollowUpAt: cart.lastFollowUpAt });
});

/**
 * Manually issue a coupon to this cart's customer — the Recovery column's
 * fix for a "create-coupon" stage that failed or was skipped (e.g. the
 * automation step had no coupon picked, or its template got disabled
 * since). Delegates to the SAME resolveCouponForLead() the automation
 * engine and the popup lead-capture flow use, so mint-vs-reuse and
 * shared-vs-unique behave identically to a real automation run — this is
 * just a manual trigger for it, not a different code path.
 */
export const issueCoupon = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });

  const customer = await resolveCartCustomer(req.company._id, cart);
  if (!customer) {
    return res.status(400).json({ error: 'This cart has no linked customer to issue a coupon to.' });
  }

  const { couponTemplateId } = req.body || {};
  if (!couponTemplateId) {
    return res.status(400).json({ error: 'Pick a coupon to issue.' });
  }
  const template = await Coupon.findOne({ _id: couponTemplateId, companyId: req.company._id });
  if (!template) return res.status(404).json({ error: 'Coupon not found' });
  if (!template.isActive) {
    return res.status(400).json({ error: 'That coupon is disabled.' });
  }

  const issued = await resolveCouponForLead(req.company._id, {
    customer,
    coupon: template,
    source: 'merchant',
  });
  res.json({ code: issued.code, discount: formatCouponDiscount(issued) });
});

/** Log a follow-up the portal performed out-of-band (WhatsApp). */
export const recordFollowUp = asyncHandler(async (req, res) => {
  const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'email';
  const cart = await Cart.findOne({ _id: req.params.id, companyId: req.company._id });
  if (!cart) return res.status(404).json({ error: 'Cart not found' });
  await recordFollowUpOnCart(cart, channel, req.user);
  res.json({ ok: true, lastFollowUpAt: cart.lastFollowUpAt });
});

async function recordFollowUpOnCart(cart, channel, user) {
  const at = new Date();
  cart.followUps.push({
    channel,
    at,
    byUserId: user?._id || null,
    byName: user?.name || user?.email || '',
  });
  cart.lastFollowUpAt = at;
  cart.lastFollowUpChannel = channel;
  await cart.save();
}

/** Best-effort customer match so the template can greet by name. */
async function resolveCartCustomer(companyId, cart) {
  if (cart.customerId) {
    const byId = await Customer.findById(cart.customerId).lean();
    if (byId) return byId;
  }
  const phone = cart.identity?.phone;
  if (!phone) return null;
  const key = phoneKey(phone);
  if (!key) return null;
  return Customer.findOne({
    companyId,
    $or: [{ phoneKey: key }, { phone }],
  }).lean();
}
