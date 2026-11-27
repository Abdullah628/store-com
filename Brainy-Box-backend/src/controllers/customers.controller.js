import { asyncHandler } from '../middleware/asyncHandler.js';
import { Customer } from '../models/customer.model.js';
import { Company } from '../models/company.model.js';
import {
  syncCustomersFromOrders,
  applyDerived,
  canonicalPhone,
  findCustomerByPhone,
  getCustomerSettings,
  DEFAULT_CUSTOMER_SETTINGS,
} from '../services/customer.service.js';
import { phoneKey } from '../utils/phone.js';
import {
  snapshotCustomerState,
  fireCustomerStateChange,
} from '../services/automation.service.js';
import { fetchAllOrders } from '../services/woo.service.js';
import { writeDiff } from '../services/activityDiff.js';

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

export const listCustomers = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  // Hide soft-deleted unless explicitly asked for.
  if (req.query.includeDeleted === 'true') {
    // no filter — return everyone
  } else if (req.query.onlyDeleted === 'true') {
    q.isDeleted = true;
  } else {
    q.isDeleted = { $ne: true };
  }
  if (req.query.segment && req.query.segment !== 'all') q.segment = req.query.segment;
  if (req.query.minStars) q.starRating = { $gte: Number(req.query.minStars) };
  if (req.query.tag) q.tags = req.query.tag;
  if (req.query.blocked === 'true') q.isBlocked = true;
  // 'yes' = has ordered at least once ("Customers"); 'no' = never ordered
  // ("Leads" — e.g. popup/lead-capture-only contacts).
  if (req.query.ordered === 'yes') q['stats.totalOrders'] = { $gt: 0 };
  else if (req.query.ordered === 'no') q['stats.totalOrders'] = { $lte: 0 };
  if (req.query.q) {
    const re = new RegExp(
      req.query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i',
    );
    q.$or = [
      { firstName: re },
      { lastName: re },
      { email: re },
      { phone: re },
    ];
  }

  const sort = (() => {
    switch (req.query.sort) {
      case 'spent':
        return { 'stats.totalSpent': -1 };
      case 'orders':
        return { 'stats.totalOrders': -1 };
      case 'recent':
        return { 'stats.lastOrderAt': -1 };
      case 'stars':
        return { starRating: -1 };
      default:
        return { 'stats.lastOrderAt': -1 };
    }
  })();

  const items = await Customer.find(q).sort(sort).limit(500);
  res.json({ count: items.length, items });
});

export const getCustomer = asyncHandler(async (req, res) => {
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });

  // Pull every WC order for this customer's phone so the detail drawer
  // can render an Orders tab. Match on the last-10-digit `phoneKey`
  // (not the full E.164 / legacy string) so format variants between the
  // customer record and the order's billing.phone don't hide orders.
  // Previously this compared `canonicalPhone(billing.phone) === c.phone`
  // which silently returned 0 rows whenever the two were in different
  // shapes (e.g. customer stored as `01712...`, order billing in `+880...`).
  const customerKey = c.phoneKey || phoneKey(c.phone);
  let orders = [];
  try {
    const all = await fetchAllOrders({});
    orders = all
      .filter((o) => phoneKey(o.billing?.phone) === customerKey)
      .sort(
        (a, b) =>
          new Date(b.date_created).getTime() -
          new Date(a.date_created).getTime(),
      )
      .slice(0, 100);
  } catch (e) {
    // WC down? Return the customer doc anyway.
  }

  res.json({ customer: c, orders });
});

