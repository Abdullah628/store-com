import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { hashApiKey } from '../utils/crypto.js';
import { phoneKey } from '../utils/phone.js';
import { runWithTenant } from '../utils/tenantContext.js';

// Auth for the external "agent" API (/api/agent/*) — a per-company shared
// secret in a header, NOT the staff JWT flow requireAuth.js implements.
// Meant for a trusted external caller (delivery partner, support tool, an
// AI/voice agent) that has no portal login of its own.
//
// The key identifies the tenant by itself (its hash is looked up directly
// against Company.agentApiKeyHash), so unlike requireAuth there's no
// separate company-resolution step and no `req.user` — this is
// service-to-service, not a person.
//
// Scoping: the SAME key can act in one of two modes, chosen per-request
// by the `X-Agent-Scope` header:
//   · 'admin' (default, and the only mode that existed before this) —
//     full access to every resource in the company: all customers, all
//     orders, dashboard/finance, write access everywhere.
//   · 'customer' — for a caller that's acting on behalf of ONE specific
//     shopper (the intended shape for a voice agent: the calling
//     platform hands over the caller's phone number from the call itself,
//     not something the caller could type in to impersonate someone
//     else). Requires `X-Agent-Customer-Phone`; resolves it to a Customer
//     via the same `phoneKey()` last-10-digit matching the rest of the
//     app uses, and every agent route then hard-scopes its query to that
//     ONE customer — never company-wide lists, never dashboard/finance.
//     An unrecognised phone is a 404, not a 401 — the KEY is still valid,
//     there's just no such customer yet.
export async function requireAgentApiKey(req, res, next) {
  const key = req.headers['x-agent-api-key'];
  if (!key || typeof key !== 'string') {
    return res.status(401).json({ error: 'X-Agent-Api-Key header required' });
  }

  try {
    const company = await Company.findOne({
      agentApiKeyHash: hashApiKey(key),
    }).select('+agentApiKeyHash');
    if (!company || !company.isActive) {
      return res.status(401).json({ error: 'Invalid API key' });
    }

    const scopeHeader = String(req.headers['x-agent-scope'] || 'admin')
      .trim()
      .toLowerCase();
    if (scopeHeader !== 'admin' && scopeHeader !== 'customer') {
      return res
        .status(400)
        .json({ error: 'X-Agent-Scope must be "admin" or "customer"' });
    }

    req.company = company;
    req.agentScope = scopeHeader;
    req.agentCustomer = null;

    if (scopeHeader === 'customer') {
      const rawPhone = req.headers['x-agent-customer-phone'];
      if (!rawPhone || typeof rawPhone !== 'string') {
        return res
          .status(400)
          .json({ error: 'X-Agent-Customer-Phone header required for customer scope' });
      }
      const key10 = phoneKey(rawPhone);
      if (!key10) {
        return res.status(400).json({ error: 'X-Agent-Customer-Phone is not a valid phone number' });
      }
      const customer = await Customer.findOne({
        companyId: company._id,
        phoneKey: key10,
        isDeleted: { $ne: true },
      });
      if (!customer) {
        return res.status(404).json({ error: 'No customer found for that phone number' });
      }
      req.agentCustomer = customer;
    }

    runWithTenant({ user: null, company, companyId: String(company._id) }, () =>
      next(),
    );
  } catch (err) {
    next(err);
  }
}

// Route-level gate for admin-only agent endpoints (dashboard/finance,
// company-wide writes). Mount AFTER requireAgentApiKey.
export function requireAgentAdminScope(req, res, next) {
  if (req.agentScope !== 'admin') {
    return res.status(403).json({ error: 'This endpoint requires admin scope' });
  }
  next();
}

// Route-level gate for the "me" self-service endpoints (a customer-scoped
// caller acting on their own record). Mount AFTER requireAgentApiKey.
export function requireAgentCustomerScope(req, res, next) {
  if (req.agentScope !== 'customer') {
    return res.status(403).json({ error: 'This endpoint requires customer scope' });
  }
  next();
}
