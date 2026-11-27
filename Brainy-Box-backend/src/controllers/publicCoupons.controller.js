import mongoose from 'mongoose';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { findCouponByCode, evaluateCoupon } from '../services/coupon.service.js';
import { findCustomerForOrder } from '../services/automation.service.js';

// Public coupon validation for the storefront checkout's CouponField.
// Mounted BEFORE requireAuth — same tenant-resolution shape as
// publicOrders.controller.js / publicStorefront.controller.js (duplicated
// per that established convention rather than a shared helper, since it's
// a handful of lines each place).
async function withTenantCompany(req, res, work) {
  const lean = req.hostCompany;
  if (!lean || !mongoose.isValidObjectId(lean._id)) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  const company = await Company.findById(lean._id);
  if (!company || !company.isActive) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  if (company.storefrontEnabled !== true) {
    return res.status(403).json({ error: 'Storefront not published yet.' });
  }
  return runWithTenant({ company, companyId: String(company._id) }, () => work(company));
}

// POST /api/public/coupons/validate  { code, subtotal, email?, phone? }
export const validatePublicCoupon = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const { code, subtotal, email, phone } = req.body || {};
    const coupon = await findCouponByCode(company._id, code);
    if (!coupon) {
      return res.json({ eligible: false, reason: 'Coupon not found.', discountAmount: 0 });
    }

    // Look up (never create) a Customer by phone so returning shoppers get
    // real segment/tag/lifetime-order matching. A first-time guest simply
    // has no match yet — evaluateCoupon() treats that correctly (an
    // "everyone" coupon still applies; a segment-restricted one doesn't).
    const customer = await findCustomerForOrder(company._id, { billing: { phone } });

    const result = await evaluateCoupon(coupon, {
      customer,
      subtotal,
      billingEmail: email,
      billingPhone: phone,
    });
    res.json(result);
  });
});
