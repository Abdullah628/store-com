import axios from 'axios';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import { fetchAllOrders } from '../../services/woo.service.js';
import {
  createOrderDbFirst,
  updateOrderDbFirst,
} from '../../services/writeback/orderWrite.service.js';
import { getAgentOrderById } from '../../services/agentOrderLookup.service.js';
import { syncCustomerByPhone } from '../../services/customer.service.js';
import { invalidate } from '../../utils/cache.js';
import { isArchivedOrder, ARCHIVE_META_KEY } from '../../utils/orderArchive.js';
import { phoneKey } from '../../utils/phone.js';
import { requireActiveCompany, wooDisconnected } from '../../utils/tenantContext.js';
import { escapeRegex, paginate } from '../../utils/agentHelpers.js';

const invalidateOrders = () =>
  Promise.all([invalidate('orders:'), invalidate('dashboard:')]);

// Same fields the portal's own Orders page searches client-side (there's
// no server-side order search anywhere else in the app to mirror instead —
// see orders.controller.js's listOrders, which has no `q` param at all).
function matchesSearch(o, re) {
  return (
    re.test(String(o.number || o.id)) ||
    re.test(`${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`) ||
    re.test(o.billing?.phone || '') ||
    re.test(o.billing?.email || '')
  );
}

function shapeOrderSummary(o) {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    total: o.total,
    currency: o.currency,
    date_created: o.date_created,
    customerName: `${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`.trim(),
    customerPhone: o.billing?.phone || '',
    itemCount: (o.line_items || []).reduce((n, li) => n + (li.quantity || 0), 0),
    archived: isArchivedOrder(o),
  };
}

// GET /agent/orders — admin scope sees the whole company (same
// startDate/endDate/status/archive filters listOrders in the portal
// accepts, plus a `q` search replicating the portal's client-side one
// server-side). Customer scope is HARD-filtered to the caller's own phone
// regardless of any query param — never trust a client-supplied filter to
// scope a customer-mode caller.
export const listAgentOrders = asyncHandler(async (req, res) => {
  const { startDate, endDate, status, archive = 'active', q, page = '1', perPage = '20' } = req.query;
  let items = await fetchAllOrders({ startDate, endDate, status });

  if (archive === 'active') items = items.filter((o) => !isArchivedOrder(o));
  else if (archive === 'archived') items = items.filter((o) => isArchivedOrder(o));

  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    items = items.filter((o) => matchesSearch(o, re));
  }

  if (req.agentScope === 'customer') {
    const myKey = req.agentCustomer.phoneKey;
    items = items.filter((o) => phoneKey(o.billing?.phone) === myKey);
  }

  const result = paginate(items, page, perPage);
  res.json({
    count: result.total,
    page: result.page,
    perPage: result.perPage,
    totalPages: result.totalPages,
    items: result.items.map(shapeOrderSummary),
  });
});

// GET /agent/orders/:id — id can be the Woo id, the local L-xxxx id, or the
// order number. Customer scope must own the order or gets a 404 (not a
// 403 — doesn't confirm/deny whether the order id exists at all).
export const getAgentOrder = asyncHandler(async (req, res) => {
  const order = await getAgentOrderById(req.company._id, req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (req.agentScope === 'customer') {
    if (phoneKey(order.customerPhone) !== req.agentCustomer.phoneKey) {
      return res.status(404).json({ error: 'Order not found' });
    }
  }
  res.json(order);
});

export const createAgentOrder = asyncHandler(async (req, res) => {
  const data = await createOrderDbFirst(req.body || {}, { source: 'agent-order-create' });
  await invalidateOrders();
  const phone = data.billing?.phone;
  if (phone) syncCustomerByPhone(req.company._id, phone).catch(() => {});
  res.status(201).json(data);
});

export const updateAgentOrder = asyncHandler(async (req, res) => {
  const oldOrder = await getAgentOrderById(req.company._id, req.params.id).catch(() => null);
  const data = await updateOrderDbFirst(Number(req.params.id), req.body || {}, {
    source: 'agent-order-update',
  });
  await invalidateOrders();
  const phones = new Set([data.billing?.phone, oldOrder?.customerPhone].filter(Boolean));
  for (const phone of phones) {
    syncCustomerByPhone(req.company._id, phone).catch(() => {});
  }
  res.json(data);
});

async function setArchived(orderId, archived) {
  return updateOrderDbFirst(
    Number(orderId),
    {
      meta_data: [{ key: ARCHIVE_META_KEY, value: archived ? '1' : '' }],
    },
    { source: archived ? 'agent-order-archive' : 'agent-order-unarchive' },
  );
}

export const archiveAgentOrder = asyncHandler(async (req, res) => {
  const updated = await setArchived(req.params.id, true);
  await invalidate('orders:');
  res.json({ ok: true, id: updated.id, archived: true });
});

export const unarchiveAgentOrder = asyncHandler(async (req, res) => {
  const updated = await setArchived(req.params.id, false);
  await invalidate('orders:');
  res.json({ ok: true, id: updated.id, archived: false });
});

// POST /agent/orders/:id/notes — raw Woo call, same as the portal's
// addOrderNote (orders.controller.js). Duplicated here rather than
// imported since wcAuth/wcUrl there are module-private 4-liners.
export const addAgentOrderNote = asyncHandler(async (req, res) => {
  if (wooDisconnected()) {
    return res.status(400).json({
      error: 'Order notes are not available while WooCommerce is disconnected.',
    });
  }
  const c = requireActiveCompany().decryptCreds();
  const auth = { username: c.wooConsumerKey, password: c.wooConsumerSecret };
  const url = `${c.wooUrl.replace(/\/$/, '')}/wp-json/${c.wooVersion || 'wc/v3'}/orders/${req.params.id}/notes`;
  const { data } = await axios.post(
    url,
    { note: req.body?.note, customer_note: !!req.body?.customer_note },
    { auth, timeout: 30000 },
  );
  res.json(data);
});
