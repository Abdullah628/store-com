import { asyncHandler } from '../middleware/asyncHandler.js';
import { User } from '../models/user.model.js';
import { ActivityLog } from '../models/activityLog.model.js';
import { Company } from '../models/company.model.js';
import {
  fireUserInvited,
  firePasswordReset,
} from '../services/systemEmail.service.js';

// Permission helpers ─────────────────────────────────────────────────────────
function isMaster(actor) {
  return actor?.role === 'master';
}
// Owner-equivalent — managers were promoted to the same capability set as
// owners, so any check that previously meant "is owner" now means "is
// owner or manager". The function name is kept to avoid cascading renames.
function isOwner(actor) {
  return actor?.role === 'owner' || actor?.role === 'manager';
}
function sameCompany(actor, target) {
  if (!actor?.companyId || !target?.companyId) return false;
  return String(actor.companyId) === String(target.companyId);
}

// Roles a master may assign / manage.
const MASTER_ROLES = ['master', 'owner', 'manager', 'staff'];
// Roles an owner may assign / manage in their company.
const OWNER_ROLES = ['manager', 'staff'];

function canActOn(actor, target) {
  if (isMaster(actor)) return true;
  if (isOwner(actor)) {
    if (!sameCompany(actor, target)) return false;
    if (target.role === 'master' || target.role === 'owner') return false;
    return true;
  }
  return false;
}

