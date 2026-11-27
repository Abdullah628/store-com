import { Customer } from '../models/customer.model.js';
import { fetchAllOrders } from './woo.service.js';
import { phoneKey } from '../utils/phone.js';

/**
 * Customer export dataset builder.
 *
 * Shape of the workbook (see buildExportData below):
 *
 *   · **Customers** — one row per customer. Every column here is
 *     toggleable and re-orderable from the portal dialog, so the field
 *     registry below is the single source of truth for what the UI can
 *     offer. Nested data (children, orders) is FLATTENED into summary
 *     columns so a customer stays one row.
 *
 *   · **Children** / **Orders** — optional detail sheets, one row per
 *     child / per order, keyed back to the customer by phone. This is
 *     how "export everything" survives contact with a spreadsheet:
 *     a customer with 9 orders can't be one row without losing detail.
 *
 * Orders are pulled ONCE for the whole company and bucketed by
 * `phoneKey`, never per-customer. getCustomer() in the controller calls
 * fetchAllOrders() for a single record, which is fine for a drawer but
 * would be O(customers) full catalogue fetches in a bulk export.
 */

// Hard ceiling, mirroring activityLog's export cap. Protects the box from
// an accidental "export everything" on a company with a huge customer base.
export const EXPORT_HARD_CAP = 50_000;

const str = (v) => (v == null ? '' : String(v));
const num = (v) => (v == null || v === '' ? null : Number(v));
const date = (v) => (v ? new Date(v) : null);

/** Format a child as "Name (Gender, YYYY-MM-DD)" for the summary column. */
function describeChild(c) {
  const bits = [];
  if (c.gender) bits.push(c.gender);
  if (c.dob) bits.push(new Date(c.dob).toISOString().slice(0, 10));
  return bits.length ? `${c.name} (${bits.join(', ')})` : str(c.name);
}

/**
 * Every exportable column on the Customers sheet.
 *
 * `group` drives the section headings in the portal dialog. `get(ctx)`
 * receives `{ customer, orders }` — orders being only this customer's
 * orders, already bucketed by the caller.
 *
 * Order here is the DEFAULT column order; the client sends its own
 * ordering back and we honour it verbatim.
 */
