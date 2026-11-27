import { Company } from '../models/company.model.js';
import { Customer } from '../models/customer.model.js';
import { EmailLog } from '../models/emailLog.model.js';
import { EmailTemplate } from '../models/emailTemplate.model.js';
import { sendEmail, renderTemplate } from './email.service.js';
import { trackingBaseUrl, absoluteAssetUrl } from './templateVars.js';
import { rewriteOrderLineItemImages } from './mirror/imageUrlTransform.service.js';
import { phoneKey, normaliseE164 } from '../utils/phone.js';
import { logger } from '../utils/logger.js';
import { orderBreakdown } from '../utils/orderMoney.js';

// ─── Internal "new order received" alert ─────────────────────────────────
//
// Fires once per (company, order). Recipient is `company.internalOrderAlertEmail`
// (empty = feature off). Idempotent via EmailLog:
//   triggeredBy = 'internal_order_alert'
//   triggeredById = `order:<orderId>`
//
// Body is rendered from the `internal_order_alert` EmailTemplate. The
// rich data the alert is known for — customer segment, repeat-buyer
// flag, item table, totals — is pre-rendered into HTML chunks here and
// exposed as merge vars so the operator can rearrange the surrounding
// copy without breaking layout:
//
//   · {{orderNumber}} {{orderDateTime}} {{customerName}}
//   · {{customerContactLine}}   — "phone · email" (handles missing parts)
//   · {{customerEnrichment}}    — segment badge + repeat pill + stars + stats
//   · {{billingAddressHtml}}    — multi-line address
//   · {{shippingAddressHtml}}   — multi-line address
//   · {{orderItemsTable}}       — items table with images, qty, totals
//   · {{totalsBlock}}           — subtotal / discount / shipping / total
//   · {{paymentMethod}} {{customerNoteHtml}} {{companyName}}
//
// STRICT rule: when no `internal_order_alert` template exists or the
// existing one is disabled, NO email is sent. The "Generate default
// templates" button on the Templates page seeds the default body so
// brand-new companies are covered automatically.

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

// Tone colours for the segment badge — paired with the existing
// CustomerChip palette on the frontend so the email matches the portal.
const SEGMENT_TONE = {
  bronze:   { bg: '#fef3c7', text: '#92400e', label: 'Bronze' },
  silver:   { bg: '#e2e8f0', text: '#334155', label: 'Silver' },
  gold:     { bg: '#fef9c3', text: '#854d0e', label: 'Gold' },
  platinum: { bg: '#e0e7ff', text: '#3730a3', label: 'Platinum' },
  new:      { bg: '#d1fae5', text: '#065f46', label: 'New customer' },
};

function segmentBadge(customer) {
  if (!customer) return '';
  const key = (customer.segment || '').toLowerCase();
  const tone = SEGMENT_TONE[key] || SEGMENT_TONE.new;
  return `<span style="display:inline-block;background:${tone.bg};color:${tone.text};font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;letter-spacing:0.04em;text-transform:uppercase;">${tone.label}</span>`;
}

function starRow(rating = 0) {
  const r = Math.max(0, Math.min(5, Math.round(rating)));
  if (!r) return '';
  return `<span style="color:#f59e0b;font-size:13px;letter-spacing:1px;">${'★'.repeat(r)}${'☆'.repeat(5 - r)}</span>`;
}

function repeatPill(totalOrders = 0) {
  if (totalOrders <= 1) {
    return `<span style="display:inline-block;background:#dbeafe;color:#1e40af;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;">First-time order</span>`;
  }
  return `<span style="display:inline-block;background:#dcfce7;color:#166534;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;">Repeat · ${totalOrders} orders</span>`;
}

function joinAddrHtml(a = {}) {
  const lines = [
    `${a.first_name || ''} ${a.last_name || ''}`.trim(),
    a.address_1,
    a.address_2,
    [a.city, a.state, a.postcode].filter(Boolean).join(', '),
    a.country,
  ]
    .filter(Boolean)
    .map((s) => escapeHtml(s));
  return lines.length ? lines.join('<br>') : '—';
}

