import { Coupon } from '../models/coupon.model.js';
import { CouponRedemption } from '../models/couponRedemption.model.js';
import { matchesAudience } from './automation.service.js';
import { logger } from '../utils/logger.js';

export async function findCouponByCode(companyId, code) {
  if (!code) return null;
  return Coupon.findOne({ companyId, code: String(code).trim().toUpperCase() });
}

// Percentage/fixed clamped to [0, subtotal] so a misconfigured value (e.g.
// a fixed discount bigger than the cart) can never produce a negative
// order total. free_shipping returns 0 here on purpose — it's represented
// by the caller zeroing the shipping charge directly, not as a
// discount_total line. One concept, one representation.
export function computeDiscount(coupon, subtotal) {
  const sub = Math.max(0, Number(subtotal) || 0);
  if (coupon.type === 'percentage') {
    return Math.min(sub, Math.max(0, (sub * (Number(coupon.value) || 0)) / 100));
  }
  if (coupon.type === 'fixed') {
    return Math.min(sub, Math.max(0, Number(coupon.value) || 0));
  }
  return 0;
}

function audienceIsEmpty(audience) {
  const a = audience || {};
  return (
    !(a.segments?.length) &&
    !(a.includeTags?.length) &&
    !(a.excludeTags?.length) &&
    !a.minStarRating &&
    !a.minLifetimeOrders
  );
}

/**
 * Decide whether `coupon` can be applied right now.
 * @param {object} opts.customer - looked-up Customer doc, or null/undefined
 *   for a not-yet-identified shopper (e.g. a first-time guest — no Customer
 *   row exists until AFTER order creation). NOT creating one here is
 *   intentional; this function only reads.
 * @param {object} [opts.trustedOverride] - portal-only: when true, audience
 *   and min-purchase mismatches downgrade to a warning instead of a hard
 *   reject (a manual admin application is a deliberate exception). Usage
 *   limits and dates are ALWAYS hard-enforced regardless.
 */
export async function evaluateCoupon(
  coupon,
  { customer, subtotal, billingEmail, billingPhone, trustedOverride = false } = {},
) {
  const fail = (reason) => ({ eligible: false, reason, discountAmount: 0, warning: null });

  if (!coupon) return fail('Coupon not found.');
  if (!coupon.isActive) return fail('This coupon is no longer active.');

  const now = new Date();
  if (coupon.startsAt && now < coupon.startsAt) return fail('This coupon is not active yet.');
  if (coupon.endsAt && now > coupon.endsAt) return fail('This coupon has expired.');

  if (coupon.usageLimitTotal != null && coupon.usedCount >= coupon.usageLimitTotal) {
    return fail('This coupon has reached its usage limit.');
  }

  const sub = Math.max(0, Number(subtotal) || 0);

  let warning = null;
  const reject = (msg) => {
    if (trustedOverride) {
      warning = msg;
      return false;
    }
    return true;
  };

  if (coupon.minOrderAmount && sub < coupon.minOrderAmount) {
    if (reject(`Order is below the ৳${coupon.minOrderAmount} minimum for this coupon.`)) {
      return fail(`Minimum order of ৳${coupon.minOrderAmount} required.`);
    }
  }

  if (coupon.requireEmail && !String(billingEmail || customer?.email || '').trim()) {
    if (reject('This coupon requires an email address on the order.')) {
      return fail('This coupon requires an email address.');
    }
  }
  if (coupon.requirePhone && !String(billingPhone || customer?.phone || '').trim()) {
    if (reject('This coupon requires a phone number on the order.')) {
      return fail('This coupon requires a phone number.');
    }
  }

  if (coupon.assignedCustomerId) {
    const cid = String(customer?._id || customer?.id || '');
    if (!cid || cid !== String(coupon.assignedCustomerId)) {
      if (reject('This coupon is assigned to a different customer.')) {
        return fail('This coupon is assigned to a different customer.');
      }
    }
  }

  // Per-customer cap needs a live redemption count — only checkable once a
  // customer is identified. Skipped for an unidentified first-time guest
  // (nothing to count yet).
  if (customer?._id && coupon.usageLimitPerCustomer != null) {
    const usedByCustomer = await CouponRedemption.countDocuments({
      couponId: coupon._id,
      customerId: customer._id,
    });
    if (usedByCustomer >= coupon.usageLimitPerCustomer) {
      if (reject('This customer has already used this coupon.')) {
        return fail('You have already used this coupon.');
      }
    }
  }

  // matchesAudience() returns false whenever `customer` is falsy — but an
  // "everyone" coupon (empty audience) must not reject a brand-new guest
  // who has no Customer row yet. Only actually call it when the audience
  // has real constraints to check.
  const audience = coupon.audience || {};
  if (!audienceIsEmpty(audience)) {
    if (!matchesAudience(customer, audience)) {
      if (reject('This coupon is restricted to a specific customer segment/tag.')) {
        return fail('This coupon is not available for your account.');
      }
    }
  }

  if (coupon.maxLifetimeOrders != null) {
    const priorOrders = customer?.stats?.totalOrders || 0;
    if (priorOrders > coupon.maxLifetimeOrders) {
      if (reject('This coupon is for new customers only.')) {
        return fail('This coupon is for new customers only.');
      }
    }
  }

  return {
    eligible: true,
    reason: '',
    warning,
    discountAmount: computeDiscount(coupon, sub),
  };
}

