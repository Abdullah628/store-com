import jwt from 'jsonwebtoken';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { config } from '../config/env.js';
import { logActivity } from '../middleware/activityLogger.js';

function signToken(user, { effectiveCompanyId, impersonatedBy } = {}) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
      // For master users this is set after /auth/switch-company. For
      // company-scoped users it's redundant (requireAuth derives it from
      // the user record) but still included so the FE can read it.
      effectiveCompanyId:
        effectiveCompanyId ??
        (user.companyId ? String(user.companyId) : null),
      // Set when this token represents an impersonation session — `sub` is
      // the impersonated user, `impersonatedBy` is the real user who
      // started the session (master / owner).
      impersonatedBy: impersonatedBy || undefined,
    },
    config.auth.jwtSecret,
    { expiresIn: config.auth.jwtExpiry },
  );
}

async function buildAuthPayload(user, { effectiveCompanyId, impersonatedBy } = {}) {
  let company = null;
  const cid =
    effectiveCompanyId ??
    (user.companyId ? String(user.companyId) : null);
  if (cid) {
    const c = await Company.findById(cid);
    if (c?.isActive) company = c.toJSON();
  }
  return {
    token: signToken(user, { effectiveCompanyId: cid, impersonatedBy }),
    user: user.toSafeJSON(),
    company,
    impersonatedBy: impersonatedBy || null,
  };
}

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }
  const user = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const ok = await user.verifyPassword(password);
  if (!ok) {
    await logActivity({
      actorId: user._id,
      actorRole: user.role,
      actorEmail: user.email,
      companyId: user.companyId || null,
      action: 'auth.login_failed',
      ip: req.ip,
      userAgent: req.headers['user-agent'] || '',
      statusCode: 401,
    });
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  if (user.isActive === false) {
    return res.status(403).json({
      error:
        'This account has been deactivated. Please contact your administrator.',
    });
  }

  // Effective company resolution at login time. Same priority as
  // requireAuth — host-based tenancy wins, falling through to the
  // user's home company / null for masters.
  //   · Logging in on acme.brainybox.app → JWT carries Acme's id.
  //   · A regular user whose home company doesn't match the host
  //     gets rejected with a clear error (same "subdomain wins" rule
  //     as requireAuth) so they realise they're on the wrong URL.
  let effectiveCompanyId;
  if (req.hostCompany) {
    if (
      user.role !== 'master' &&
      user.companyId &&
      String(user.companyId) !== String(req.hostCompany._id)
    ) {
      return res.status(403).json({
        error: 'This account belongs to a different tenant — sign in from the correct subdomain.',
      });
    }
    effectiveCompanyId = String(req.hostCompany._id);
  } else if (req.tenantSlug && !req.tenantSlugKnown) {
    return res.status(404).json({ error: 'Unknown tenant' });
  } else {
    effectiveCompanyId =
      user.role === 'master'
        ? null
        : user.companyId
          ? String(user.companyId)
          : null;
  }

  user.lastLoginAt = new Date();
  await user.save();

  await logActivity({
    actorId: user._id,
    actorRole: user.role,
    actorEmail: user.email,
    companyId: user.companyId || null,
    action: 'auth.login',
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });

  const payload = await buildAuthPayload(user, { effectiveCompanyId });
  res.json(payload);
});

// Audit-only logout. The client discards the JWT regardless — this
// endpoint exists so the activity log can record session ends with
// the same IP / device / geo as the rest of the trail.
export const logout = asyncHandler(async (req, res) => {
  await logActivity({
    actorId: req.user._id,
    actorRole: req.user.role,
    actorEmail: req.user.email,
    companyId: req.company?._id || req.user.companyId || null,
    impersonatedById: req.impersonatedBy || null,
    action: 'auth.logout',
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });
  res.json({ ok: true });
});

export const me = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id || req.user.sub);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({
    user: user.toSafeJSON(),
    company: req.company ? req.company.toJSON() : null,
    isMaster: user.role === 'master',
  });
});

