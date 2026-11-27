import mongoose from 'mongoose';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import {
  rewriteProductImages,
  rewriteVariationImage,
} from '../services/mirror/imageUrlTransform.service.js';
import { absoluteAssetUrl } from '../services/templateVars.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { createOrderDbFirst } from '../services/writeback/orderWrite.service.js';
import { syncCustomerByPhone } from '../services/customer.service.js';
import {
  triggerAutomations,
  findCustomerForOrder,
} from '../services/automation.service.js';
import { sendCustomerOrderConfirmation } from '../services/customerOrderConfirmation.service.js';
import { sendInternalOrderAlert } from '../services/internalOrderAlert.service.js';
import { sendServerSidePurchase } from '../services/serverSideConversions.service.js';
import {
  findCouponByCode,
  evaluateCoupon,
  redeemCoupon,
} from '../services/coupon.service.js';
import { markCartConverted } from '../services/cart.service.js';
import {
  signCustomerSessionToken,
  setCustomerSessionCookie,
} from '../services/customerSession.service.js';
import { logger } from '../utils/logger.js';

// Public guest-checkout order creation for the storefront.
//
// POST /api/public/orders
// Body: { customer, items, note, paymentMethod, baby? }
//
// DB-FIRST: the order is written to our MirrorOrder collection immediately
// (so the shopper gets a tracking id even if WooCommerce is momentarily
// down), then pushed to Woo now-or-queued by createOrderDbFirst. Customer
// sync + order_placed automations + confirmation emails run off the created
// order object, exactly like the portal's createOrder path.

// Same host→tenant gate the rest of the public storefront uses.
async function withTenantCompany(req, res, work) {
  const lean = req.hostCompany;
  if (!lean || !mongoose.isValidObjectId(lean._id)) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  const company = await Company.findById(lean._id);
  if (!company || !company.isActive) {
    return res.status(404).json({ error: 'Storefront not found.' });
  }
  if (company.storefrontEnabled !== true) {
    return res.status(403).json({ error: 'Storefront not published yet.' });
  }
  return runWithTenant(
    { company, companyId: String(company._id) },
    () => work(company),
  );
}

// District-based delivery pricing (source of truth; the storefront shows the
// same numbers). Rates come from the company's store settings — Inside Dhaka
// vs Outside Dhaka — falling back to the historical flat rates (80 / 120) when
// unset.
const DEFAULT_INSIDE_DHAKA = 80;
const DEFAULT_OUTSIDE_DHAKA = 120;
function shippingRatesFor(company) {
  return {
    inside:
      typeof company?.shippingInsideDhaka === 'number'
        ? company.shippingInsideDhaka
        : DEFAULT_INSIDE_DHAKA,
    outside:
      typeof company?.shippingOutsideDhaka === 'number'
        ? company.shippingOutsideDhaka
        : DEFAULT_OUTSIDE_DHAKA,
  };
}
function shippingForDistrict(district, rates) {
  const d = String(district || '').trim();
  if (!d) return 0;
  return /^dhaka$/i.test(d) ? rates.inside : rates.outside;
}

