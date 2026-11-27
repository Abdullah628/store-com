import { Company } from '../models/company.model.js';
import { EmailTemplate } from '../models/emailTemplate.model.js';
import { EmailLog } from '../models/emailLog.model.js';
import { sendEmail, renderTemplate } from './email.service.js';
import { generateOrderInvoicePdf } from './orderInvoice.service.js';
import {
  absoluteAssetUrl,
  renderMoneyRows,
} from './templateVars.js';
import { rewriteOrderLineItemImages } from './mirror/imageUrlTransform.service.js';
import { logger } from '../utils/logger.js';
import { orderBreakdown } from '../utils/orderMoney.js';

// ─── Customer-facing "order received" confirmation ───────────────────────
//
// Fires once per (company, order). Sent to `order.billing.email` with the
// items list, totals, and the invoice PDF attached.
//
// Body source: the editable `order_placed` EmailTemplate row. STRICT —
// when no template is seeded OR the template is disabled, no email is
// sent. The operator seeds the default copy via "Generate default
// templates" on the Templates page.
//
// Idempotent via EmailLog:
//   triggeredBy   = 'customer_order_confirmation'
//   triggeredById = `order:<orderId>`

const NUMBER = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const fmt = (n) => NUMBER.format(Number(n) || 0);

function escapeHtml(s = '') {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Only treat a successful send as "already fired". Failed sends (e.g. when
// SMTP was misconfigured at the time) must NOT suppress retries — otherwise
// orders that came in during a broken-email window stay dark forever once
// SMTP is fixed.
async function alreadyFired(companyId, orderId) {
  if (!orderId) return false;
  return !!(await EmailLog.exists({
    companyId,
    triggeredBy: 'customer_order_confirmation',
    triggeredById: `order:${orderId}`,
    status: 'sent',
  }));
}

// Look up the editable order_placed template (ANY status). Caller
// inspects `isActive` to decide what to do — splitting the lookup from
// the active-check lets us distinguish "operator disabled it on
// purpose" (don't send anything) from "no template seeded yet" (fall
// back to the hardcoded confirmation so brand-new companies still
// notify customers).
async function findOrderPlacedTemplate(companyId) {
  return EmailTemplate.findOne({
    companyId,
    kind: 'order_placed',
    channel: 'email',
  }).sort({ updatedAt: -1 });
}

// Build the merge-variable map for `{{token}}` substitution inside the
// editable template body. Mirrors automation.service.js's buildVars so
// the same tokens work in both code paths.
function buildVars({ order, company }) {
  const billing = order.billing || {};
  const items = order.line_items || [];
  const firstName = billing.first_name || '';
  const lastName = billing.last_name || '';
  // One shared breakdown for every order surface — see utils/orderMoney.js.
  const money = orderBreakdown(order);
  const ship = order.shipping || billing;
  return {
    currentYear: new Date().getFullYear(),
    companyName: company?.name || '',
    companyHeader: company?.logoUrl
      ? `<img src="${escapeHtml(absoluteAssetUrl(company.logoUrl))}" alt="${escapeHtml(company.name || '')}" style="max-height:56px;width:auto;display:inline-block" />`
      : `<div style="font-size:22px;font-weight:800;color:#0f172a">${escapeHtml(company?.name || 'BrainyBox')}</div>`,
    companyStoreUrl: company?.wooUrl || '#',
    customerName: `${firstName} ${lastName}`.trim() || billing.email || 'প্রিয় ক্রেতা',
    customerFirstName: firstName || 'ক্রেতা',
    customerLastName: lastName,
    customerEmail: billing.email || '',
    customerPhone: billing.phone || '',
    orderNumber: order.number || order.id,
    orderId: order.id,
    orderTotal: `৳ ${fmt(money.total)}`,
    orderSubtotal: `৳ ${fmt(money.itemsSubtotal)}`,
    orderShipping: money.freeDelivery ? 'ফ্রি' : `৳ ${fmt(money.delivery)}`,
    orderDiscount: money.discount > 0 ? `− ৳ ${fmt(money.discount)}` : '৳ 0',
    couponCode: money.couponCode,
    orderMoneyBn: `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${renderMoneyRows(order, { lang: 'bn' })}</table>`,
    orderStatus: order.status || '',
    orderDate: new Date(
      order.date_created || order.date_created_gmt || Date.now(),
    ).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    orderItems: buildOrderItemsHtml(order),
    shippingName: [ship.first_name, ship.last_name].filter(Boolean).join(' '),
    shippingAddress: [ship.address_1, ship.city, ship.state]
      .filter(Boolean)
      .join(', '),
  };
}

// Bengali items table — same look as the hardcoded fallback so templates
// using {{orderItems}} get the visual the customer expects.
function buildOrderItemsHtml(order) {
  const items = order.line_items || [];
  if (items.length === 0) {
    return '<div style="padding:20px;text-align:center;color:#94a3b8;font-size:13px">কোনো পণ্য নেই</div>';
  }
  const rows = items
    .map((li) => {
      const img = absoluteAssetUrl(li.image?.src || '');
      // List price, so the rows add up to সাবটোটাল and the discount is
      // shown once below rather than buried in each line.
      const lineTotal = parseFloat(li.subtotal || li.total) || 0;
      return `<tr>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;width:64px">
          ${
            img
              ? `<img src="${escapeHtml(img)}" alt="" width="56" height="56" style="display:block;border-radius:10px;object-fit:cover;border:1px solid #e2e8f0" />`
              : `<div style="width:56px;height:56px;background:#f1f5f9;border-radius:10px"></div>`
          }
        </td>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle">
          <div style="font-weight:600;color:#0f172a;font-size:14px">${escapeHtml(li.name || 'পণ্য')}</div>
          <div style="font-size:11px;color:#94a3b8;margin-top:2px">পরিমাণ: ${li.quantity || 0}</div>
        </td>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;text-align:right;vertical-align:middle;color:#0f172a;font-size:14px;font-weight:700;width:100px">
          ৳ ${fmt(lineTotal)}
        </td>
      </tr>`;
    })
    .join('');
  const totals = renderMoneyRows(order, { lang: 'bn', labelColspan: 2 });
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:8px 0;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
    <tbody>${rows}${totals}</tbody>
  </table>`;
}

// NOTE: The previous hardcoded `buildHtml({ order, company })` helper
// was intentionally removed. Customer order confirmations are now
// strictly template-driven (`order_placed` EmailTemplate). When no
// template is seeded, the send is skipped and logged — the operator
// must click "Generate default templates" on the Templates page to
// seed the default copy. This prevents emails from going out with
// silently-different copy than what's shown in the Templates editor.


/**
 * Send the Bengali "order received" confirmation to the customer's email.
 * No-op when (a) order has no customer email, (b) company has SMTP off,
 * (c) it was already sent, or (d) the operator has their own active
 * order_placed template (the template system handles it then).
 */
export async function sendCustomerOrderConfirmation({ companyId, order }) {
  if (!companyId || !order?.id) {
    return { sent: false, reason: 'missing args' };
  }
  const recipient = order.billing?.email;
  if (!recipient) {
    return { sent: false, reason: 'no customer email on order' };
  }
  try {
    const company = await Company.findById(companyId);
    if (!company) return { sent: false, reason: 'company not found' };
    if (company.emailEnabled === false) {
      return { sent: false, reason: 'email disabled for company' };
    }
    if (await alreadyFired(companyId, order.id)) {
      return { sent: false, reason: 'already fired (idempotency)' };
    }

    // Template gate (STRICT — fully template-driven, no hardcoded body):
    //   · Template missing               → skip (operator must seed via
    //                                       "Generate default templates")
    //   · Template exists, isActive=false → skip (operator disabled it)
    //   · Template exists, isActive=true  → render and send
    const template = await findOrderPlacedTemplate(companyId);
    if (!template) {
      logger.info(
        `[customerConfirm] skipped order #${order.id} — no order_placed template (click "Generate default templates" on the Templates page)`,
      );
      return { sent: false, reason: 'template missing' };
    }
    if (!template.isActive) {
      logger.info(
        `[customerConfirm] skipped order #${order.id} — order_placed template is disabled`,
      );
      return { sent: false, reason: 'template disabled' };
    }
    // Swap dead WP image URLs for our mirrored /api/uploads copies so the
    // item thumbnails render (see rewriteOrderLineItemImages).
    const orderForEmail = await rewriteOrderLineItemImages(companyId, order);
    const { subject, html } = renderTemplate(
      template,
      buildVars({ order: orderForEmail, company }),
    );

    // Generate the invoice PDF and attach it. PDF failures must NOT block
    // the email — the customer still gets the in-body order summary even
    // if the attachment build fails.
    const extraAttachments = [];
    try {
      const pdfBuffer = await generateOrderInvoicePdf({ order, company });
      extraAttachments.push({
        filename: `Invoice-${order.number || order.id}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf',
      });
    } catch (err) {
      logger.warn(
        `[customerConfirm] invoice PDF build failed for order ${order.id}: ${err.message} (sending email without attachment)`,
      );
    }

    await sendEmail(company, {
      to: recipient,
      subject,
      html,
      triggeredBy: 'customer_order_confirmation',
      triggeredById: `order:${order.id}`,
      sentBy: null,
      extraAttachments,
    });
    logger.info(
      `[customerConfirm] order #${order.id} → ${recipient}`,
    );
    return { sent: true };
  } catch (err) {
    logger.warn(
      `[customerConfirm] failed for order ${order?.id}: ${err.message}`,
    );
    return { sent: false, reason: err.message };
  }
}