function buildItemsTable(order) {
  const items = order.line_items || [];
  const itemRows = items
    .map((li) => {
      const img = absoluteAssetUrl(li.image?.src || '');
      // Pre-discount line figures, so the rows add up to the Subtotal and
      // the discount shows once, as its own row, below.
      const qty = parseFloat(li.quantity) || 0;
      const lineSub = parseFloat(li.subtotal);
      const unit = qty > 0 && Number.isFinite(lineSub) ? lineSub / qty : parseFloat(li.price) || 0;
      const total = (Number.isFinite(lineSub) ? lineSub : parseFloat(li.total)) || unit * qty;
      return `
        <tr>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;width:60px;">
            ${
              img
                ? `<img src="${escapeHtml(img)}" alt="" width="48" height="48" style="display:block;border-radius:8px;object-fit:cover;border:1px solid #e2e8f0;" />`
                : `<div style="width:48px;height:48px;background:#f1f5f9;border-radius:8px;"></div>`
            }
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;">
            <div style="font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(li.name || 'Item')}</div>
            ${li.sku ? `<div style="font-size:11px;color:#94a3b8;">SKU: ${escapeHtml(li.sku)}</div>` : ''}
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;color:#0f172a;font-size:13px;width:60px;">
            × ${li.quantity || 0}
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;color:#64748b;font-size:12px;width:90px;">
            ৳ ${fmt(unit)}
          </td>
          <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-variant-numeric:tabular-nums;color:#0f172a;font-size:13px;font-weight:600;width:100px;">
            ৳ ${fmt(total)}
          </td>
        </tr>`;
    })
    .join('');
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
        <thead><tr style="background:#f8fafc;">
          <th colspan="2" style="text-align:left;padding:8px;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Product</th>
          <th style="text-align:right;padding:8px;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Qty</th>
          <th style="text-align:right;padding:8px;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Unit</th>
          <th style="text-align:right;padding:8px;font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Total</th>
        </tr></thead>
        <tbody>${itemRows || '<tr><td colspan="5" style="padding:14px;text-align:center;color:#94a3b8;font-size:12px;">No items</td></tr>'}</tbody>
      </table>`;
}

function buildTotalsBlock(order) {
  // Shared breakdown (utils/orderMoney.js) — same figures as the customer's
  // confirmation email, the invoice and the portal order drawer.
  const m = orderBreakdown(order);
  const row = (label, value, color = '#0f172a') =>
    `<tr><td style="text-align:right;padding:4px 0;font-size:13px;color:#475569;">${label}</td>
            <td style="text-align:right;padding:4px 0;font-size:13px;font-variant-numeric:tabular-nums;color:${color};width:100px;">${value}</td></tr>`;
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
        ${row('Subtotal', `৳ ${fmt(m.itemsSubtotal)}`)}
        ${
          m.discount > 0
            ? row(
                `Discount${m.couponCode ? ` (${escapeHtml(m.couponCode)})` : ''}`,
                `− ৳ ${fmt(m.discount)}`,
                '#059669',
              )
            : ''
        }
        ${row('Delivery charge', m.freeDelivery ? 'Free' : `৳ ${fmt(m.delivery)}`, m.freeDelivery ? '#059669' : '#0f172a')}
        ${m.fees > 0 ? row('Other charges', `৳ ${fmt(m.fees)}`) : ''}
        ${m.tax > 0 ? row('Tax', `৳ ${fmt(m.tax)}`) : ''}
        <tr><td style="text-align:right;padding:10px 0 4px;font-size:14px;font-weight:700;border-top:1.5px solid #cbd5e1;">Total payable</td>
            <td style="text-align:right;padding:10px 0 4px;font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;color:#0f172a;border-top:1.5px solid #cbd5e1;">৳ ${fmt(m.total)}</td></tr>
      </table>`;
}