export const createCustomer = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const {
    phone,
    email,
    firstName,
    lastName,
    notes,
    billingAddress,
    shippingAddress,
    children,
    manualTags,
  } = req.body || {};
  const canon = canonicalPhone(phone);
  if (!canon) {
    return res.status(400).json({ error: 'Phone number is required' });
  }
  // Match by phoneKey (last 10 digits) so we catch existing customers
  // regardless of whether their stored phone is in E.164 (`+880...`)
  // or legacy (`01...`) form. Without this, a manager creating a new
  // customer with `01712345678` could end up with a duplicate beside
  // the existing `+8801712345678` record.
  const inputKey = phoneKey(phone);
  const existing = await Customer.findOne({
    companyId: req.company._id,
    $or: [{ phoneKey: inputKey }, { phone: canon }],
  });
  if (existing) {
    if (existing.isDeleted) {
      return res.status(409).json({
        error:
          'A deleted customer with this phone exists. Restore them from the Archive view, or use a different phone.',
      });
    }
    return res.status(409).json({ error: 'Customer with this phone already exists' });
  }
  const c = new Customer({
    companyId: req.company._id,
    phone: canon,
    email: (email || '').toLowerCase().trim(),
    firstName: (firstName || '').trim(),
    lastName: (lastName || '').trim(),
    notes: (notes || '').trim(),
    billingAddress: billingAddress || {},
    shippingAddress: shippingAddress || {},
    children: Array.isArray(children)
      ? children
          .filter((ch) => ch?.name)
          .map((ch) => ({
            name: ch.name.trim(),
            gender: ['Male', 'Female', 'Other'].includes(ch.gender)
              ? ch.gender
              : null,
            dob: ch.dob ? new Date(ch.dob) : null,
            notes: ch.notes || '',
            sourceOrderId: null,
          }))
      : [],
    manualTags: Array.isArray(manualTags)
      ? manualTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : [],
  });
  const settings = await getCustomerSettings(req.company._id);
  applyDerived(c, settings);
  await c.save();
  res.status(201).json(c);
});

export const updateCustomer = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });

  // Two snapshots: the automation-state snapshot (for segment/tag
  // change hooks) and a raw field copy for the activity-log diff.
  const before = snapshotCustomerState(c);
  const customerBefore = c.toObject();

  const updatable = [
    'email',
    'firstName',
    'lastName',
    'notes',
    'isBlocked',
    'billingAddress',
    'shippingAddress',
  ];
  for (const k of updatable) {
    if (req.body[k] !== undefined) c[k] = req.body[k];
  }

  // Phone change — the canonical identity key. Validate format + check
  // that the target phoneKey (last 10 digits) isn't already taken by
  // another customer in any format. Matching on phoneKey (not the full
  // E.164) catches the legacy `01...` form that pre-migration records
  // still have.
  if (req.body.phone !== undefined) {
    const newPhone = canonicalPhone(req.body.phone);
    if (!newPhone) {
      return res.status(400).json({ error: 'Phone number is required' });
    }
    const newKey = phoneKey(req.body.phone);
    const currentKey = c.phoneKey || phoneKey(c.phone);
    if (newKey !== currentKey) {
      const dup = await Customer.findOne({
        companyId: req.company._id,
        $or: [{ phoneKey: newKey }, { phone: newPhone }],
        _id: { $ne: c._id },
      });
      if (dup) {
        return res.status(409).json({
          error: dup.isDeleted
            ? `Another customer with phone ${newPhone} exists but is deleted. Restore them from the Archive first, then move data manually.`
            : `Another customer already uses phone ${newPhone}.`,
        });
      }
      c.phone = newPhone;
      // phoneKey is recomputed in the model's pre-save hook.
    }
  }
  if (Array.isArray(req.body.manualTags)) {
    c.manualTags = req.body.manualTags
      .map((t) => String(t).trim().toLowerCase())
      .filter(Boolean);
  }
  const settings = await getCustomerSettings(req.company._id);
  applyDerived(c, settings);
  await c.save();
  writeDiff({
    req,
    targetType: 'Customer',
    targetId: c._id,
    before: customerBefore,
    after: c,
    action: 'customers.update',
  });
  res.json(c);
  // Fire-and-forget: a manual edit may have added a tag or pushed the
  // customer into a higher segment (e.g. operator un-blocked them). Run
  // automation hooks after the response so the UI isn't blocked on email.
  setImmediate(() => {
    fireCustomerStateChange(c, before).catch(() => {});
  });
});

