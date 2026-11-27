import mongoose from 'mongoose';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { Coupon } from '../models/coupon.model.js';
import { PopupCampaign } from '../models/popupCampaign.model.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { upsertLeadCustomer } from '../services/customer.service.js';
import { resolveCouponForLead } from '../services/coupon.service.js';
import { selectCampaignForVisitor } from '../services/popupCampaign.service.js';
import { attachCartIdentity } from '../services/cart.service.js';
import { sendEmail } from '../services/email.service.js';
import { triggerAutomations } from '../services/automation.service.js';
import { sendServerSideLead } from '../services/serverSideConversions.service.js';
import {
  signCustomerSessionToken,
  setCustomerSessionCookie,
} from '../services/customerSession.service.js';
import { logger } from '../utils/logger.js';

// Same tenant-resolution shape as publicOrders.controller.js /
// publicStorefront.controller.js — duplicated per that file's established
// convention rather than a shared helper.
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

function couponEmailHtml({ company, coupon, fullName }) {
  const value =
    coupon.type === 'percentage'
      ? `${coupon.value}% off`
      : coupon.type === 'fixed'
        ? `৳${coupon.value} off`
        : 'Free shipping';
  const greeting = fullName ? `Hi ${fullName},` : 'Hi there,';
  return `
    <div style="font-family:sans-serif;max-width:480px;margin:0 auto;">
      <p>${greeting}</p>
      <p>Thanks for stopping by ${company?.name || 'our shop'}! Here's your discount code:</p>
      <div style="text-align:center;margin:24px 0;padding:16px;border:2px dashed #10b981;border-radius:12px;">
        <div style="font-size:24px;font-weight:bold;letter-spacing:2px;color:#065f46;">${coupon.code}</div>
        <div style="font-size:14px;color:#374151;margin-top:4px;">${value}</div>
      </div>
      <p style="font-size:13px;color:#6b7280;">Apply it at checkout. Happy shopping!</p>
    </div>
  `.trim();
}

// POST /api/public/storefront/lead-capture
// Body: { email, phone, fullName?, sessionId?, campaignId? }
export const captureLead = asyncHandler(async (req, res) => {
  await withTenantCompany(req, res, async (company) => {
    const email = String(req.body?.email || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const fullName = String(req.body?.fullName || '').trim();
    const sessionId = req.body?.sessionId ? String(req.body.sessionId) : '';
    const campaignId = req.body?.campaignId ? String(req.body.campaignId) : '';

    if (!email || !phone) {
      return res.status(400).json({ error: 'Email and phone are required.' });
    }

    const customer = await upsertLeadCustomer(company._id, {
      phone,
      email,
      fullName,
      source: 'popup_lead_capture',
    });
    if (!customer) {
      return res.status(400).json({ error: 'Could not recognize that phone number.' });
    }

    // Prefer the exact campaign the storefront showed (echoed back as
    // `campaignId`) — falls back to re-selecting one server-side if it's
    // missing/stale/inactive, so a submission still succeeds.
    let campaign = campaignId
      ? await PopupCampaign.findOne({ _id: campaignId, companyId: company._id, isActive: true }).populate(
          'couponId',
        )
      : null;
    if (!campaign || !campaign.couponId?.isActive) {
      campaign = await selectCampaignForVisitor(company._id, { customer, isRegistered: true });
    }

    const coupon = campaign?.couponId?.isActive
      ? await resolveCouponForLead(company._id, { customer, coupon: campaign.couponId, source: 'popup_lead_capture' })
      : null;

    // Attach identity to this browser's cart (if any) so it shows up
    // identified in the portal's Carts page immediately — without
    // touching its actual line items.
    if (sessionId) {
      await attachCartIdentity(company._id, sessionId, {
        identity: { fullName, email, phone },
        customerId: customer._id,
      });
    }

    // Fire-and-forget: automation trigger + confirmation email + server-
    // side analytics ping. Each re-wraps in runWithTenant — setImmediate
    // callbacks run OUTSIDE the AsyncLocalStorage boundary this handler is
    // already inside, so getActiveCompany()/getActiveCompanyId() would
    // otherwise return nothing inside them (same footgun documented in
    // publicOrders.controller.js).
    if (coupon) {
      setImmediate(() => {
        runWithTenant({ company, companyId: String(company._id) }, () =>
          triggerAutomations('lead_captured', {
            companyId: company._id,
            customer,
            extra: { couponCode: coupon.code },
            triggeredBy: 'lead_captured',
            idempotencyKey: `lead_captured:${coupon._id}`,
          }),
        ).catch((err) => logger.warn(`[leadCapture] automation trigger failed: ${err.message}`));
      });
      setImmediate(() => {
        runWithTenant({ company, companyId: String(company._id) }, () =>
          sendEmail(company, {
            to: email,
            subject: `Your discount code for ${company.name || 'our shop'}`,
            html: couponEmailHtml({ company, coupon, fullName }),
            triggeredBy: 'lead_capture',
            triggeredById: String(customer._id),
          }),
        ).catch((err) => logger.warn(`[leadCapture] confirmation email failed: ${err.message}`));
      });
      setImmediate(() => {
        runWithTenant({ company, companyId: String(company._id) }, () =>
          sendServerSideLead({ company, customer, couponCode: coupon.code }),
        ).catch(() => {});
      });
    }

    // Mint the scoped session — see customerSession.service.js for the
    // full scope-boundary explanation. This is what makes "auto-login"
    // real rather than just a client-side localStorage claim.
    const token = signCustomerSessionToken({
      customerId: customer._id,
      companyId: company._id,
      sessionId,
    });
    setCustomerSessionCookie(res, token);

    res.json({
      ok: true,
      coupon: coupon ? { code: coupon.code, type: coupon.type, value: coupon.value } : null,
      customer: {
        fullName: fullName || `${customer.firstName || ''} ${customer.lastName || ''}`.trim(),
        email: customer.email || email,
        phone: customer.phone || phone,
      },
    });
  });
});

// GET /api/public/storefront/session/me
// Returns hand-picked fields only — see customerSession.service.js's
// scope-boundary comment for why this must never be `res.json(customer)`.
export const getCustomerSession = asyncHandler(async (req, res) => {
  if (!req.customerSession) return res.json({ signedIn: false });
  await withTenantCompany(req, res, async (company) => {
    if (String(company._id) !== String(req.customerSession.companyId)) {
      return res.json({ signedIn: false });
    }
    const customer = await Customer.findOne({
      _id: req.customerSession.customerId,
      companyId: company._id,
      isDeleted: { $ne: true },
    })
      .select('firstName lastName email phone billingAddress')
      .lean();
    if (!customer) return res.json({ signedIn: false });

    const now = new Date();
    const activeCoupon = await Coupon.findOne({
      companyId: company._id,
      assignedCustomerId: customer._id,
      isActive: true,
      $or: [{ endsAt: null }, { endsAt: { $gt: now } }],
    })
      .sort({ createdAt: -1 })
      .select('code type value')
      .lean();

    res.json({
      signedIn: true,
      customer: {
        fullName: `${customer.firstName || ''} ${customer.lastName || ''}`.trim(),
        email: customer.email || '',
        phone: customer.phone || '',
        district: customer.billingAddress?.state || '',
        address: customer.billingAddress?.address_1 || '',
      },
      activeCoupon: activeCoupon
        ? { code: activeCoupon.code, type: activeCoupon.type, value: activeCoupon.value }
        : null,
    });
  });
});