// Enrich the storefront's bare line items (product_id + quantity) with the
// product's name, price, image and computed totals — the work WooCommerce
// would normally do server-side. In standalone mode there's no Woo to fill
// these in, so we resolve them from the DB mirror. Without this the order
// stores a nameless, priceless line and the total collapses to shipping only.
async function enrichLineItems(companyId, items) {
  const rawItems = (Array.isArray(items) ? items : []).filter(
    (it) => it && it.productId && Number(it.quantity) > 0,
  );
  if (rawItems.length === 0) return [];

  const ids = [...new Set(rawItems.map((it) => Number(it.productId)))];
  const products = await MirrorProduct.find({
    companyId,
    wooId: { $in: ids },
    isDeleted: { $ne: true },
  })
    .select('wooId slug name price regular_price sale_price images localImages variations')
    .lean();
  // Rewrite each product's image URLs to our locally-hosted copies
  // (/api/uploads/…) when imageSource=server — otherwise the order would
  // store the original WordPress URL, which is dead once Woo/WP is
  // disconnected → broken image thumbnails on the order list.
  const byId = new Map(
    products.map((p) => [
      Number(p.wooId),
      rewriteProductImages(p.slug, p, p.localImages),
    ]),
  );

  return rawItems.map((it) => {
    const productId = Number(it.productId);
    const variationId = it.variationId ? Number(it.variationId) : 0;
    const quantity = Number(it.quantity);
    const p = byId.get(productId);

    // Resolve the unit price: a variation's price if this is a variation,
    // else the product's price (sale price already reflected in `price`).
    let unit = 0;
    // A blank name here is worse than useless — it renders as a bare "Item"
    // placeholder on invoices/emails/dashboards with no way to tell which
    // product it actually was. Fall back to an id-labeled placeholder and
    // log it, so a mirror lookup miss (deleted product, id mismatch, not
    // yet synced) is diagnosable instead of silently blank forever.
    let name = p?.name || '';
    let image;
    if (!p) {
      logger.warn(
        `[publicOrders] enrichLineItems: no MirrorProduct found for productId ${productId} (company ${companyId})`,
      );
      name = `Product #${productId}`;
    } else {
      // This snapshot gets stored permanently on the order (line_items),
      // then read later by order emails and the storefront's My Account
      // page — neither has a page origin to resolve a relative
      // /api/uploads/... path against, so absolutize it now rather than at
      // every later read site.
      image = p.images?.[0]?.src
        ? { src: absoluteAssetUrl(p.images[0].src) }
        : undefined;
      if (variationId && Array.isArray(p.variations)) {
        const v = p.variations.find((x) => Number(x.id) === variationId);
        if (v) {
          unit = Number(v.price || v.regular_price || 0);
          // Prefer the variation's own image (rewritten to the local copy).
          const rv = rewriteVariationImage(p.slug, v, v.localImage);
          if (rv?.image?.src) image = { src: absoluteAssetUrl(rv.image.src) };
        } else {
          unit = Number(p.price || p.regular_price || 0);
        }
      } else {
        unit = Number(p.price || p.regular_price || 0);
      }
    }
    const lineTotal = (unit * quantity).toFixed(2);

    return {
      product_id: productId,
      ...(variationId ? { variation_id: variationId } : {}),
      quantity,
      name,
      price: unit, // WC stores the unit price as a number
      subtotal: lineTotal,
      total: lineTotal,
      ...(image ? { image } : {}),
    };
  });
}