/**
 * Record a successful redemption. Never throws — a coupon-tracking hiccup
 * must not undo or block an already-created order. Idempotent per
 * (companyId, orderId): calling this twice for the same order is a no-op
 * the second time.
 */
export async function redeemCoupon(
  coupon,
  { companyId, customerId, orderId, discountAmount, orderNumber, orderTotal },
) {
  try {
    const already = await CouponRedemption.findOne({
      companyId,
      orderId: String(orderId),
    })
      .select('_id')
      .lean();
    if (already) return { redeemed: true, alreadyRedeemed: true };

    // Atomic increment guarded by the usage-limit filter — the sole hard
    // enforcement point for concurrent-checkout races. A lost race here
    // (limit already hit) means THIS call doesn't record a redemption; the
    // order that already applied the discount is never blocked or undone.
    const filter = { _id: coupon._id, companyId };
    if (coupon.usageLimitTotal != null) {
      filter.usedCount = { $lt: coupon.usageLimitTotal };
    }
    const updated = await Coupon.findOneAndUpdate(filter, { $inc: { usedCount: 1 } });
    if (!updated) {
      logger.warn(
        `[coupon] ${coupon.code} hit its usage limit at redemption time (order ${orderId}) — order keeps its already-applied discount, usage not recorded`,
      );
      return { redeemed: false };
    }

    try {
      await CouponRedemption.create({
        companyId,
        couponId: coupon._id,
        customerId: customerId || null,
        orderId: String(orderId),
        discountAmount: Number(discountAmount) || 0,
        orderNumber: orderNumber || '',
        orderTotal: Number(orderTotal) || 0,
      });
    } catch (err) {
      // Duplicate order — a concurrent call for the exact same order won
      // the race between our findOne check and this create. Harmless: the
      // other call's redemption row already exists; our usedCount bump is
      // a rare, tiny over-count.
      if (err.code !== 11000) throw err;
    }
    return { redeemed: true };
  } catch (err) {
    logger.warn(`[coupon] redeemCoupon failed for ${coupon?.code} (order ${orderId}): ${err.message}`);
    return { redeemed: false };
  }
}

function randomCode(len) {
  return Math.random().toString(36).slice(2, 2 + len).toUpperCase();
}

async function mintUniqueCode(companyId, prefix) {
  for (let i = 0; i < 5; i += 1) {
    const code = `${prefix}-${randomCode(6)}`;
    // eslint-disable-next-line no-await-in-loop
    const clash = await Coupon.findOne({ companyId, code }).select('_id').lean();
    if (!clash) return code;
  }
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Resolve which coupon a lead-captured customer should actually be given,
 * for a campaign that has already picked `coupon` as its offer (see
 * popupCampaign.service.js's selectCampaignForVisitor).
 *
 * - `coupon.popupCodeMode === 'shared'` (default): everyone gets THIS SAME
 *   code back — its own `usedCount` is the true redemption count, no
 *   cloning, no extra bookkeeping.
 * - `'unique'`: clone a fresh single-use code per customer, same as before,
 *   but scoped to `clonedFromCouponId: coupon._id` so a merchant running
 *   several unique-mode campaigns doesn't cross-reuse the wrong customer's
 *   code from a DIFFERENT campaign. Reusing an existing unexpired clone
 *   for the same (customer, coupon) pair is both an anti-abuse guard
 *   (repeated popup submissions don't mint infinite codes) and the
 *   idempotency anchor the lead_captured automation trigger keys off.
 */
export async function resolveCouponForLead(companyId, { customer, coupon, source = 'popup_lead_capture' } = {}) {
  if (!customer?._id) {
    throw new Error('resolveCouponForLead requires a customer with an _id');
  }
  if (!coupon) return null;
  if (coupon.popupCodeMode !== 'unique') return coupon;

  const now = new Date();
  const existing = await Coupon.findOne({
    companyId,
    assignedCustomerId: customer._id,
    clonedFromCouponId: coupon._id,
    isActive: true,
    $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
  }).sort({ createdAt: -1 });
  if (existing) return existing;

  const code = await mintUniqueCode(companyId, 'WELCOME');
  const endsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  return Coupon.create({
    companyId,
    code,
    type: coupon.type,
    value: coupon.value,
    description: coupon.description,
    minOrderAmount: coupon.minOrderAmount,
    assignedCustomerId: customer._id,
    clonedFromCouponId: coupon._id,
    usageLimitTotal: 1,
    usageLimitPerCustomer: 1,
    startsAt: now,
    endsAt,
    source,
    isActive: true,
  });
}

/**
 * The discount amount alone, formatted for display — no "off"/"discount"
 * wording baked in, since that word belongs in the surrounding template
 * copy (e.g. "{{discount}} ছাড়"), not the variable itself. Suffixed, not
 * prefixed: "10%" / "100৳", never "%10" or "৳100".
 */
export function formatCouponDiscount(coupon) {
  if (!coupon) return '';
  if (coupon.type === 'percentage') return `${coupon.value}%`;
  if (coupon.type === 'fixed') return `${coupon.value}৳`;
  if (coupon.type === 'free_shipping') return 'ফ্রি ডেলিভারি';
  return '';
}
