import { asyncHandler } from '../../middleware/asyncHandler.js';
import { fetchAllProducts, fetchAllOrders } from '../../services/woo.service.js';
import { Customer } from '../../models/customer.model.js';
import { Coupon } from '../../models/coupon.model.js';
import { isArchivedOrder } from '../../utils/orderArchive.js';
import { phoneKey } from '../../utils/phone.js';
import { escapeRegex } from '../../utils/agentHelpers.js';

const CAP = 5;

// GET /agent/search?q=&types=products,orders,customers,coupons — a single,
// token-efficient lookup across every resource type, capped per type,
// returning only the fields needed to identify a result (not full
// records). The portal has no equivalent server-side endpoint — its
// "quick search" (useCommandPalette.jsx) fires ~12 parallel list calls and
// filters client-side, which would be far too expensive for a voice
// agent to replicate turn-by-turn. This does the same kind of
// substring matching, server-side, in one round trip.
//
// Customer scope never sees other shoppers or company-wide coupons — it's
// restricted to the product catalog and the caller's OWN orders.
export const agentSearch = asyncHandler(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'q is required' });
  const re = new RegExp(escapeRegex(q), 'i');
  const requestedTypes = req.query.types
    ? String(req.query.types).split(',').map((t) => t.trim())
    : null;
  const wantsAdmin = req.agentScope === 'admin';
  const want = (type) => !requestedTypes || requestedTypes.includes(type);

  const results = {};

  if (want('products')) {
    const items = await fetchAllProducts();
    results.products = items
      .filter((p) => re.test(p.name || '') || re.test(p.sku || ''))
      .slice(0, CAP)
      .map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.price, stock_status: p.stock_status }));
  }

  if (want('orders')) {
    let orders = await fetchAllOrders({});
    orders = orders.filter((o) => !isArchivedOrder(o));
    if (!wantsAdmin) {
      const myKey = req.agentCustomer.phoneKey;
      orders = orders.filter((o) => phoneKey(o.billing?.phone) === myKey);
    }
    results.orders = orders
      .filter(
        (o) =>
          re.test(String(o.number || o.id)) ||
          re.test(`${o.billing?.first_name || ''} ${o.billing?.last_name || ''}`) ||
          re.test(o.billing?.phone || '') ||
          re.test(o.billing?.email || ''),
      )
      .slice(0, CAP)
      .map((o) => ({ id: o.id, number: o.number, status: o.status, total: o.total }));
  }

  if (wantsAdmin && want('customers')) {
    const customers = await Customer.find({
      companyId: req.company._id,
      isDeleted: { $ne: true },
      $or: [{ firstName: re }, { lastName: re }, { email: re }, { phone: re }],
    })
      .select('firstName lastName phone email segment')
      .limit(CAP)
      .lean();
    results.customers = customers.map((c) => ({
      id: c._id,
      name: `${c.firstName} ${c.lastName}`.trim(),
      phone: c.phone,
      email: c.email,
      segment: c.segment,
    }));
  }

  if (wantsAdmin && want('coupons')) {
    const coupons = await Coupon.find({
      companyId: req.company._id,
      code: re,
      clonedFromCouponId: null,
    })
      .select('code type value isActive')
      .limit(CAP)
      .lean();
    results.coupons = coupons.map((c) => ({ id: c._id, code: c.code, type: c.type, value: c.value, isActive: c.isActive }));
  }

  res.json(results);
});