// Build a WooCommerce order payload from the storefront checkout body.
async function buildOrderPayload(companyId, body, rates) {
  const c = body.customer || {};
  const nameParts = String(c.fullName || '').trim().split(/\s+/);
  const firstName = nameParts.shift() || '';
  const lastName = nameParts.join(' ');

  const billing = {
    first_name: firstName,
    last_name: lastName,
    phone: String(c.phoneNumber || '').trim(),
    email: String(c.email || '').trim(),
    address_1: String(c.address || '').trim(),
    city: String(c.cityArea || '').trim(),
    country: 'BD',
  };

  const line_items = await enrichLineItems(companyId, body.items);

  // COD is the only method live today; others map to a pending payment.
  const isCod = (body.paymentMethod || 'cod') === 'cod';

  const meta_data = [
    { key: '_bb_source', value: 'storefront' },
  ];
  if (c.orderNote) meta_data.push({ key: '_bb_customer_note', value: String(c.orderNote) });
  // Baby info (used by age-matched packaging + birthday automation).
  const baby = body.baby || {};
  if (baby.name) meta_data.push({ key: '_bb_baby_name', value: String(baby.name) });
  if (baby.gender) meta_data.push({ key: '_bb_baby_gender', value: String(baby.gender) });
  if (baby.dob) meta_data.push({ key: '_bb_baby_dob', value: String(baby.dob) });

  // Order source (first-touch attribution from the storefront). Stored under
  // the SAME WooCommerce Order-Attribution meta keys the portal's Origin
  // column already reads, so the source shows for standalone orders too.
  const attr = body.attribution || {};
  if (attr.source_type) {
    const push = (k, v) => {
      if (v) meta_data.push({ key: k, value: String(v) });
    };
    push('_wc_order_attribution_source_type', attr.source_type);
    push('_wc_order_attribution_referrer', attr.referrer);
    push('_wc_order_attribution_utm_source', attr.utm_source);
    push('_wc_order_attribution_utm_medium', attr.utm_medium);
    push('_wc_order_attribution_utm_campaign', attr.utm_campaign);
  }

  // Delivery charge from the district (re-derived server-side; the client's
  // `deliveryCharge` is only a display hint). Added as a WC shipping line so
  // it's part of the order total, not a hidden fee.
  let delivery = shippingForDistrict(c.cityArea, rates);
  const itemsTotal = line_items.reduce((s, li) => s + Number(li.total || 0), 0);

  // Coupon (optional) — validated here, BEFORE shipping_lines/total are
  // built, so a free_shipping coupon can zero `delivery` cleanly and a
  // percentage/fixed coupon's amount is known before the total is summed.
  let appliedCoupon = null;
  let discountAmount = 0;
  // Why the coupon the shopper was shown could NOT be applied, if so. The
  // caller turns this into a 409 rather than quietly charging full price:
  // the checkout validates a coupon before the phone is typed (so as an
  // unknown guest), and rules like "first order only" or a per-customer
  // limit only bite here, once the phone identifies a returning customer.
  let couponRejection = null;
  const rawCode = String(body.couponCode || '').trim();
  if (rawCode) {
    const coupon = await findCouponByCode(companyId, rawCode);
    if (!coupon) {
      couponRejection = { code: rawCode, reason: 'Coupon not found.' };
    } else {
      // Look up (never create) a Customer by phone so a returning shopper
      // gets real segment/tag/lifetime-order matching. A first-time guest
      // simply has no match yet — evaluateCoupon() treats an "everyone"
      // coupon's empty audience as always-eligible regardless.
      const customer = await findCustomerForOrder(companyId, { billing });
      const result = await evaluateCoupon(coupon, {
        customer,
        subtotal: itemsTotal,
        billingEmail: billing.email,
        billingPhone: billing.phone,
      });
      if (result.eligible) {
        appliedCoupon = coupon;
        if (coupon.type === 'free_shipping') {
          delivery = 0;
        } else {
          discountAmount = result.discountAmount;
        }
      } else {
        couponRejection = {
          code: coupon.code,
          reason: result.reason || 'This coupon could not be applied.',
        };
      }
    }
  }

  const shipping_lines =
    delivery > 0
      ? [
          {
            method_id: 'flat_rate',
            method_title: /^dhaka$/i.test(String(c.cityArea || '').trim())
              ? 'Delivery (Inside Dhaka)'
              : 'Delivery (Outside Dhaka)',
            total: delivery.toFixed(2),
          },
        ]
      : undefined;

  // Compute the order total (line items + delivery - discount). Woo would
  // normally do this; in standalone mode we set it so the portal/invoice/
  // emails show the right amount. When Woo IS connected it recomputes +
  // hydrates over `total`, but NOT over discount_total/coupon_code (see
  // mirrorOrder.model.js) — the fee_lines entry below is how Woo's own
  // total calculation learns about the discount.
  const total = (itemsTotal + delivery - discountAmount).toFixed(2);

  return {
    couponRejection,
    payload: {
      payment_method: isCod ? 'cod' : 'other',
      payment_method_title: isCod ? 'Cash on Delivery' : 'Other',
      set_paid: false,
      // Orders start pending, not processing — stock isn't taken until the
      // order is actually shipped (courier) or manually advanced by an
      // operator. See stockManagement.service.js#applyStockForOrderStatusChange.
      status: 'pending',
      currency: 'BDT',
      created_via: 'storefront',
      billing,
      shipping: { ...billing },
      line_items,
      ...(shipping_lines ? { shipping_lines } : {}),
      // Represent the discount to WooCommerce as a negative fee — accepted
      // by the Orders REST API without requiring a matching `shop_coupon`
      // post to exist in WordPress (we don't create native WC coupons).
      ...(discountAmount > 0
        ? {
            fee_lines: [
              {
                name: appliedCoupon ? `Discount (${appliedCoupon.code})` : 'Discount',
                total: (-discountAmount).toFixed(2),
              },
            ],
          }
        : {}),
      total,
      shipping_total: delivery.toFixed(2),
      ...(discountAmount > 0 ? { discount_total: discountAmount.toFixed(2) } : {}),
      ...(appliedCoupon ? { coupon_code: appliedCoupon.code } : {}),
      customer_note: String(c.orderNote || ''),
      meta_data,
    },
    appliedCoupon,
    discountAmount,
  };
}