export const EXPORT_FIELDS = [
  // ── Identity ──────────────────────────────────────────────────
  { key: 'firstName', label: 'First name', group: 'Identity', get: (c) => str(c.customer.firstName) },
  { key: 'lastName', label: 'Last name', group: 'Identity', get: (c) => str(c.customer.lastName) },
  { key: 'fullName', label: 'Full name', group: 'Identity', get: (c) => `${str(c.customer.firstName)} ${str(c.customer.lastName)}`.trim() },
  { key: 'phone', label: 'Phone', group: 'Identity', get: (c) => str(c.customer.phone) },
  { key: 'phoneKey', label: 'Phone key (dedup)', group: 'Identity', get: (c) => str(c.customer.phoneKey) },
  { key: 'email', label: 'Email', group: 'Identity', get: (c) => str(c.customer.email) },
  { key: 'customerId', label: 'Customer ID', group: 'Identity', get: (c) => str(c.customer._id) },

  // ── Billing address ───────────────────────────────────────────
  { key: 'billing_address_1', label: 'Billing address 1', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.address_1) },
  { key: 'billing_address_2', label: 'Billing address 2', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.address_2) },
  { key: 'billing_city', label: 'Billing city', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.city) },
  { key: 'billing_state', label: 'Billing district', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.state) },
  { key: 'billing_postcode', label: 'Billing postcode', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.postcode) },
  { key: 'billing_country', label: 'Billing country', group: 'Billing address', get: (c) => str(c.customer.billingAddress?.country) },

  // ── Shipping address ──────────────────────────────────────────
  { key: 'shipping_address_1', label: 'Shipping address 1', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.address_1) },
  { key: 'shipping_address_2', label: 'Shipping address 2', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.address_2) },
  { key: 'shipping_city', label: 'Shipping city', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.city) },
  { key: 'shipping_state', label: 'Shipping district', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.state) },
  { key: 'shipping_postcode', label: 'Shipping postcode', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.postcode) },
  { key: 'shipping_country', label: 'Shipping country', group: 'Shipping address', get: (c) => str(c.customer.shippingAddress?.country) },

  // ── Children ──────────────────────────────────────────────────
  { key: 'childCount', label: 'Children (count)', group: 'Children', get: (c) => (c.customer.children || []).length },
  { key: 'childNames', label: 'Children (names)', group: 'Children', get: (c) => (c.customer.children || []).map((k) => str(k.name)).join(', ') },
  { key: 'childDetails', label: 'Children (detail)', group: 'Children', get: (c) => (c.customer.children || []).map(describeChild).join(' | ') },
  { key: 'childDobs', label: 'Children (birthdays)', group: 'Children', get: (c) => (c.customer.children || []).filter((k) => k.dob).map((k) => new Date(k.dob).toISOString().slice(0, 10)).join(', ') },
  { key: 'childNotes', label: 'Children (notes)', group: 'Children', get: (c) => (c.customer.children || []).map((k) => str(k.notes)).filter(Boolean).join(' | ') },

  // ── Tags & segment ────────────────────────────────────────────
  { key: 'tags', label: 'Tags (all)', group: 'Tags & segment', get: (c) => (c.customer.tags || []).join(', ') },
  { key: 'manualTags', label: 'Tags (manual only)', group: 'Tags & segment', get: (c) => (c.customer.manualTags || []).join(', ') },
  { key: 'segment', label: 'Segment', group: 'Tags & segment', get: (c) => str(c.customer.segment) },
  { key: 'starRating', label: 'Star rating', group: 'Tags & segment', get: (c) => num(c.customer.starRating) },

  // ── Order stats ───────────────────────────────────────────────
  { key: 'totalOrders', label: 'Total orders', group: 'Order stats', get: (c) => num(c.customer.stats?.totalOrders) ?? 0 },
  { key: 'totalSpent', label: 'Total spent', group: 'Order stats', get: (c) => num(c.customer.stats?.totalSpent) ?? 0 },
  { key: 'averageOrderValue', label: 'Average order value', group: 'Order stats', get: (c) => num(c.customer.stats?.averageOrderValue) ?? 0 },
  { key: 'completedOrders', label: 'Completed orders', group: 'Order stats', get: (c) => num(c.customer.stats?.completedOrders) ?? 0 },
  { key: 'pendingOrders', label: 'Pending orders', group: 'Order stats', get: (c) => num(c.customer.stats?.pendingOrders) ?? 0 },
  { key: 'cancelledOrders', label: 'Cancelled orders', group: 'Order stats', get: (c) => num(c.customer.stats?.cancelledOrders) ?? 0 },
  { key: 'refundedOrders', label: 'Refunded orders', group: 'Order stats', get: (c) => num(c.customer.stats?.refundedOrders) ?? 0 },
  // Stored 0..1; a percentage is what an operator actually reads.
  { key: 'cancelRate', label: 'Cancel rate (%)', group: 'Order stats', get: (c) => Math.round((num(c.customer.stats?.cancelRate) ?? 0) * 1000) / 10 },
  { key: 'firstOrderAt', label: 'First order', group: 'Order stats', get: (c) => date(c.customer.stats?.firstOrderAt) },
  { key: 'lastOrderAt', label: 'Last order', group: 'Order stats', get: (c) => date(c.customer.stats?.lastOrderAt) },
  { key: 'orderNumbers', label: 'Order numbers', group: 'Order stats', get: (c) => c.orders.map((o) => str(o.number || o.id)).join(', ') },

  // ── Status & notes ────────────────────────────────────────────
  { key: 'isBlocked', label: 'Blocked', group: 'Status & notes', get: (c) => (c.customer.isBlocked ? 'Yes' : 'No') },
  { key: 'isDeleted', label: 'Archived', group: 'Status & notes', get: (c) => (c.customer.isDeleted ? 'Yes' : 'No') },
  { key: 'source', label: 'Source', group: 'Status & notes', get: (c) => str(c.customer.source) },
  { key: 'notes', label: 'Notes', group: 'Status & notes', get: (c) => str(c.customer.notes) },

  // ── Dates ─────────────────────────────────────────────────────
  { key: 'createdAt', label: 'Joined (created)', group: 'Dates', get: (c) => date(c.customer.createdAt) },
  { key: 'updatedAt', label: 'Last updated', group: 'Dates', get: (c) => date(c.customer.updatedAt) },
  { key: 'lastSyncedAt', label: 'Last synced', group: 'Dates', get: (c) => date(c.customer.lastSyncedAt) },
];

const FIELD_BY_KEY = new Map(EXPORT_FIELDS.map((f) => [f.key, f]));

/** Field keys selected when the dialog first opens — everything. */
export const DEFAULT_FIELD_KEYS = EXPORT_FIELDS.map((f) => f.key);

/** Columns on the optional Children detail sheet. */
export const CHILD_COLUMNS = [
  { key: 'customerName', label: 'Customer' },
  { key: 'customerPhone', label: 'Customer phone' },
  { key: 'name', label: 'Child name' },
  { key: 'gender', label: 'Gender' },
  { key: 'dob', label: 'Date of birth' },
  { key: 'notes', label: 'Notes' },
  { key: 'addedAt', label: 'Added' },
];

/** Columns on the optional Orders detail sheet. */
export const ORDER_COLUMNS = [
  { key: 'customerName', label: 'Customer' },
  { key: 'customerPhone', label: 'Customer phone' },
  { key: 'orderNumber', label: 'Order' },
  { key: 'status', label: 'Status' },
  { key: 'total', label: 'Total' },
  { key: 'placedAt', label: 'Placed' },
  { key: 'items', label: 'Items' },
  { key: 'paymentMethod', label: 'Payment' },
  { key: 'shippingCity', label: 'Ship to city' },
];

/**
 * Build the Mongo query for the customer list.
 *
 * `joinedFrom` / `joinedTo` filter on `createdAt` — the date the customer
 * record was first created, which is what the portal calls the join date.
 * `joinedTo` is widened to end-of-day so picking today includes today.
 */