// Children — append / update / delete
// Flatten every child across the tenant's customers into a single
// list — one row per child, parent + birthday joined in. Used by the
// dedicated "Children" page in the sidebar where the operator wants
// the whole roster at a glance (search/edit/delete) without drilling
// into individual customer cards. Excludes soft-deleted customers so
// orphaned baby records don't leak.
export const listAllChildren = asyncHandler(async (req, res) => {
  const customers = await Customer.find({
    companyId: req.company._id,
    isDeleted: { $ne: true },
    'children.0': { $exists: true },
  })
    .select('phone email firstName lastName children stats')
    .lean();

  const rows = [];
  for (const c of customers) {
    const parentName =
      `${c.firstName || ''} ${c.lastName || ''}`.trim() || c.phone;
    for (const child of c.children || []) {
      rows.push({
        customerId: String(c._id),
        childId: String(child._id),
        name: child.name,
        gender: child.gender || null,
        dob: child.dob || null,
        notes: child.notes || '',
        sourceOrderId: child.sourceOrderId || null,
        createdAt: child.createdAt || null,
        parentName,
        parentPhone: c.phone,
        parentEmail: c.email || '',
        // Parent's order timeline — surfaced so the Children page
        // can filter by "child of a customer whose first/last order
        // was in this range".
        parentFirstOrderAt: c.stats?.firstOrderAt || null,
        parentLastOrderAt: c.stats?.lastOrderAt || null,
      });
    }
  }
  // Newest first so just-added rows surface at the top.
  rows.sort(
    (a, b) =>
      new Date(b.createdAt || 0).getTime() -
      new Date(a.createdAt || 0).getTime(),
  );
  res.json({ count: rows.length, items: rows });
});

export const addChild = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  const { name, gender, dob, notes } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Name is required' });
  c.children.push({
    name: name.trim(),
    gender: ['Male', 'Female', 'Other'].includes(gender) ? gender : null,
    dob: dob ? new Date(dob) : null,
    notes: notes || '',
    sourceOrderId: null,
  });
  await c.save();
  res.status(201).json(c);
});

export const updateChild = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  const child = c.children.id(req.params.childId);
  if (!child) return res.status(404).json({ error: 'Child not found' });
  for (const k of ['name', 'gender', 'dob', 'notes']) {
    if (req.body[k] !== undefined) {
      child[k] = k === 'dob' ? (req.body[k] ? new Date(req.body[k]) : null) : req.body[k];
    }
  }
  await c.save();
  res.json(c);
});

export const deleteChild = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  const child = c.children.id(req.params.childId);
  if (!child) return res.status(404).json({ error: 'Child not found' });
  child.deleteOne();
  await c.save();
  res.json(c);
});

// Sync all customers from current WC orders
export const syncFromOrders = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const out = await syncCustomersFromOrders(req.company._id, {
    fromDate: req.body?.fromDate,
  });
  res.json(out);
});

