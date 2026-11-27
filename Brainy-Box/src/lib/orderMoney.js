/**
 * Portal copy of the backend's order money breakdown.
 *
 * MUST stay identical to backend/src/utils/orderMoney.js#orderBreakdown —
 * the order emails and PDF invoice use that one, and the portal order view
 * and printable invoice use this. If the two drift, a merchant would see
 * different figures in the portal than the customer was emailed. Edit both
 * together.
 */

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * The ONE order money breakdown: items → discount → delivery → fees → total.
 *
 * Every surface that shows an order's money — the order-confirmation
 * email, the automation emails, the PDF invoice, the portal order view,
 * the shopper's order history — reads from here. They used to each do
 * their own arithmetic, and they disagreed: one labelled the grand total
 * as "Subtotal" (it read `order.subtotal`, a field WooCommerce orders do
 * not have, and fell back to `total`), none showed the discount, and the
 * delivery row vanished whenever it was zero.
 *
 * An order's discount can arrive three ways, so each is read in turn:
 *   1. `discount_total` — set by our own checkout and the portal editor
 *   2. a negative `fee_lines` entry — how we hand a discount to WooCommerce
 *   3. `line_items[].subtotal` above `.total` — a native Woo coupon
 * `discount_total` wins when present; the others are only fallbacks, so a
 * discount is never counted twice.
 *
 * `itemsSubtotal` is the GROSS item price, before any discount, so that
 *   itemsSubtotal − discount + delivery + fees = total
 * holds and each row the customer sees adds up to the line below it.
 */
export function orderBreakdown(order = {}) {
  const items = order.line_items || [];
  const itemsSubtotal = items.reduce(
    // `subtotal` is Woo's pre-discount line price; `total` is after a
    // native coupon. Missing subtotal means no line discount applied.
    (s, li) => s + num(li.subtotal !== undefined && li.subtotal !== '' ? li.subtotal : li.total),
    0,
  );
  const itemsNet = items.reduce((s, li) => s + num(li.total), 0);

  const fees = order.fee_lines || [];
  const feeDiscount = fees.reduce((s, f) => s + Math.max(0, -num(f.total)), 0);
  const extraFees = fees.reduce((s, f) => s + Math.max(0, num(f.total)), 0);
  const lineDiscount = Math.max(0, itemsSubtotal - itemsNet);

  const storedDiscount = num(order.discount_total);
  const discount = storedDiscount > 0 ? storedDiscount : lineDiscount + feeDiscount;

  // `shipping_total` is the roll-up; `shipping_lines` the detail. Orders
  // written by some paths only carry one of them.
  const linesDelivery = (order.shipping_lines || []).reduce((s, l) => s + num(l.total), 0);
  const hasShippingTotal = order.shipping_total !== undefined && order.shipping_total !== '' && order.shipping_total !== null;
  const delivery = hasShippingTotal ? num(order.shipping_total) : linesDelivery;
  const deliveryLabel =
    (order.shipping_lines || []).find((l) => l?.method_title)?.method_title || '';

  const total = num(order.total);
  // Tax sits inside `total` too. It has to be read, or the delivery
  // recovery below would mistake a tax amount for a missing delivery fee.
  const tax = num(order.total_tax);

  // The code a shopper typed, wherever it was recorded.
  const feeCode = fees
    .map((f) => /\(([^)]+)\)\s*$/.exec(String(f.name || ''))?.[1])
    .find(Boolean);
  const couponCode =
    order.coupon_code ||
    (order.coupon_lines || []).map((c) => c.code).find(Boolean) ||
    feeCode ||
    '';

  // If the parts don't reach the stored total, something upstream is
  // missing — surface it rather than silently showing rows that don't add
  // up. The stored total always wins for what the customer pays.
  const round = (n) => Math.round(n * 100) / 100;
  let deliveryShown = delivery;
  let deliveryInferred = false;

  // Older orders can be missing their delivery charge in the record while
  // the stored total — which is always right — still includes it. Then the
  // rows fall short of the total by exactly the delivery. Recover it from
  // that gap instead of printing "Free", which would be false: delivery is
  // the only component left unaccounted for once items, discount and fees
  // are read.
  const gap = total - (itemsSubtotal - discount + extraFees + tax);
  // Not when there are no items (a bare status-change stub would turn its
  // whole total into "delivery"), and not when a coupon is named but its
  // amount is missing — then the gap is delivery MINUS an unknown discount,
  // and showing it as the delivery charge would be a wrong number.
  const lostCouponAmount = !!couponCode && discount === 0;
  if (delivery === 0 && gap >= 1 && itemsSubtotal > 0 && !lostCouponAmount) {
    deliveryShown = gap;
    deliveryInferred = true;
  }

  const computed = itemsSubtotal - discount + deliveryShown + extraFees + tax;
  const reconciles = Math.abs(computed - total) < 1;

  return {
    itemsSubtotal: round(itemsSubtotal),
    discount: round(discount),
    couponCode,
    delivery: round(deliveryShown),
    deliveryLabel,
    deliveryInferred,
    // A genuinely zero delivery is shown as "Free", not hidden — the
    // shopper should see that delivery was waived, not wonder where it went.
    // "Free" is a claim, so only when the figures prove it: a record
    // missing part of its data would otherwise say delivery was free on
    // an order whose total includes it. Such a row shows ৳0 instead.
    freeDelivery: deliveryShown === 0 && reconciles,
    fees: round(extraFees),
    tax: round(tax),
    total: round(total),
    reconciles,
  };
}
