import { Router } from 'express';
import mongoose from 'mongoose';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { fetchPublicTracking } from '../services/pathao.service.js';
import { Company } from '../models/company.model.js';
import { logger } from '../utils/logger.js';

// Public, no-auth tracking endpoint. Mirrors the data the customer-
// facing Pathao tracking page exposes — backed by the same
// `POST https://merchant.pathao.com/api/v1/user/tracking` call our
// internal timeline endpoint uses. Caller must provide the recipient's
// phone number as proof-of-ownership: this is exactly the rule Pathao
// itself enforces on the public endpoint.
//
// Mounted at /api/public/* BEFORE the global requireAuth middleware so
// it can be hit without a bearer token. Tenant context is NOT
// available here, so the company is resolved from the URL param.
//
// URL pattern: /api/public/:companyId/track/:consignmentId?phone=...
// The companyId in the path is what makes this multi-tenant-safe — the
// frontend renders the matching company's logo / favicon / title for
// the customer who clicks the link.

const router = Router();

function normaliseLog(logArr) {
  if (!Array.isArray(logArr)) return [];
  return logArr
    .map((e) => {
      const stage = Array.isArray(e?.grouped_status)
        ? String(e.grouped_status[0] || '')
        : '';
      const description = e?.desc || e?.description || '';
      const finalDesc = e?.notes
        ? `${description}${description ? ' ' : ''}— ${e.notes}`
        : description;
      return {
        status: stage,
        description: finalDesc,
        at: e?.created_at || null,
      };
    })
    .filter((e) => e.description);
}

// Look up the company by id and return ONLY the customer-safe branding
// fields — name + logo + favicon. We deliberately strip everything
// else (Woo credentials, Pathao tokens, SMTP secrets, internal alert
// email, etc.) because this endpoint is public.
async function loadPublicCompany(companyId) {
  if (!companyId) return null;
  if (!mongoose.isValidObjectId(companyId)) return null;
  try {
    const c = await Company.findById(companyId)
      .select('name logoUrl faviconUrl')
      .lean();
    if (!c) return null;
    return {
      id: String(c._id),
      name: c.name || '',
      logoUrl: c.logoUrl || '',
      faviconUrl: c.faviconUrl || '',
    };
  } catch (err) {
    logger.warn(`[publicTrack] company lookup failed for ${companyId}: ${err.message}`);
    return null;
  }
}

router.get(
  '/:companyId/track/:consignmentId',
  asyncHandler(async (req, res) => {
    const consignmentId = String(req.params.consignmentId || '').trim();
    const companyId = String(req.params.companyId || '').trim();
    const phoneNo = String(req.query.phone || '').trim();
    if (!consignmentId) {
      return res.status(400).json({ error: 'Consignment ID is required.' });
    }
    const company = await loadPublicCompany(companyId);
    if (!company) {
      // Wrong / deleted companyId in the URL. Return 404 so the
      // frontend can render a clean "this tracking link is no longer
      // valid" screen instead of trying to show Pathao data without
      // any branding.
      return res.status(404).json({
        error: 'Tracking link is not valid — the merchant could not be identified.',
      });
    }
    if (!phoneNo) {
      // Returning 200 with `phoneRequired:true` instead of 400 lets the
      // frontend land on the page with a "Enter your phone to view"
      // prompt rather than a hard error screen.
      return res.json({
        phoneRequired: true,
        company,
        consignmentId,
        events: [],
        state: null,
        order: null,
      });
    }
    try {
      const tracking = await fetchPublicTracking({ consignmentId, phoneNo });
      if (!tracking) {
        return res.json({
          company,
          consignmentId,
          events: [],
          state: null,
          order: null,
          notFound: true,
        });
      }
      return res.json({
        company,
        consignmentId,
        events: normaliseLog(tracking.log),
        state: tracking.state || null,
        order: tracking.order
          ? {
              consignment: tracking.order.consignment,
              created_at: tracking.order.created_at,
              order_description: tracking.order.order_description,
              recipient_name: tracking.order.recipient_name,
              recipient_address: tracking.order.recipient_address,
              merchant_name: tracking.order.merchant_name,
              merchant_logo: tracking.order.merchant_logo,
              collectable_amount: tracking.order.collectable_amount,
              cash_on_delivery: tracking.order.cash_on_delivery,
              estimated_date: tracking.order.estimated_date,
              transfer_status: tracking.order.transfer_status,
              transfer_status_updated_at:
                tracking.order.transfer_status_updated_at,
            }
          : null,
      });
    } catch (err) {
      logger.warn(`[publicTrack] ${consignmentId} failed: ${err.message}`);
      return res.status(502).json({
        error:
          'Tracking provider is temporarily unavailable. Please try again shortly.',
      });
    }
  }),
);

export default router;