export const createPublicOrder = asyncHandler(async (req, res) =>
  withTenantCompany(req, res, async (company) => {
    const body = req.body || {};

    // Minimal server-side validation — the client validates too, but the
    // server is the source of truth.
    const cust = body.customer || {};
    const missing = [];
    if (!String(cust.fullName || '').trim()) missing.push('fullName');
    if (!String(cust.phoneNumber || '').trim()) missing.push('phoneNumber');
    if (!String(cust.address || '').trim()) missing.push('address');
    if (!String(cust.cityArea || '').trim()) missing.push('cityArea');
    if (missing.length) {
      return res
        .status(400)
        .json({ error: 'Missing required fields', fields: missing });
    }
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty.' });
    }

    const { payload, appliedCoupon, discountAmount, couponRejection } =
      await buildOrderPayload(company._id, body, shippingRatesFor(company));

    // The shopper is looking at a discounted total we can't honour. Stop
    // here instead of silently creating the order at full price — the
    // checkout removes the coupon, shows the reason and the corrected
    // total, and the shopper decides whether to go ahead.
    if (couponRejection) {
      logger.warn(
        `[publicOrders] coupon ${couponRejection.code} rejected at order time (company ${company._id}): ${couponRejection.reason}`,
      );
      return res.status(409).json({
        error: couponRejection.reason,
        code: 'coupon_rejected',
        couponCode: couponRejection.code,
        // What the order costs without the coupon, so the client can
        // refresh its summary before the shopper confirms.
        total: Number(payload.total) || 0,
      });
    }

    // DB-first create (pushes to Woo now, or queues if Woo is down).
    let order;
    try {
      order = await createOrderDbFirst(payload, { source: 'storefront-checkout' });
    } catch (err) {
      logger.error(`[publicOrders] create failed: ${err.message}`);
      return res
        .status(502)
        .json({ error: 'Could not place your order. Please try again.' });
    }

    // The tracking token: the Woo id when live, else the local id. The
    // storefront navigates to /orders/<token>.
    const token = order._pendingWoo
      ? order.localId || String(order.id)
      : String(order.id);

    // Customer auto-add (phone is the identity key). Capture the record so
    // its Mongo _id can be echoed back for client-side tracking (GA4
    // customer_id / Enhanced Conversions user_data).
    let syncedCustomer = null;
    if (order.billing?.phone) {
      try {
        syncedCustomer = await syncCustomerByPhone(company._id, order.billing.phone);
      } catch (err) {
        logger.warn(`[publicOrders] customer auto-add failed: ${err.message}`);
      }
    }

    // Recognize this browser going forward — same cookie leadCapture.
    // controller.js's captureLead() mints, so a shopper who places a real
    // order without ever touching the popup is ALSO remembered on their
    // next visit (registered-visitor popup targeting + checkout autofill
    // both key off this). Re-issued fresh from the billing phone on every
    // order, so it self-corrects rather than compounds on a shared device.
    if (syncedCustomer?._id) {
      try {
        const token = signCustomerSessionToken({
          customerId: syncedCustomer._id,
          companyId: company._id,
          sessionId: body.sessionId ? String(body.sessionId) : '',
        });
        setCustomerSessionCookie(res, token);
      } catch (err) {
        logger.warn(`[publicOrders] customer session mint failed: ${err.message}`);
      }
    }

    // Flip this session's cart (if any) to "ordered" so the portal's Carts
    // page stops showing it as active/abandoned. Best-effort.
    if (body.sessionId) {
      try {
        await markCartConverted(company._id, String(body.sessionId), order);
      } catch (err) {
        logger.warn(`[publicOrders] cart conversion mark failed: ${err.message}`);
      }
    }

    // Record the coupon redemption (usage count + audit row). Best-effort —
    // redeemCoupon() never throws; a tracking hiccup must not undo or block
    // an order that already applied the discount to its total.
    if (appliedCoupon) {
      try {
        await redeemCoupon(appliedCoupon, {
          companyId: company._id,
          customerId: syncedCustomer?._id || null,
          orderId: String(order.id),
          discountAmount,
          orderNumber: order.number,
          orderTotal: Number(order.total) || 0,
        });
      } catch (err) {
        logger.warn(`[publicOrders] coupon redemption failed: ${err.message}`);
      }
    }

    // Fire order_placed automations + confirmation + internal alert, keyed
    // off the order id (local or Woo — both are stable + unique).
    setImmediate(async () => {
      try {
        const customer = await runWithTenant(
          { company, companyId: String(company._id) },
          () => findCustomerForOrder(company._id, order),
        );
        if (customer) {
          await runWithTenant(
            { company, companyId: String(company._id) },
            () =>
              triggerAutomations('order_placed', {
                companyId: company._id,
                customer,
                order,
                triggeredBy: 'order_placed',
                idempotencyKey: `order_placed:${order.id}`,
              }),
          );
        }
      } catch (err) {
        logger.warn(`[publicOrders] order_placed trigger failed: ${err.message}`);
      }
    });
    setImmediate(() => {
      runWithTenant(
        { company, companyId: String(company._id) },
        () => sendInternalOrderAlert({ companyId: company._id, order }),
      ).catch(() => {});
    });
    setImmediate(() => {
      runWithTenant(
        { company, companyId: String(company._id) },
        () => sendCustomerOrderConfirmation({ companyId: company._id, order }),
      ).catch(() => {});
    });
    // Server-side purchase conversion — backstop for the client-side GA4/
    // Meta/TikTok pixel event, which never fires if the shopper closes
    // the tab before it runs. Deduplicated against the client-side event
    // by sharing the same order id as the event id. No-ops per-platform
    // when that platform's server-side credentials aren't configured.
    setImmediate(() => {
      // Same id the client-side event uses (orderNumber falls back to the
      // numeric id) — this is what GA4/Meta/TikTok dedup on.
      const dedupeId = order.number || String(order.id);
      sendServerSidePurchase({ company, order, orderId: dedupeId }).catch(
        (err) =>
          logger.warn(
            `[publicOrders] server-side conversion failed: ${err.message}`,
          ),
      );
    });

    return res.status(201).json({
      ok: true,
      orderId: order.id,
      orderNumber: order.number,
      // Our own Mongo identifiers — for client-side purchase-event tracking
      // (GA4/Enhanced Conversions custom fields), not used for order lookup.
      // Absent when the tenant doesn't have DB-first writeback on (order
      // went straight to Woo, no mirror doc exists) or no customer matched.
      mongoOrderId: order._mongoId || null,
      customerId: syncedCustomer ? String(syncedCustomer._id) : null,
      token,
      pendingWoo: !!order._pendingWoo,
    });
  }),
);
