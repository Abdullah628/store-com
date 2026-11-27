import { Customer } from '../models/customer.model.js';
import { phoneKey } from '../utils/phone.js';

// Matching a cart's identity snapshot back to a real Customer row.
//
// Most carts start anonymous and only ever carry `identity` (name / email
// / phone) — the storefront's /cart/sync has no customer to send. The
// lead-capture popup links the cart when a cart row already exists for
// that session, but when the popup fires first (or the shopper typed
// their details at checkout instead), `customerId` stays null even though
// a Customer for that phone/email exists.
//
// Anything keyed off `cart.customerId` then reads as "anonymous" — which
// is how the Carts list's Recovery column ended up showing "—" for
// shoppers the cart_abandoned automation had already emailed: the
// automation resolves its customer by PHONE, the column looked only at
// the link. Both now go through the helpers here so they agree.

/** Phone first (the field customers are deduped on), then email. */
function identityQuery(companyId, identity) {
  const key = phoneKey(identity?.phone);
  const email = String(identity?.email || '').trim().toLowerCase();
  if (!key && !email) return null;
  return {
    companyId,
    isDeleted: { $ne: true },
    $or: [
      ...(key ? [{ phoneKey: key }, { phone: identity.phone }] : []),
      ...(email ? [{ email }] : []),
    ],
  };
}

/** The Customer id behind a cart's identity snapshot, or null. */
export async function findCustomerIdByIdentity(companyId, identity) {
  const q = identityQuery(companyId, identity);
  if (!q) return null;
  const customer = await Customer.findOne(q).select('_id').lean();
  return customer?._id || null;
}

/**
 * Resolve a whole page of carts at once: `Map<cartId, customerId>` for the
 * carts that aren't linked but whose identity matches a Customer. One
 * query for the page — the Carts list renders 500 rows.
 */
export async function resolveCustomersForCarts(companyId, carts) {
  const out = new Map();
  const pending = (carts || []).filter(
    (c) => !c.customerId && (c.identity?.phone || c.identity?.email),
  );
  if (pending.length === 0) return out;

  const keys = new Set();
  const phones = new Set();
  const emails = new Set();
  for (const c of pending) {
    const key = phoneKey(c.identity?.phone);
    if (key) {
      keys.add(key);
      phones.add(c.identity.phone);
    }
    const email = String(c.identity?.email || '').trim().toLowerCase();
    if (email) emails.add(email);
  }

  const customers = await Customer.find({
    companyId,
    isDeleted: { $ne: true },
    $or: [
      ...(keys.size ? [{ phoneKey: { $in: [...keys] } }] : []),
      ...(phones.size ? [{ phone: { $in: [...phones] } }] : []),
      ...(emails.size ? [{ email: { $in: [...emails] } }] : []),
    ],
  })
    .select('_id phone phoneKey email')
    .lean();

  const byKey = new Map();
  const byEmail = new Map();
  for (const cust of customers) {
    const key = cust.phoneKey || phoneKey(cust.phone);
    if (key && !byKey.has(key)) byKey.set(key, cust._id);
    if (cust.email && !byEmail.has(cust.email)) byEmail.set(cust.email, cust._id);
  }

  for (const c of pending) {
    const id =
      byKey.get(phoneKey(c.identity?.phone)) ||
      byEmail.get(String(c.identity?.email || '').trim().toLowerCase()) ||
      null;
    if (id) out.set(String(c._id), id);
  }
  return out;
}