export const switchCompany = asyncHandler(async (req, res) => {
  if (req.user?.role !== 'master') {
    return res.status(403).json({ error: 'Master role required' });
  }
  const { companyId } = req.params;
  const company = await Company.findById(companyId);
  if (!company || !company.isActive) {
    return res.status(404).json({ error: 'Company not found' });
  }
  // Re-load the master user to satisfy the User instance methods.
  const user = await User.findById(req.user._id);
  const payload = await buildAuthPayload(user, {
    effectiveCompanyId: String(company._id),
  });
  res.json(payload);
});

// Master clears their effective company (returns to "no tenant" state).
export const exitCompany = asyncHandler(async (req, res) => {
  if (req.user?.role !== 'master') {
    return res.status(403).json({ error: 'Master role required' });
  }
  const user = await User.findById(req.user._id);
  const payload = await buildAuthPayload(user, { effectiveCompanyId: null });
  res.json(payload);
});

// Master / owner starts impersonating a target user. The new token's `sub`
// is the target user; `impersonatedBy` carries the real user's id so the
// session can be unwound.
export const startImpersonation = asyncHandler(async (req, res) => {
  const realUser = req.user;
  const realRole = realUser.role;
  if (!['master', 'owner', 'manager'].includes(realRole)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }

  const { id } = req.params;
  const target = await User.findById(id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.isActive === false) {
    return res.status(400).json({ error: 'Cannot impersonate a deactivated user' });
  }
  if (String(target._id) === String(realUser._id)) {
    return res.status(400).json({ error: 'Cannot impersonate yourself' });
  }
  if (target.role === 'master') {
    return res.status(403).json({ error: 'Master users cannot be impersonated' });
  }

  // Owners / managers can only impersonate users inside their own company,
  // and never owners. Master can impersonate any non-master.
  if (realRole === 'owner' || realRole === 'manager') {
    if (
      !target.companyId ||
      String(target.companyId) !== String(realUser.companyId)
    ) {
      return res.status(403).json({
        error: 'You can only impersonate users in your own company',
      });
    }
    if (target.role === 'owner') {
      return res
        .status(403)
        .json({ error: 'Cannot impersonate an owner' });
    }
  }

  await logActivity({
    actorId: realUser._id,
    actorRole: realRole,
    actorEmail: realUser.email,
    companyId: target.companyId || null,
    action: 'auth.impersonate_start',
    targetType: 'user',
    targetId: String(target._id),
    meta: { targetEmail: target.email, targetRole: target.role },
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });

  const payload = await buildAuthPayload(target, {
    effectiveCompanyId: target.companyId ? String(target.companyId) : null,
    impersonatedBy: String(realUser._id),
  });
  res.json(payload);
});

// Stop impersonating — returns a fresh token for the original user. Token
// must currently be an impersonation token; we read `impersonatedBy` off
// the JWT (placed there by signToken).
export const stopImpersonation = asyncHandler(async (req, res) => {
  const impersonatedById = req.impersonatedBy;
  if (!impersonatedById) {
    return res
      .status(400)
      .json({ error: 'Not currently impersonating anyone' });
  }
  const realUser = await User.findById(impersonatedById);
  if (!realUser) {
    return res.status(404).json({ error: 'Original user not found' });
  }

  await logActivity({
    actorId: realUser._id,
    actorRole: realUser.role,
    actorEmail: realUser.email,
    companyId: req.user?.companyId || null,
    action: 'auth.impersonate_stop',
    targetType: 'user',
    targetId: String(req.user?._id || ''),
    meta: { stoppedFromEmail: req.user?.email },
    ip: req.ip,
    userAgent: req.headers['user-agent'] || '',
  });

  const effectiveCompanyId =
    realUser.role === 'master'
      ? null
      : realUser.companyId
        ? String(realUser.companyId)
        : null;
  const payload = await buildAuthPayload(realUser, { effectiveCompanyId });
  res.json(payload);
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 chars' });
  }
  const user = await User.findById(req.user._id || req.user.sub);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const ok = await user.verifyPassword(currentPassword || '');
  if (!ok) return res.status(401).json({ error: 'Current password is wrong' });
  user.passwordHash = await User.hashPassword(newPassword);
  await user.save();
  res.json({ ok: true });
});
