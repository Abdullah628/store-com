import { asyncHandler } from '../middleware/asyncHandler.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import {
  listDomains,
  addDomain,
  verifyDomain,
  removeDomain,
} from '../services/customDomain.service.js';

// Portal-facing custom-domain controls. Each tenant manages its OWN domains
// (the routes are mounted behind requireAuth + tenant scoping), so every
// handler operates on the active company only.

function activeCompanyId(req) {
  const company = req.company || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return String(company._id || company.id);
}

// GET /api/domains — list this company's custom domains + DNS instructions.
export const getDomains = asyncHandler(async (req, res) => {
  const items = await listDomains(activeCompanyId(req));
  res.json({ items });
});

// POST /api/domains  body: { hostname }
export const postDomain = asyncHandler(async (req, res) => {
  const domain = await addDomain(activeCompanyId(req), req.body?.hostname);
  res.status(201).json(domain);
});

// POST /api/domains/:id/verify — run a DNS check now.
export const postVerifyDomain = asyncHandler(async (req, res) => {
  const domain = await verifyDomain(activeCompanyId(req), req.params.id);
  res.json(domain);
});

// DELETE /api/domains/:id
export const deleteDomain = asyncHandler(async (req, res) => {
  const result = await removeDomain(activeCompanyId(req), req.params.id);
  res.json(result);
});