function buildCustomerEnrichment(customer) {
  if (!customer) {
    return `<div style="margin-top:8px;font-size:12px;color:#94a3b8;">No customer record yet — first contact.</div>`;
  }
  const customerStats = customer.stats || {};
  const totalOrders = customerStats.totalOrders || 0;
  const totalSpent = customerStats.totalSpent || 0;
  const cancelRate = customerStats.cancelRate || 0;
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:10px;">
        <tr>
          <td style="padding:6px 0;">${segmentBadge(customer)}</td>
          <td style="padding:6px 0 6px 8px;">${repeatPill(totalOrders)}</td>
          <td style="padding:6px 0 6px 8px;">${starRow(customer.starRating)}</td>
        </tr>
        <tr>
          <td colspan="3" style="padding-top:8px;font-size:12px;color:#475569;">
            <strong style="color:#0f172a;">${totalOrders}</strong> total orders ·
            <strong style="color:#0f172a;">৳ ${fmt(totalSpent)}</strong> lifetime spend ·
            <strong style="color:${cancelRate > 0.3 ? '#b91c1c' : '#0f172a'};">${Math.round(cancelRate * 100)}%</strong> cancel rate
            ${customer.isBlocked ? `· <span style="background:#fee2e2;color:#991b1b;padding:1px 6px;border-radius:4px;font-weight:700;">BLOCKED</span>` : ''}
          </td>
        </tr>
      </table>`;
}

// Company logo for the header, wrapped in a white chip so dark or
// transparent logos stay visible on the green gradient. Returns '' when no
// logo is configured (avoids a broken image). The <img> src is the
// absolute asset URL; sendEmail's inlineCompanyLogo upgrades it to an
// inline cid attachment for inboxes that block remote images.
function buildCompanyLogo(company) {
  if (!company?.logoUrl) return '';
  const src = absoluteAssetUrl(company.logoUrl);
  return `<div style="display:inline-block;background:#ffffff;border-radius:8px;padding:6px 10px;margin-bottom:10px;line-height:0;">
        <img src="${escapeHtml(src)}" alt="${escapeHtml(company.name || 'Logo')}" height="26" style="height:26px;max-height:40px;display:block;border:0;" />
      </div>`;
}

// One-tap contact buttons for the operator — call, WhatsApp chat and
// email the customer straight from the alert. Pre-rendered here (not in
// the template) so each button appears only when we have that detail, and
// the number is normalised: `tel:` uses E.164 (+8801…), WhatsApp uses the
// digits-only wa.me form. Country comes from the billing address, falling
// back to BD inside normaliseE164.
function buildCustomerActions({ phone, email, country }) {
  const e164 = phone ? normaliseE164(phone, country) : '';
  const waDigits = e164.replace(/\D+/g, '');
  const pill = (href, bg, color, border, label) =>
    `<a href="${href}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 15px;background:${bg};color:${color};font-size:12px;font-weight:700;text-decoration:none;border-radius:8px;border:1px solid ${border};line-height:1;">${label}</a>`;
  const parts = [];
  if (e164) parts.push(pill(`tel:${e164}`, '#0ea5e9', '#ffffff', '#0ea5e9', '📞 Call'));
  if (waDigits) parts.push(pill(`https://wa.me/${waDigits}`, '#25d366', '#ffffff', '#25d366', '💬 WhatsApp'));
  if (email) parts.push(pill(`mailto:${escapeHtml(email)}`, '#ffffff', '#4338ca', '#c7d2fe', '✉️ Email'));
  if (!parts.length) return '';
  return `<div style="margin-top:12px;">${parts.join('')}</div>`;
}

// Build the merge-variable map for the internal_order_alert template.
// Pre-rendered HTML chunks (customerEnrichment, itemsTable, totalsBlock,
// addresses) make the template easy to lay out — the operator only
// edits surrounding copy, layout stays intact.
function buildInternalAlertVars({ order, customer, company }) {
  const billing = order.billing || {};
  const shipping = order.shipping || {};
  const customerName =
    `${billing.first_name || ''} ${billing.last_name || ''}`.trim() || 'Unknown';
  const phone = billing.phone || '';
  const email = billing.email || '';
  const customerContactLine = [phone, email]
    .filter(Boolean)
    .map((s) => escapeHtml(s))
    .join(' · ');
  const customerNoteHtml = order.customer_note
    ? `<br><span style="font-style:italic;">Customer note: ${escapeHtml(order.customer_note)}</span>`
    : '';
  return {
    currentYear: new Date().getFullYear(),
    companyName: company?.name || '',
    companyFromName: company?.name || '',
    companyLogoImg: buildCompanyLogo(company),
    companyStoreUrl: company?.wooUrl || '#',
    // Deep link straight to this order's drawer in the portal Orders page.
    // Uses the portal front-end base (never the backend API URL) so the
    // link works in production — same resolution as the tracking link.
    orderAdminUrl: `${trackingBaseUrl()}/orders?open=${encodeURIComponent(order.id)}`,
    orderNumber: order.number || order.id,
    orderId: order.id,
    // Includes the ৳ symbol so {{orderTotal}} is formatted identically to the
    // automation / system-event path (buildTemplateVars' fmtBDT). Templates
    // must NOT prepend their own ৳.
    orderTotal: `৳ ${fmt(order.total)}`,
    orderDateTime: new Date(order.date_created || Date.now()).toLocaleString(
      undefined,
      { dateStyle: 'medium', timeStyle: 'short' },
    ),
    customerName,
    customerFirstName: billing.first_name || '',
    customerLastName: billing.last_name || '',
    customerPhone: phone,
    customerEmail: email,
    customerContactLine,
    customerActions: buildCustomerActions({
      phone,
      email,
      country: billing.country,
    }),
    customerEnrichment: buildCustomerEnrichment(customer),
    billingAddressHtml: joinAddrHtml(billing),
    shippingAddressHtml: joinAddrHtml(shipping?.address_1 ? shipping : billing),
    orderItemsTable: buildItemsTable(order),
    totalsBlock: buildTotalsBlock(order),
    paymentMethod: escapeHtml(
      order.payment_method_title || order.payment_method || '—',
    ),
    customerNoteHtml,
  };
}