// Bulk-lookup endpoint for the Orders list page. Body: { phones: [...] }
// Returns { byPhone: { '<phoneKey>': { id, segment, ... } } } — keyed by
// the last-10-digit phoneKey so the join is country-code-agnostic. The
// frontend re-computes phoneKey() locally for each order's billing.phone
// to find the matching customer record.
//
// Why phoneKey and not canonical E.164? E.164 normalisation depends on
// the country (BD vs. IN vs. UK), and orders frequently arrive with
// missing or wrong country values. The last-10-digit key bypasses all
// of that — it's the same dedup rule the customer.phoneKey index uses.
export const lookupByPhones = asyncHandler(async (req, res) => {
  const rawPhones = (req.body?.phones || []).filter(Boolean);
  if (rawPhones.length === 0) return res.json({ byPhone: {} });
  const keys = [...new Set(rawPhones.map(phoneKey).filter(Boolean))];
  // Canonical-phone fallback covers legacy rows that haven't been
  // backfilled with a phoneKey yet. Once the migration completes this
  // branch becomes a no-op.
  const canonPhones = rawPhones.map((p) => canonicalPhone(p)).filter(Boolean);
  const customers = await Customer.find({
    companyId: req.company._id,
    $or: [
      ...(keys.length ? [{ phoneKey: { $in: keys } }] : []),
      ...(canonPhones.length ? [{ phone: { $in: canonPhones } }] : []),
    ],
  }).select(
    'phone phoneKey segment starRating tags isBlocked firstName lastName stats',
  );
  const byPhone = {};
  for (const c of customers) {
    const k = c.phoneKey || phoneKey(c.phone);
    if (!k) continue;
    byPhone[k] = {
      id: c._id.toString(),
      firstName: c.firstName,
      lastName: c.lastName,
      segment: c.segment,
      starRating: c.starRating,
      tags: c.tags,
      isBlocked: c.isBlocked,
      totalOrders: c.stats?.totalOrders || 0,
      totalSpent: c.stats?.totalSpent || 0,
      cancelRate: c.stats?.cancelRate || 0,
    };
  }
  res.json({ byPhone });
});

// Soft-delete — keeps the record so the operator's audit trail is intact
// AND so the auto-sync hooks (orders create/edit/Pathao) know not to
// resurrect the customer. Hard-delete is intentionally not exposed.
export const deleteCustomer = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  c.isDeleted = true;
  c.deletedAt = new Date();
  c.deletedBy = req.user._id;
  await c.save();
  res.json({ ok: true, deleted: true });
});

export const restoreCustomer = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const c = await Customer.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!c) return res.status(404).json({ error: 'Customer not found' });
  c.isDeleted = false;
  c.deletedAt = null;
  c.deletedBy = null;
  await c.save();
  res.json({ ok: true, restored: true });
});

// ─── Settings (thresholds, auto-tag rules, custom tags) ────────────────────
export const getSettings = asyncHandler(async (req, res) => {
  const s = await getCustomerSettings(req.company._id);
  res.json({
    settings: s,
    defaults: DEFAULT_CUSTOMER_SETTINGS,
  });
});

export const updateSettings = asyncHandler(async (req, res) => {
  if (!['master', 'owner', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const allowed = [
    'silverMin',
    'goldMin',
    'platinumMin',
    'repeatMinOrders',
    'highCancelRate',
    'highCancelMinOrders',
    'atRiskDays',
    'atRiskMinOrders',
    'fiveStarMinOrders',
    'fiveStarMaxCancelRate',
    'fourStarMinOrders',
    'fourStarMaxCancelRate',
    'threeStarMinOrders',
    'penaltyMinOrders',
    'penaltyMinCancelRate',
    'customTags',
  ];
  const patch = {};
  for (const k of allowed) {
    if (req.body[k] !== undefined) patch[k] = req.body[k];
  }
  // Normalise: customTags array must be sane.
  if (patch.customTags && Array.isArray(patch.customTags)) {
    patch.customTags = patch.customTags
      .filter((t) => t?.name?.trim())
      .map((t) => ({
        name: t.name.trim().toLowerCase().replace(/\s+/g, '_'),
        description: (t.description || '').toString().slice(0, 240),
        color: [
          'slate',
          'rose',
          'amber',
          'emerald',
          'sky',
          'indigo',
          'violet',
          'fuchsia',
          'teal',
        ].includes(t.color)
          ? t.color
          : 'slate',
      }));
  }
  const company = await Company.findById(req.company._id);
  if (!company) return res.status(404).json({ error: 'Company not found' });
  company.customerSettings = {
    ...(company.customerSettings?.toObject?.() || company.customerSettings || {}),
    ...patch,
  };
  await company.save();
  const merged = await getCustomerSettings(req.company._id);
  res.json({ ok: true, settings: merged });
});
