import { Customer, CUSTOMER_SEGMENTS } from '../models/customer.model.js';
import { Company } from '../models/company.model.js';
import { fetchAllOrders } from './woo.service.js';
import {
  snapshotCustomerState,
  fireCustomerStateChange,
  triggerAutomations,
} from './automation.service.js';
import { fireOrderEmail } from './systemEmail.service.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { logger } from '../utils/logger.js';

// Skip firing order_placed for orders older than this on first discovery.
// Without this guard the very first sync after install would fire
// order_placed for every historical order — spam for the merchant and the
// customer base. 24 h covers the 30-min cron cadence with comfortable
// margin while still avoiding back-fill.
const ORDER_PLACED_FRESHNESS_MS = 24 * 60 * 60 * 1000;

// Defaults — used when a company hasn't customized settings yet, and as
// fallbacks for any missing key in a partial settings object.
export const DEFAULT_CUSTOMER_SETTINGS = {
  silverMin: 5000,
  goldMin: 20000,
  platinumMin: 50000,
  repeatMinOrders: 2,
  highCancelRate: 0.3,
  highCancelMinOrders: 3,
  atRiskDays: 90,
  atRiskMinOrders: 2,
  fiveStarMinOrders: 10,
  fiveStarMaxCancelRate: 0.1,
  fourStarMinOrders: 5,
  fourStarMaxCancelRate: 0.2,
  threeStarMinOrders: 2,
  penaltyMinOrders: 3,
  penaltyMinCancelRate: 0.5,
  customTags: [],
};

// Loads + merges company-level overrides on top of defaults.
async function loadSettings(companyId) {
  try {
    const c = await Company.findById(companyId).select('customerSettings');
    const stored = c?.customerSettings?.toObject?.() || c?.customerSettings || {};
    return { ...DEFAULT_CUSTOMER_SETTINGS, ...stored };
  } catch {
    return DEFAULT_CUSTOMER_SETTINGS;
  }
}

export async function getCustomerSettings(companyId) {
  return loadSettings(companyId);
}

// Canonical storage form is E.164 (e.g. `+8801712345678`). All comparison
// + DB writes go through normaliseE164 so two input variants like
// `01712345678`, `1712345678`, `880 1712-345-678` and `+8801712345678`
// all collide to the same customer record.
//
// Country defaults to BD because that's the dominant market for this
// app; pass billing.country at call sites where it's known.
import { normaliseE164, phoneKey } from '../utils/phone.js';

function canonicalPhone(raw, country) {
  return normaliseE164(raw, country);
}

function readMeta(order, key) {
  const matches = (order.meta_data || []).filter((m) => m.key === key);
  if (!matches.length) return '';
  return (
    matches.reduce((acc, m) => (m.id > (acc?.id || 0) ? m : acc), null)?.value ||
    ''
  );
}

const BABY_NAME_KEYS = [
  '_billing_baby_name',
  'billing_baby_name',
  'baby_name',
  'baby_full_name',
  'babys_full_name',
];
const BABY_GENDER_KEYS = [
  'billing_gender', // ← BrainyBox storefront key
  '_billing_gender',
  '_billing_baby_gender',
  'billing_baby_gender',
  'baby_gender',
  'babys_gender',
];
const BABY_DOB_KEYS = [
  'billing_birth', // ← BrainyBox storefront key
  '_billing_birth',
  '_billing_baby_dob',
  'billing_baby_dob',
  'baby_dob',
  'baby_date_of_birth',
  'babys_date_of_birth',
  'babys_dob',
  '_billing_dob',
  'billing_dob',
  'date_of_birth',
  '_dob',
  'dob',
];