export function buildCustomerQuery(companyId, filters = {}) {
  const q = { companyId };

  if (filters.includeArchived === true) {
    // no isDeleted filter — archived rows included
  } else if (filters.onlyArchived === true) {
    q.isDeleted = true;
  } else {
    q.isDeleted = { $ne: true };
  }

  if (filters.segment && filters.segment !== 'all') q.segment = filters.segment;
  if (filters.tag) q.tags = filters.tag;
  if (filters.ordered === 'yes') q['stats.totalOrders'] = { $gt: 0 };
  else if (filters.ordered === 'no') q['stats.totalOrders'] = { $lte: 0 };

  const created = {};
  if (filters.joinedFrom) created.$gte = new Date(filters.joinedFrom);
  if (filters.joinedTo) {
    const end = new Date(filters.joinedTo);
    // A bare YYYY-MM-DD parses to midnight; without this, "to = today"
    // would exclude everyone who joined today.
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(filters.joinedTo))) {
      end.setUTCHours(23, 59, 59, 999);
    }
    created.$lte = end;
  }
  if (Object.keys(created).length) q.createdAt = created;

  if (filters.q) {
    const re = new RegExp(String(filters.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    q.$or = [{ firstName: re }, { lastName: re }, { email: re }, { phone: re }];
  }

  return q;
}

/** Count matching customers without building anything — powers the dialog's live estimate. */
export async function countExportRows(companyId, filters) {
  return Customer.countDocuments(buildCustomerQuery(companyId, filters));
}

/**
 * Assemble every sheet for the export.
 *
 * `onProgress({ stage, processed, total })` is called as work advances so
 * the caller can drive a real progress bar — no synthetic animation. The
 * awaits inside the row loop also yield the event loop periodically, which
 * keeps the API responsive while a large export builds.
 */
export async function buildExportData({
  companyId,
  filters = {},
  fieldKeys = DEFAULT_FIELD_KEYS,
  includeChildrenSheet = true,
  includeOrdersSheet = true,
  onProgress = () => {},
}) {
  // Honour the client's ordering, drop anything unrecognised.
  const fields = fieldKeys.map((k) => FIELD_BY_KEY.get(k)).filter(Boolean);

  onProgress({ stage: 'customers', processed: 0, total: 0 });
  const customers = await Customer.find(buildCustomerQuery(companyId, filters))
    .sort({ createdAt: -1 })
    .limit(EXPORT_HARD_CAP)
    .lean();

  const total = customers.length;
  onProgress({ stage: 'orders', processed: 0, total });

  // One catalogue fetch for the whole company, bucketed by phone key.
  // Failure here is non-fatal: order columns come out empty rather than
  // the whole export dying because WooCommerce blipped.
  const ordersByPhone = new Map();
  let ordersAvailable = true;
  try {
    const all = await fetchAllOrders({});
    for (const o of all) {
      const key = phoneKey(o.billing?.phone);
      if (!key) continue;
      const bucket = ordersByPhone.get(key);
      if (bucket) bucket.push(o);
      else ordersByPhone.set(key, [o]);
    }
  } catch {
    ordersAvailable = false;
  }

  const customerRows = [];
  const childRows = [];
  const orderRows = [];

  for (let i = 0; i < customers.length; i += 1) {
    const customer = customers[i];
    const key = customer.phoneKey || phoneKey(customer.phone);
    const orders = (ordersByPhone.get(key) || []).slice().sort(
      (a, b) => new Date(b.date_created).getTime() - new Date(a.date_created).getTime(),
    );
    const ctx = { customer, orders };
    const displayName =
      `${str(customer.firstName)} ${str(customer.lastName)}`.trim() || str(customer.phone);

    customerRows.push(fields.map((f) => {
      try {
        return f.get(ctx);
      } catch {
        // One bad field must not sink the whole export.
        return '';
      }
    }));

    if (includeChildrenSheet) {
      for (const child of customer.children || []) {
        childRows.push([
          displayName,
          str(customer.phone),
          str(child.name),
          str(child.gender),
          date(child.dob),
          str(child.notes),
          date(child.createdAt),
        ]);
      }
    }

    if (includeOrdersSheet) {
      for (const o of orders) {
        orderRows.push([
          displayName,
          str(customer.phone),
          str(o.number || o.id),
          str(o.status),
          num(o.total),
          date(o.date_created),
          (o.line_items || []).map((li) => `${li.quantity}x ${li.name}`).join(', '),
          str(o.payment_method_title || o.payment_method),
          str(o.shipping?.city || o.billing?.city),
        ]);
      }
    }

    // Report every row, but yield to the event loop only occasionally —
    // awaiting on each of 20k customers would dominate the runtime.
    if (i % 25 === 0 || i === customers.length - 1) {
      onProgress({ stage: 'building', processed: i + 1, total });
      await new Promise((r) => setImmediate(r));
    }
  }

  return {
    fields,
    customerRows,
    childRows,
    orderRows,
    ordersAvailable,
    counts: {
      customers: customerRows.length,
      children: childRows.length,
      orders: orderRows.length,
    },
  };
}