// LIST ───────────────────────────────────────────────────────────────────────
export const listUsers = asyncHandler(async (req, res) => {
  const actor = req.user;
  let q = {};

  if (isMaster(actor)) {
    if (req.query.companyId) q.companyId = req.query.companyId;
    if (req.query.role) q.role = req.query.role;
  } else if (isOwner(actor)) {
    q.companyId = actor.companyId;
    q.role = { $in: OWNER_ROLES };
  } else {
    return res.status(403).json({ error: 'Owner or master required' });
  }

  if (req.query.q) {
    const re = new RegExp(req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [{ email: re }, { name: re }];
  }

  const users = await User.find(q)
    .sort({ createdAt: -1 })
    .populate('companyId', 'name slug');

  res.json({
    count: users.length,
    items: users.map((u) => ({
      ...u.toSafeJSON(),
      company: u.companyId
        ? {
            id: String(u.companyId._id),
            name: u.companyId.name,
            slug: u.companyId.slug,
          }
        : null,
    })),
  });
});

// CREATE ─────────────────────────────────────────────────────────────────────
export const createUser = asyncHandler(async (req, res) => {
  const actor = req.user;
  const { email, name, password, role, companyId } = req.body || {};

  if (!email || !password || !role) {
    return res
      .status(400)
      .json({ error: 'email, password and role are required' });
  }
  if (password.length < 8) {
    return res
      .status(400)
      .json({ error: 'Password must be at least 8 characters' });
  }

  let allowedRoles;
  let resolvedCompanyId;

  if (isMaster(actor)) {
    allowedRoles = MASTER_ROLES;
    if (role !== 'master' && !companyId) {
      return res
        .status(400)
        .json({ error: 'companyId is required for non-master roles' });
    }
    resolvedCompanyId = role === 'master' ? null : companyId;
  } else if (isOwner(actor)) {
    allowedRoles = OWNER_ROLES;
    resolvedCompanyId = actor.companyId; // owners always create within their own company
  } else {
    return res.status(403).json({ error: 'Owner or master required' });
  }

  if (!allowedRoles.includes(role)) {
    return res
      .status(403)
      .json({ error: `You cannot assign role "${role}"` });
  }

  const lowerEmail = String(email).toLowerCase().trim();
  const dup = await User.findOne({ email: lowerEmail });
  if (dup) return res.status(409).json({ error: 'Email already in use' });

  if (resolvedCompanyId) {
    const c = await Company.findById(resolvedCompanyId);
    if (!c) return res.status(404).json({ error: 'Company not found' });
  }

  const passwordHash = await User.hashPassword(password);
  const created = await User.create({
    email: lowerEmail,
    name: (name || '').trim(),
    passwordHash,
    role,
    companyId: resolvedCompanyId || null,
    isActive: true,
  });

  // Fire-and-forget `user_invited` system email so the new user knows
  // their login credentials. Uses the company the user belongs to (not
  // the actor's company — master could be creating users for other
  // tenants). Master-level user creations without a company are skipped.
  if (resolvedCompanyId) {
    setImmediate(() => {
      fireUserInvited({
        companyId: resolvedCompanyId,
        user: created,
        temporaryPassword: password,
        invitedByName: actor.name || actor.email,
      }).catch(() => {});
    });
  }

  res.status(201).json(created.toSafeJSON());
});

// UPDATE ─────────────────────────────────────────────────────────────────────
export const updateUser = asyncHandler(async (req, res) => {
  const actor = req.user;
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!canActOn(actor, target)) {
    return res.status(403).json({ error: 'Not allowed to modify this user' });
  }

  const updates = {};
  if (req.body.name !== undefined) updates.name = req.body.name;
  if (req.body.isActive !== undefined) updates.isActive = !!req.body.isActive;

  // Role changes — only master may shuffle roles, and they cannot demote
  // themselves below master here.
  if (req.body.role !== undefined) {
    if (!isMaster(actor)) {
      return res
        .status(403)
        .json({ error: 'Only master can change a role' });
    }
    if (!MASTER_ROLES.includes(req.body.role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    if (
      String(target._id) === String(actor._id) &&
      req.body.role !== 'master'
    ) {
      return res
        .status(400)
        .json({ error: 'Cannot demote your own master account' });
    }
    updates.role = req.body.role;
  }

  Object.assign(target, updates);
  await target.save();

  res.json(target.toSafeJSON());
});

// PASSWORD RESET ─────────────────────────────────────────────────────────────
export const resetPassword = asyncHandler(async (req, res) => {
  const actor = req.user;
  const { newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 8) {
    return res
      .status(400)
      .json({ error: 'Password must be at least 8 characters' });
  }
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!canActOn(actor, target)) {
    return res.status(403).json({ error: 'Not allowed to reset this user' });
  }
  if (String(target._id) === String(actor._id)) {
    return res
      .status(400)
      .json({ error: 'Use change-password to update your own password' });
  }

  target.passwordHash = await User.hashPassword(newPassword);
  target.passwordResetByAdmin = true;
  await target.save();

  // Fire-and-forget `password_reset` system email so the affected user
  // receives their new password. Uses the target's own company (not the
  // actor's — masters reset across tenants). Skipped for master accounts
  // since they have no company scope to look up a template under.
  if (target.companyId) {
    setImmediate(() => {
      firePasswordReset({
        companyId: target.companyId,
        user: target,
        newPassword,
        resetByName: actor.name || actor.email,
      }).catch(() => {});
    });
  }

  res.json({ ok: true });
});

// DELETE ─────────────────────────────────────────────────────────────────────
export const deleteUser = asyncHandler(async (req, res) => {
  const actor = req.user;
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (String(target._id) === String(actor._id)) {
    return res.status(400).json({ error: 'Cannot delete yourself' });
  }
  if (!canActOn(actor, target)) {
    return res.status(403).json({ error: 'Not allowed to delete this user' });
  }
  await target.deleteOne();
  res.json({ ok: true });
});

// ACTIVITY ──────────────────────────────────────────────────────────────────
export const userActivity = asyncHandler(async (req, res) => {
  const actor = req.user;
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!canActOn(actor, target) && String(target._id) !== String(actor._id)) {
    return res.status(403).json({ error: 'Not allowed' });
  }

  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  const items = await ActivityLog.find({
    $or: [{ actorId: target._id }, { impersonatedById: target._id }],
  })
    .sort({ createdAt: -1 })
    .limit(limit);

  res.json({ count: items.length, items });
});