// Looser pattern-based scan. Fires only when explicit lookup missed —
// covers plugin-specific keys we don't know about. We deliberately accept
// any key that contains baby/child/kid + dob/birth/birthday, plus a few
// "standalone" patterns like just `dob` which BrainyBox's checkout uses.
const BABY_DOB_REGEXES = [
  /(baby|child|kid|babys?)[_-]?(dob|birth(day|date)?|date[_-]of[_-]birth)/i,
  /^(_billing_|_)?dob$/i,
  /^(_billing_|_)?date[_-]?of[_-]?birth$/i,
];
const BABY_NAME_REGEXES = [
  /(baby|child|kid|babys?)[_-]?(full[_-]?)?name/i,
  /(baby|child|kid)[_-]?fullname/i,
];
const BABY_GENDER_REGEXES = [
  /(baby|child|kid|babys?)[_-]?(gender|sex)/i,
];

// Parse a DOB value from WC meta. WC checkouts can send YYYY-MM-DD (HTML5
// date input), or DD/MM/YYYY / MM/DD/YYYY depending on locale formatting.
// We try ISO first (most reliable), then DD-first, then MM-first.
function parseDob(raw) {
  if (raw == null || raw === '') return null;
  if (raw instanceof Date) return raw;
  const s = String(raw).trim();
  // Pure ISO date / datetime
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d;
  }
  // Slash / dot / dash separated — prefer DD/MM/YYYY since BD locale leans
  // that way. If day > 12, the day-first interpretation must be right.
  const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    // If first number > 12 it can only be the day.
    const dayFirst = a > 12 || a > 0;
    const day = dayFirst ? a : b;
    const month = dayFirst ? b : a;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month - 1, day));
    }
  }
  // Last resort — let JS try
  const fallback = new Date(s);
  return isNaN(fallback.getTime()) ? null : fallback;
}

// Capture the storefront "Your Full Name" custom field — separate from
// billing.first_name + last_name. Some WP setups present this as a single
// "full name" text input alongside the standard checkout fields.
const PARENT_NAME_KEYS = [
  '_billing_your_full_name',
  'billing_your_full_name',
  'your_full_name',
  'parent_name',
  'parent_full_name',
  'customer_full_name',
];
const PARENT_NAME_REGEXES = [
  /your[_-]?full[_-]?name/i,
  /parent[_-]?(full[_-]?)?name/i,
];
function readParentFullName(order) {
  for (const k of PARENT_NAME_KEYS) {
    const v = readMeta(order, k);
    if (v) return String(v).trim();
  }
  for (const m of order.meta_data || []) {
    const key = String(m.key || '');
    if (!key || key.startsWith('_brainybox')) continue;
    if (PARENT_NAME_REGEXES.some((re) => re.test(key))) {
      const v = m.value;
      if (v) return String(v).trim();
    }
  }
  return '';
}

