import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { runWithTenant } from '../utils/tenantContext.js';

// Verifies JWT, loads the User and (if scoped) the active Company, then
// runs the rest of the chain inside an AsyncLocalStorage context so any
// service deeper in the call stack can read the active tenant via
// utils/tenantContext.js helpers.
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Auth required' });

  let payload;
  try {
    payload = jwt.verify(token, config.auth.jwtSecret);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  try {
    const user = await User.findById(payload.sub).lean();
    if (!user) return res.status(401).json({ error: 'User no longer exists' });
    if (user.isActive === false) {
      return res.status(403).json({
        error: 'This account has been deactivated.',
      });
    }

    // Effective company resolution. Order matters:
    //   1. Host-based tenancy (req.hostCompany set by tenantFromHost)
    //      wins when enabled — operator on acme.brainybox.app is in
    //      Acme, full stop, regardless of who's signed in.
    //   2. Master JWT (effectiveCompanyId chosen via switch-company).
    //   3. Regular user's own companyId.
    //
    // The "subdomain wins" rule means a master that signs in on the
    // apex and tries to load acme.brainybox.app gets locked into the
    // Acme tenant even though their JWT may carry a different one.
    const isMaster = user.role === 'master';
    let effectiveCompanyId = null;
    let crossTenant = false; // flagged when JWT/user disagree with host

    if (req.hostCompany) {
      effectiveCompanyId = String(req.hostCompany._id);
      // Regular users who signed in for one tenant must not see another
      // tenant's data just because they typed the wrong hostname.
      if (!isMaster && user.companyId) {
        if (String(user.companyId) !== effectiveCompanyId) {
          crossTenant = true;
        }
      }
    } else if (req.tenantSlug && !req.tenantSlugKnown) {
      // Slug looked syntactically valid but no Company matched. Don't
      // fall through to apex behaviour — surface the 404 clearly so a
      // mistyped tenant URL is obvious instead of silently mapping to
      // the master picker.
      return res.status(404).json({ error: 'Unknown tenant' });
    } else {
      effectiveCompanyId = isMaster
        ? payload.effectiveCompanyId || null
        : user.companyId
          ? String(user.companyId)
          : null;
    }

    if (crossTenant) {
      return res.status(403).json({
        error: `This account belongs to a different tenant — sign in from the correct subdomain.`,
      });
    }

    let company = null;
    if (effectiveCompanyId) {
      company = await Company.findById(effectiveCompanyId);
      if (!company || !company.isActive) {
        return res.status(403).json({ error: 'Company unavailable' });
      }
    }

    req.user = user;
    req.company = company;
    req.isMaster = isMaster;
    // Carry the impersonator id forward so the activity log knows who's
    // actually behind the action.
    req.impersonatedBy = payload.impersonatedBy || null;

    runWithTenant({ user, company, companyId: effectiveCompanyId }, () =>
      next(),
    );
  } catch (err) {
    next(err);
  }
}

// Master-only gate. Mount AFTER requireAuth on routes that should be
// inaccessible to company-scoped users.
export function requireMaster(req, res, next) {
  if (req.user?.role !== 'master') {
    return res.status(403).json({ error: 'Master role required' });
  }
  next();
}

// Owner-or-master gate. Managers are elevated to the same capability set
// as owners, so they pass this gate too. Mount AFTER requireAuth +
// requireCompany.
export function requireOwner(req, res, next) {
  const role = req.user?.role;
  if (!['master', 'owner', 'manager'].includes(role)) {
    return res.status(403).json({ error: 'Owner role required' });
  }
  next();
}

// Manager-or-above gate (manager / owner / master). Used for routes that
// any operational user can hit but staff-level read-only users cannot.
export function requireManager(req, res, next) {
  const role = req.user?.role;
  if (!['master', 'owner', 'manager'].includes(role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  next();
}

// Tenant-scoped gate: rejects masters who haven't switched into a company
// yet (they need to pick one before they can access company-scoped data).
export function requireCompany(req, res, next) {
  if (!req.company) {
    return res
      .status(409)
      .json({ error: 'No active company — switch into one first' });
  }
  next();
}

// Re-binds the tenant context from req.user/req.company. Use this AFTER any
// middleware that breaks AsyncLocalStorage propagation (notably multer's
// stream-based file-upload layer). req.user/req.company are still populated
// because they live on the request object — only the ALS store is lost.
export function rebindTenant(req, res, next) {
  if (!req.user) return next();
  runWithTenant(
    {
      user: req.user,
      company: req.company,
      companyId: req.company ? String(req.company._id) : null,
    },
    () => next(),
  );
}