async function alreadyFired(companyId, orderId) {
  if (!orderId) return false;
  const exists = await EmailLog.exists({
    companyId,
    triggeredBy: 'internal_order_alert',
    triggeredById: `order:${orderId}`,
  });
  return !!exists;
}

// Look up the internal_order_alert template for this company. The caller
// inspects `isActive` to decide what to do (see strict rule above).
async function findInternalAlertTemplate(companyId) {
  return EmailTemplate.findOne({
    companyId,
    kind: 'internal_order_alert',
    channel: 'email',
  }).sort({ updatedAt: -1 });
}

/**
 * Send a rich "new order received" summary to the company's configured
 * internal email. Idempotent per (company, order). Safe to call from
 * multiple paths (the polling job + portal createOrder); subsequent
 * invocations are no-ops.
 *
 * Body comes from the `internal_order_alert` EmailTemplate row. When
 * the template is disabled or missing, NO email is sent — there's no
 * hardcoded fallback. The operator must seed templates via the
 * "Generate default templates" button on the Templates page.
 */
export async function sendInternalOrderAlert({ companyId, order }) {
  if (!companyId || !order?.id) {
    return { sent: false, reason: 'missing args' };
  }
  try {
    const company = await Company.findById(companyId);
    if (!company) return { sent: false, reason: 'company not found' };
    if (!company.internalOrderAlertEmail) {
      return { sent: false, reason: 'internalOrderAlertEmail not configured' };
    }
    if (company.emailEnabled === false) {
      return { sent: false, reason: 'email disabled for company' };
    }
    if (await alreadyFired(companyId, order.id)) {
      return { sent: false, reason: 'already fired (idempotency)' };
    }

    // Template gate (STRICT). No template → no send. Disabled → no send.
    const template = await findInternalAlertTemplate(companyId);
    if (!template) {
      logger.info(
        `[internalAlert] skipped order #${order.id} — no internal_order_alert template (click "Generate default templates" on the Templates page)`,
      );
      return { sent: false, reason: 'template missing' };
    }
    if (!template.isActive) {
      logger.info(
        `[internalAlert] skipped order #${order.id} — template is disabled`,
      );
      return { sent: false, reason: 'template disabled' };
    }

    // Customer enrichment — find by last-10-digit phone key (same dedup
    // rule the rest of the codebase uses, so country-code variants match).
    let customer = null;
    const rawPhone = order.billing?.phone;
    const key = phoneKey(rawPhone);
    if (key) {
      customer = await Customer.findOne({
        companyId,
        $or: [{ phoneKey: key }, { phone: rawPhone }],
        isDeleted: { $ne: true },
      });
    }

    // Swap dead WP image URLs for our mirrored /api/uploads copies so the
    // item thumbnails render (see rewriteOrderLineItemImages).
    const orderForEmail = await rewriteOrderLineItemImages(companyId, order);

    const vars = buildInternalAlertVars({
      order: orderForEmail,
      customer,
      company,
    });
    const rendered = renderTemplate(template, vars);

    await sendEmail(company, {
      to: company.internalOrderAlertEmail,
      subject: rendered.subject,
      html: rendered.html,
      template,
      triggeredBy: 'internal_order_alert',
      triggeredById: `order:${order.id}`,
      sentBy: null,
    });
    logger.info(
      `[internalAlert] order #${order.id} → ${company.internalOrderAlertEmail}`,
    );
    return { sent: true };
  } catch (err) {
    logger.warn(`[internalAlert] failed for order ${order?.id}: ${err.message}`);
    return { sent: false, reason: err.message };
  }
}