// Split "First Middle Last" into { first, last }. Used to backfill name
// fields when the storefront's "Your Full Name" is the only place the
// customer's name was captured.
function splitName(full) {
  const parts = (full || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', last: '' };
  if (parts.length === 1) return { first: parts[0], last: '' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

function readBaby(order) {
  let name = '';
  let gender = '';
  let dob = '';

  // Pass 1 — explicit known keys (fast path, works for our portal-created orders)
  for (const k of BABY_NAME_KEYS) {
    if (!name) name = readMeta(order, k);
  }
  for (const k of BABY_GENDER_KEYS) {
    if (!gender) gender = readMeta(order, k);
  }
  for (const k of BABY_DOB_KEYS) {
    if (!dob) dob = readMeta(order, k);
  }

  // Pass 2 — pattern scan for any remaining missing fields (catches custom
  // plugin keys). Skips our own audit meta.
  if (!name || !gender || !dob) {
    for (const m of order.meta_data || []) {
      const key = String(m.key || '');
      if (!key || key.startsWith('_brainybox')) continue;
      const val = m.value;
      if (val == null || val === '') continue;
      if (!name && BABY_NAME_REGEXES.some((re) => re.test(key))) {
        name = val;
      } else if (!gender && BABY_GENDER_REGEXES.some((re) => re.test(key))) {
        gender = val;
      } else if (!dob && BABY_DOB_REGEXES.some((re) => re.test(key))) {
        dob = val;
      }
    }
  }

  if (!name) return null;
  const parsedDob = parseDob(dob);
  // Capitalize gender so "male"/"female" land in our enum.
  const normalisedGender =
    typeof gender === 'string'
      ? gender.charAt(0).toUpperCase() + gender.slice(1).toLowerCase()
      : '';
  return {
    name: String(name).trim(),
    gender: ['Male', 'Female', 'Other'].includes(normalisedGender)
      ? normalisedGender
      : null,
    dob: parsedDob,
    sourceOrderId: order.id,
  };
}

function computeSegment(totalSpent, settings = DEFAULT_CUSTOMER_SETTINGS) {
  if (totalSpent >= settings.platinumMin) return 'platinum';
  if (totalSpent >= settings.goldMin) return 'gold';
  if (totalSpent >= settings.silverMin) return 'silver';
  return 'bronze';
}

// 0..5 stars. Positive tiers (3 / 4 / 5) require COMPLETED orders — a
// customer hasn't earned a high rating until orders have actually been
// fulfilled. The 1-star penalty still uses cancel rate over total orders
// (a chronic-canceller signal). Spend thresholds use segment minimums.
function computeStarRating(stats, isBlocked, hasFraudTag, settings = DEFAULT_CUSTOMER_SETTINGS) {
  if (isBlocked || hasFraudTag) return 1;
  const { totalOrders, completedOrders, cancelRate, totalSpent } = stats;
  if (totalOrders === 0) return 0;
  // 1-star penalty for chronic cancellers takes precedence over positive
  // tiers — cancel rate is a behaviour signal regardless of completion.
  if (
    totalOrders >= settings.penaltyMinOrders &&
    cancelRate >= settings.penaltyMinCancelRate
  ) {
    return 1;
  }
  if (
    completedOrders >= settings.fiveStarMinOrders &&
    cancelRate < settings.fiveStarMaxCancelRate &&
    totalSpent >= settings.platinumMin
  ) {
    return 5;
  }
  if (
    completedOrders >= settings.fourStarMinOrders &&
    cancelRate < settings.fourStarMaxCancelRate &&
    totalSpent >= settings.goldMin
  ) {
    return 4;
  }
  if (completedOrders >= settings.threeStarMinOrders) return 3;
  if (completedOrders === 1) return 2;
  // Has orders but none completed yet (all pending / cancelled).
  return 1;
}

// Computes auto-tags (manual tags survive separately).
function computeAutoTags(stats, segment, isBlocked, settings = DEFAULT_CUSTOMER_SETTINGS) {
  const tags = [];
  if (isBlocked) tags.push('blocked');
  if (stats.totalOrders >= settings.repeatMinOrders) tags.push('repeat');
  if (stats.totalOrders === 1) tags.push('new');
  if (segment === 'platinum') tags.push('vip');
  if (
    stats.totalOrders >= settings.highCancelMinOrders &&
    stats.cancelRate >= settings.highCancelRate
  ) {
    tags.push('high_cancel');
  }
  if (
    stats.lastOrderAt &&
    Date.now() - new Date(stats.lastOrderAt).getTime() >
      settings.atRiskDays * 86400000 &&
    stats.totalOrders >= settings.atRiskMinOrders
  ) {
    tags.push('at_risk');
  }
  return tags;
}

// Aggregate a list of WC orders into a customer record. Existing manual
// data (children added by hand, manualTags, notes, fraud) is preserved.
function aggregateOrders(orders, existing) {
  const stats = {
    totalOrders: 0,
    totalSpent: 0,
    cancelledOrders: 0,
    completedOrders: 0,
    refundedOrders: 0,
    pendingOrders: 0,
    averageOrderValue: 0,
    firstOrderAt: null,
    lastOrderAt: null,
    cancelRate: 0,
  };
  const childByKey = new Map(); // dedupe by name+dob
  for (const c of existing?.children || []) {
    // Manual children (no sourceOrderId) always survive. WC-derived ones
    // get re-keyed in case the order is gone now.
    if (!c.sourceOrderId) {
      childByKey.set(`${(c.name || '').toLowerCase()}|${c.dob || ''}`, c);
    }
  }
  let billing = existing?.billingAddress || {};
  let shipping = existing?.shippingAddress || {};
  let firstSource = existing?.source || '';
  let parentFullName = '';

  for (const o of orders) {
    // Archived orders are excluded from per-customer lifetime stats.
    // Matches the dashboard: an order soft-deleted from the operator's
    // view doesn't contribute to that customer's totalOrders/totalSpent,
    // segment, star tier, or cancel rate.
    if (isArchivedOrder(o)) continue;
    stats.totalOrders += 1;
    const orderTotal = parseFloat(o.total) || 0;
    // Only completed orders contribute to lifetime spend. Pending /
    // processing / on-hold orders represent revenue that hasn't actually
    // materialized yet (COD orders don't collect cash until delivery),
    // and cancelled / refunded orders never will. This keeps segment +
    // star rating honest — the customer earns Gold only after Gold-tier
    // spend has actually changed hands.
    if (o.status === 'completed') {
      stats.completedOrders += 1;
      stats.totalSpent += orderTotal;
    } else if (o.status === 'cancelled' || o.status === 'failed') {
      stats.cancelledOrders += 1;
    } else if (o.status === 'refunded') {
      stats.refundedOrders += 1;
    } else if (['pending', 'processing', 'on-hold'].includes(o.status)) {
      stats.pendingOrders += 1;
    }
    const created = new Date(o.date_created);
    if (!stats.firstOrderAt || created < stats.firstOrderAt) {
      stats.firstOrderAt = created;
      // Most recent address from the *first* order is least likely to be
      // current — we overwrite on each iteration so the LAST order's
      // address wins.
    }
    if (!stats.lastOrderAt || created > stats.lastOrderAt) {
      stats.lastOrderAt = created;
    }
    if (o.billing) billing = o.billing;
    if (o.shipping?.address_1) shipping = o.shipping;
    if (!firstSource) {
      const originMeta =
        readMeta(o, '_wc_order_attribution_origin') ||
        readMeta(o, '_wc_order_attribution_source_type');
      if (originMeta) firstSource = String(originMeta);
    }

    const baby = readBaby(o);
    if (baby?.name) {
      const key = `${baby.name.toLowerCase()}|${baby.dob || ''}`;
      if (!childByKey.has(key)) childByKey.set(key, baby);
    }

    // Capture "Your Full Name" — most recent non-empty one wins.
    const parent = readParentFullName(o);
    if (parent) parentFullName = parent;
  }

  if (stats.totalOrders > 0) {
    stats.averageOrderValue = +(stats.totalSpent / stats.totalOrders).toFixed(2);
    stats.cancelRate = +(stats.cancelledOrders / stats.totalOrders).toFixed(3);
  }

  return {
    stats,
    children: Array.from(childByKey.values()),
    billingAddress: billing,
    shippingAddress: shipping,
    source: firstSource,
    parentFullName,
  };
}

// Recomputes derived fields on a Customer doc. Mutates in place; does NOT
// save. Caller saves. `settings` falls back to defaults so callers without
// per-company overrides still work.
export function applyDerived(customer, settings = DEFAULT_CUSTOMER_SETTINGS) {
  const segment = computeSegment(customer.stats?.totalSpent || 0, settings);
  const manualTags = customer.manualTags || [];
  const hasFraudTag = manualTags.includes('fraud');
  const starRating = computeStarRating(
    customer.stats || {},
    customer.isBlocked,
    hasFraudTag,
    settings,
  );
  const autoTags = computeAutoTags(
    customer.stats || {},
    segment,
    customer.isBlocked,
    settings,
  );
  // Merge while de-duping. Manual tags come first so they show prominently.
  const tags = Array.from(new Set([...manualTags, ...autoTags]));
  customer.segment = segment;
  customer.starRating = starRating;
  customer.tags = tags;
  return customer;
}

// Builds (or updates) customer records by walking every WC order in the
// company. Idempotent. Returns { synced, created, updated }.
export async function syncCustomersFromOrders(companyId, { fromDate } = {}) {
  const orders = await fetchAllOrders(
    fromDate ? { startDate: fromDate } : {},
  );
  // Group orders by phoneKey (last 10 digits). Country-agnostic so a
  // typo'd / missing billing.country on an inbound order can't split
  // one customer into two records. Orders with no usable phone are
  // skipped — there's no stable key to attach them to.
  const groups = new Map();
  for (const o of orders) {
    const key = phoneKey(o.billing?.phone);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { phone: canonicalPhone(o.billing?.phone), orders: [] });
    groups.get(key).orders.push(o);
  }

  const settings = await loadSettings(companyId);
  let created = 0;
  let updated = 0;
  let skippedDeleted = 0;
  for (const [key, group] of groups) {
    const { phone, orders: ordersForPhone } = group;
    // Look up by phoneKey first (matches across format variants), then
    // legacy `phone` as a fallback for un-backfilled rows.
    const existing = await Customer.findOne({
      companyId,
      $or: [{ phoneKey: key }, { phone }],
    });
    // Soft-deleted customers stay gone — they shouldn't re-appear after
    // the operator explicitly removed them. To restore, flip isDeleted.
    if (existing?.isDeleted) {
      skippedDeleted += 1;
      continue;
    }
    const sample = ordersForPhone[0];
    const billing = sample.billing || {};
    const agg = aggregateOrders(ordersForPhone, existing);
    const parentSplit = splitName(agg.parentFullName);
    // Highest order id seen for this phone so far — used as the new
    // watermark after we fire order_placed for anything past the old one.
    let maxOrderId = 0;
    for (const o of ordersForPhone) {
      if (typeof o.id === 'number' && o.id > maxOrderId) maxOrderId = o.id;
    }

    let savedCustomer;
    if (existing) {
      const before = snapshotCustomerState(existing);
      const previousWatermark = existing.lastTriggeredOrderId || 0;
      Object.assign(existing, {
        email: existing.email || (billing.email || '').toLowerCase(),
        firstName:
          existing.firstName || billing.first_name || parentSplit.first || '',
        lastName:
          existing.lastName || billing.last_name || parentSplit.last || '',
        billingAddress: agg.billingAddress,
        shippingAddress: agg.shippingAddress,
        children: agg.children,
        stats: agg.stats,
        source: existing.source || agg.source,
        lastSyncedAt: new Date(),
        lastTriggeredOrderId: Math.max(previousWatermark, maxOrderId),
      });
      applyDerived(existing, settings);
      await existing.save();
      await fireCustomerStateChange(existing, before);
      savedCustomer = existing;
      // Fire order_placed for any order strictly newer than the previous
      // watermark AND placed within the freshness window. The watermark
      // has already been advanced in the save above, so this loop
      // dedupes on its own AND idempotency on AutomationLog catches any
      // edge case.
      const freshCutoff = Date.now() - ORDER_PLACED_FRESHNESS_MS;
      const newOrders = ordersForPhone
        .filter((o) => (o.id || 0) > previousWatermark)
        .filter((o) => {
          const t = new Date(o.date_created || 0).getTime();
          return t >= freshCutoff;
        });
      for (const order of newOrders) {
        // Run sequentially to keep WC/SMTP load gentle. setImmediate keeps
        // the cron tick's parent loop responsive between fires.
        await new Promise((resolve) => setImmediate(resolve));
        try {
          await triggerAutomations('order_placed', {
            companyId,
            customer: savedCustomer,
            order,
            triggeredBy: 'order_placed',
            idempotencyKey: `order_placed:${order.id}`,
          });
        } catch (err) {
          logger.warn(
            `[customers] order_placed automation fire failed for #${order.id}: ${err.message}`,
          );
        }
        try {
          await fireOrderEmail({
            companyId,
            kind: 'order_placed',
            order,
          });
        } catch (err) {
          logger.warn(
            `[customers] order_placed system-email fire failed for #${order.id}: ${err.message}`,
          );
        }
      }
      updated += 1;
    } else {
      // First time we've ever seen this phone. DON'T fire order_placed
      // for any of their historical orders — that would spam on initial
      // install. Just stamp the watermark so future orders trigger.
      const fresh = new Customer({
        companyId,
        phone,
        email: (billing.email || '').toLowerCase(),
        firstName: billing.first_name || parentSplit.first || '',
        lastName: billing.last_name || parentSplit.last || '',
        billingAddress: agg.billingAddress,
        shippingAddress: agg.shippingAddress,
        children: agg.children,
        stats: agg.stats,
        source: agg.source,
        lastSyncedAt: new Date(),
        lastTriggeredOrderId: maxOrderId,
      });
      applyDerived(fresh, settings);
      await fresh.save();
      created += 1;
    }
  }
  logger.info(
    `[customers] synced ${groups.size} phone groups · ${created} created · ${updated} updated · ${skippedDeleted} skipped (deleted)`,
  );
  return {
    synced: groups.size,
    created,
    updated,
    skippedDeleted,
  };
}

// Quick lookup for the Orders page chip — given a phone, return the
// customer's segment / star / tags so the UI can show a chip without
// re-aggregating. Country is BD by default since this app is BD-centric.
//
// Looks up by `phoneKey` (last 10 digits) so format variants
// (`+8801712345678`, `01712345678`, `1712345678`) all resolve to the
// same record even if the stored `phone` is in a different shape.
export async function findCustomerByPhone(companyId, phone, country = 'BD') {
  const key = phoneKey(phone);
  if (!key) return null;
  const byKey = await Customer.findOne({ companyId, phoneKey: key });
  if (byKey) return byKey;
  // Legacy fallback for rows that haven't been backfilled with phoneKey
  // yet (pre-migration). Once the migration runs this branch is dead.
  const canon = canonicalPhone(phone, country);
  return Customer.findOne({ companyId, phone: canon });
}

// Targeted re-aggregate for a single customer (by phone). Used when ONE
// order changes — pull all of the company's orders, filter to this phone,
// recompute stats. Fast for typical BrainyBox volumes (a few hundred orders
// in a month) because fetchAllOrders is cached.
export async function syncCustomerByPhone(companyId, rawPhone, country = 'BD') {
  const phone = canonicalPhone(rawPhone, country);
  if (!phone) return null;

  let allOrders = [];
  try {
    allOrders = await fetchAllOrders({});
  } catch (err) {
    logger.warn(`[customers] WC fetch failed for ${phone}: ${err.message}`);
    return null;
  }
  // Match on the last-10-digit dedup key so any format variant of the
  // same physical number resolves to the same customer. This is the
  // actual fix for the "01... vs +880..." duplicate-creation bug —
  // comparing the canonical (E.164) forms only worked when BOTH sides
  // had been normalised identically. The last-10 key is country-agnostic
  // so it groups correctly across orders that have mismatched (or
  // missing) billing.country values.
  const targetKey = phoneKey(rawPhone);
  const customerOrders = allOrders.filter(
    (o) => phoneKey(o.billing?.phone) === targetKey,
  );
  if (customerOrders.length === 0) return null;

  // Look up the existing record by phoneKey too — guarantees we find
  // legacy rows whose `phone` is still in the old `01...` shape AND
  // new rows in E.164 with the same dedup key.
  const existing = await Customer.findOne({
    companyId,
    $or: [{ phoneKey: targetKey }, { phone }],
  });
  if (existing?.isDeleted) return null; // operator deleted them — stay gone
  const settings = await loadSettings(companyId);
  const sample = customerOrders[customerOrders.length - 1]; // most recent
  const billing = sample.billing || {};
  const agg = aggregateOrders(customerOrders, existing);
  const parentSplit = splitName(agg.parentFullName);

  if (existing) {
    const before = snapshotCustomerState(existing);
    Object.assign(existing, {
      email: existing.email || (billing.email || '').toLowerCase(),
      firstName:
        existing.firstName || billing.first_name || parentSplit.first || '',
      lastName:
        existing.lastName || billing.last_name || parentSplit.last || '',
      billingAddress: agg.billingAddress,
      shippingAddress: agg.shippingAddress,
      children: agg.children,
      stats: agg.stats,
      source: existing.source || agg.source,
      lastSyncedAt: new Date(),
    });
    applyDerived(existing, settings);
    await existing.save();
    await fireCustomerStateChange(existing, before);
    return existing;
  }
  const fresh = new Customer({
    companyId,
    phone,
    email: (billing.email || '').toLowerCase(),
    firstName: billing.first_name || parentSplit.first || '',
    lastName: billing.last_name || parentSplit.last || '',
    billingAddress: agg.billingAddress,
    shippingAddress: agg.shippingAddress,
    children: agg.children,
    stats: agg.stats,
    source: agg.source,
    lastSyncedAt: new Date(),
  });
  applyDerived(fresh, settings);
  await fresh.save();
  return fresh;
}

// Find-or-create for a shopper identified via the lead-capture popup (see
// leadCapture.controller.js) — NOT order-history-driven like
// syncCustomerByPhone above. Additive-only: never overwrites an existing
// non-blank field, so a stranger typing a real customer's phone number
// into the popup can't clobber their actual saved name/email. No stats/
// segment computation here — this shopper may have zero orders yet;
// syncCustomerByPhone remains the source of truth for those once a real
// order happens.
export async function upsertLeadCustomer(
  companyId,
  { phone, email, fullName, source = 'popup_lead_capture' } = {},
) {
  const canon = canonicalPhone(phone);
  if (!canon) return null;
  const key = phoneKey(phone);

  const existing = await Customer.findOne({
    companyId,
    isDeleted: { $ne: true },
    $or: [{ phoneKey: key }, { phone: canon }],
  });

  const { first, last } = splitName(fullName);

  if (existing) {
    existing.email = existing.email || (email || '').toLowerCase();
    existing.firstName = existing.firstName || first;
    existing.lastName = existing.lastName || last;
    existing.source = existing.source || source;
    await existing.save();
    return existing;
  }

  return Customer.create({
    companyId,
    phone: canon,
    email: (email || '').toLowerCase(),
    firstName: first,
    lastName: last,
    source,
  });
}

// Lightweight auto-create for the Orders list page — for any phone in the
// passed-in batch that doesn't yet have a Customer record, do a targeted
// sync that creates the missing customers. Existing customers are skipped
// (their stats may be slightly stale until the operator hits "Sync from
// orders" or edits one of their orders).
export async function ensureCustomersExist(companyId, orders) {
  // Build a {phoneKey → canonicalPhone} map. phoneKey is the dedup
  // signal — it catches existing customers regardless of which format
  // (`01...` vs `+880...`) their stored phone happens to be in.
  const keyToPhone = new Map();
  for (const o of orders || []) {
    const key = phoneKey(o.billing?.phone);
    if (!key) continue;
    if (!keyToPhone.has(key)) {
      keyToPhone.set(key, canonicalPhone(o.billing?.phone));
    }
  }
  if (keyToPhone.size === 0) return { created: 0 };

  const allKeys = Array.from(keyToPhone.keys());
  const allCanonPhones = Array.from(keyToPhone.values());
  // Find existing rows by EITHER phoneKey (post-migration) or canonical
  // phone (legacy un-backfilled rows).
  const existing = await Customer.find({
    companyId,
    $or: [
      { phoneKey: { $in: allKeys } },
      { phone: { $in: allCanonPhones } },
    ],
  }).select('phone phoneKey');
  const haveKeys = new Set(
    existing.map((c) => c.phoneKey || phoneKey(c.phone)),
  );
  const missing = allKeys
    .filter((k) => !haveKeys.has(k))
    .map((k) => keyToPhone.get(k));
  let created = 0;
  // Sequential to keep load gentle; volumes are small.
  for (const phone of missing) {
    try {
      const c = await syncCustomerByPhone(companyId, phone);
      if (c) created += 1;
    } catch (err) {
      logger.warn(`[customers] auto-create failed for ${phone}: ${err.message}`);
    }
  }
  if (created > 0) {
    logger.info(`[customers] auto-created ${created} new customer(s)`);
  }
  return { created };
}

export { canonicalPhone, computeSegment, computeStarRating };
