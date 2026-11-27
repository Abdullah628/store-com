import { config } from '../config/env.js';
import { orderBreakdown } from '../utils/orderMoney.js';
import { readPathaoConsignmentId } from './woo.service.js';
import { normaliseE164 } from '../utils/phone.js';

// Base URL of the app that serves the public tracking PAGE — the portal
// front-end, NOT the backend API. The tracking page lives at a fixed
// `portal.<base-domain>` host (the path carries the companyId), so we
// must never point it at the backend URL (that's how the localhost:4000
// link leaked into emails).
//
// Resolution order:
//   1. PUBLIC_APP_URL — explicit override (e.g. https://portal.brainyboxbd.com)
//   2. https://<PORTAL_SUBDOMAIN>.<BASE_DOMAIN> — derived automatically in
//      production from the configured base domain (defaults to "portal").
//   3. PUBLIC_URL (backend) — last-resort dev fallback only.
export function trackingBaseUrl() {
  if (process.env.PUBLIC_APP_URL) {
    return process.env.PUBLIC_APP_URL.replace(/\/+$/, '');
  }
  const base = config.tenancy?.baseDomain;
  if (base) {
    const sub = (process.env.PORTAL_SUBDOMAIN || 'portal')
      .trim()
      .replace(/^\.+|\.+$/g, '');
    return `https://${sub ? `${sub}.` : ''}${base}`;
  }
  return config.publicUrl.replace(/\/+$/, '');
}

// Build the public order-tracking link for an order — the same URL the
// "Copy tracking link" button produces on the Orders page:
//   <app>/<companyId>/track/<consignmentId>?phone=<recipient phone>
// Returns '' when the order has no Pathao consignment yet.
function buildTrackingLink({ company, order, phone }) {
  if (!company?._id || !order) return '';
  const consignmentId = readPathaoConsignmentId(order);
  if (!consignmentId) return '';
  const base = trackingBaseUrl();
  const q = phone ? `?phone=${encodeURIComponent(phone)}` : '';
  return `${base}/${company._id}/track/${encodeURIComponent(consignmentId)}${q}`;
}

// Single source of truth for the variables every email/message template
// renders. Both the automation engine and the system-event dispatcher
// (order_placed, order_shipped, etc.) build their var map through
// `buildTemplateVars()` so a template authored once works in every path.
//
// The frontend's `TEMPLATE_VARIABLES` constant
// (frontend/src/pages/AutomationFlowBuilder.jsx + Email.jsx) lists the
// same keys — keep both files in sync when adding a new variable.

export function absoluteAssetUrl(maybeRelative) {
  if (!maybeRelative) return '';
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  return `${config.publicUrl.replace(/\/$/, '')}${maybeRelative.startsWith('/') ? '' : '/'}${maybeRelative}`;
}

export const escapeHtml = (s) =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function renderCompanyHeader(company) {
  if (!company) return '';
  const name = company.name || '';
  if (company.logoUrl) {
    return `<img src="${absoluteAssetUrl(company.logoUrl)}" alt="${escapeHtml(name)}" style="max-height:56px;width:auto;display:inline-block" />`;
  }
  return `<div style="font-size:22px;font-weight:800;letter-spacing:.02em;color:#0f172a">${escapeHtml(name)}</div>`;
}

export function fmtBDT(n) {
  const num = Number(n) || 0;
  return `৳ ${new Intl.NumberFormat('en-IN').format(Math.round(num * 100) / 100)}`;
}

// The brand's public storefront URL for this tenant. Prefers an
// explicit STOREFRONT_URL, then the WooCommerce site, then a derived
// subdomain, then the API public URL — never hard-codes one brand.
export function companyPublicUrl(company) {
  if (process.env.STOREFRONT_URL) {
    return process.env.STOREFRONT_URL.replace(/\/+$/, '');
  }
  if (company?.wooUrl) return company.wooUrl.replace(/\/+$/, '');
  const base = config.tenancy?.baseDomain;
  if (base && company?.slug) return `https://${company.slug}.${base}`;
  if (base) return `https://shop.${base}`;
  return config.publicUrl.replace(/\/+$/, '');
}

// Build the full schema.org Order JSON-LD <script> block, fully dynamic
// from the company + order. Exposed as {{orderSchema}} so a template
// just drops one variable in <head> and every tenant's name / URL /
// logo / socials fill in automatically. Gmail uses this to render its
// "order placed / Track parcel" highlight card above the email.
export function renderOrderSchema(company, order, v) {
  if (!order || !v?.trackingLink) return '';
  const url = companyPublicUrl(company);
  const sameAs = [
    v.socialFacebook,
    v.socialInstagram,
    v.socialYoutube,
    v.socialTiktok,
    v.socialLinkedin,
  ].filter(Boolean);

  const data = {
    '@context': 'https://schema.org',
    '@type': 'Order',
    merchant: {
      '@type': 'Organization',
      name: v.storeName || company?.name || 'Store',
      url,
      ...(v.companyLogo ? { logo: v.companyLogo } : {}),
      ...(sameAs.length ? { sameAs } : {}),
    },
    orderNumber: String(v.orderNumber || ''),
    orderStatus: v.orderStatusSchema || schemaOrderStatus(v.orderStatus),
    priceCurrency: 'BDT',
    price: v.orderTotalRaw || '0',
    ...(v.orderDateIso ? { orderDate: v.orderDateIso } : {}),
    url: v.trackingLink,
    acceptedOffer: {
      '@type': 'Offer',
      itemOffered: {
        '@type': 'Product',
        name: `${v.storeName || company?.name || 'Order'} #${v.orderNumber}`,
      },
    },
    potentialAction: {
      '@type': 'ViewAction',
      name: 'Track parcel',
      url: v.trackingLink,
      target: v.trackingLink,
    },
    ...(v.customerName ? { customer: { '@type': 'Person', name: v.customerName } } : {}),
  };
  return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

// Visual order-status tracker (Placed → Packed → On the Way → Delivered)
// as an email-safe inline-styled table. The current step + everything
// before it light up in the brand green; future steps stay grey. Hidden
// for cancelled/refunded orders. Exposed as {{orderTimeline}}.
export function renderOrderTimeline(v) {
  const s = String(v?.orderStatus || '').toLowerCase();
  if (['cancelled', 'refunded', 'failed'].includes(s)) return '';
  const steps = [
    { label: 'Placed', icon: '🛒' },
    { label: 'Packed', icon: '📦' },
    { label: 'On the Way', icon: '🚚' },
    { label: 'Delivered', icon: '🎉' },
  ];
  let current = 0;
  if (['packed', 'ready'].includes(s)) current = 1;
  else if (['shipped', 'on-the-way', 'out-for-delivery', 'in-transit'].includes(s))
    current = 2;
  else if (['delivered', 'completed'].includes(s)) current = 3;

  const cells = steps
    .map((step, i) => {
      const done = i <= current;
      const bg = done ? '#1f9d55' : '#e5e7eb';
      const label = done ? '#1f9d55' : '#9aa0a6';
      return `<td align="center" valign="top" style="width:25%;padding:0 2px;">
        <div style="width:38px;height:38px;line-height:38px;border-radius:50%;margin:0 auto 8px;background:${bg};text-align:center;font-size:18px;">${step.icon}</div>
        <div style="font-family:'Poppins','Noto Sans Bengali',sans-serif;font-size:11px;font-weight:600;color:${label};">${step.label}</div>
      </td>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;"><tr>${cells}</tr></table>`;
}

// Gmail "Promotions tab" annotation JSON-LD. Always emits a "Shop now"
// EmailMessage action; if promo fields are present (promoHeadline etc.,
// set on marketing/campaign sends) it adds a PromotionCard so Gmail can
// surface a deal card. Exposed as {{promoSchema}}.
export function renderPromoSchema(company, v) {
  const url = companyPublicUrl(company);
  const arr = [
    {
      '@context': 'http://schema.org',
      '@type': 'EmailMessage',
      potentialAction: { '@type': 'ViewAction', target: url, name: 'Shop now' },
      description: v.promoDescription || `Shop ${v.storeName || 'our store'}`,
    },
  ];
  if (v.promoHeadline) {
    arr.push({
      '@context': 'http://schema.org',
      '@type': 'PromotionCard',
      ...(v.promoImage
        ? { image: v.promoImage }
        : v.companyLogo
          ? { image: v.companyLogo }
          : {}),
      url: v.promoUrl || url,
      headline: v.promoHeadline,
      ...(v.promoDiscount ? { discountValue: v.promoDiscount } : {}),
      ...(v.promoStarts ? { availabilityStarts: v.promoStarts } : {}),
      ...(v.promoEnds ? { availabilityEnds: v.promoEnds } : {}),
    });
  }
  return `<script type="application/ld+json">${JSON.stringify(arr)}</script>`;
}

// Map a WooCommerce order status to a schema.org OrderStatus URL, used
// in the email's JSON-LD so Gmail renders its "order summary" card.
export function schemaOrderStatus(status) {
  const s = String(status || '').toLowerCase();
  const map = {
    pending: 'OrderProcessing',
    processing: 'OrderProcessing',
    'on-hold': 'OrderProcessing',
    shipped: 'OrderInTransit',
    'on-the-way': 'OrderInTransit',
    'out-for-delivery': 'OrderInTransit',
    completed: 'OrderDelivered',
    delivered: 'OrderDelivered',
    cancelled: 'OrderCancelled',
    refunded: 'OrderReturned',
    failed: 'OrderProblem',
  };
  return `https://schema.org/OrderStatus/${map[s] || 'OrderProcessing'}`;
}

// Render an order's line items as a self-contained HTML table. Inline
// styles so it survives Gmail/Outlook CSS stripping. Tolerates missing
// fields — falls back to a blank cell rather than failing the render.
const MONEY_LABELS = {
  en: { subtotal: 'Subtotal', discount: 'Discount', delivery: 'Delivery', free: 'Free', fees: 'Other charges', tax: 'Tax', total: 'Total' },
  bn: { subtotal: 'সাবটোটাল', discount: 'ছাড়', delivery: 'ডেলিভারি চার্জ', free: 'ফ্রি', fees: 'অন্যান্য চার্জ', tax: 'ট্যাক্স', total: 'সর্বমোট' },
};

/**
 * The money rows every order email ends with, from the ONE shared
 * breakdown (utils/orderMoney.js):
 *
 *   Subtotal · Discount (CODE) · Delivery · Total
 *
 * Discount is shown whenever there is one, with the code the shopper
 * used. Delivery is ALWAYS shown — as "Free" when it was zero — so the
 * shopper never has to wonder whether it was charged. `labelColspan`
 * lets the rows line up under tables with different column counts.
 */
export function renderMoneyRows(order, { lang = 'en', labelColspan = 1 } = {}) {
  const b = orderBreakdown(order);
  const L = MONEY_LABELS[lang] || MONEY_LABELS.en;
  const label = 'padding:6px 8px;text-align:right;color:#475569;font-size:13px';
  const value = 'padding:6px 8px;text-align:right;color:#0f172a;font-size:13px;font-weight:600;white-space:nowrap';
  const cs = labelColspan > 1 ? ` colspan="${labelColspan}"` : '';
  const row = (name, amount, extra = '') =>
    `<tr><td${cs} style="${label}">${name}</td><td style="${value}${extra}">${amount}</td></tr>`;

  const rows = [row(L.subtotal, fmtBDT(b.itemsSubtotal))];
  if (b.discount > 0) {
    const code = b.couponCode ? ` (${escapeHtml(b.couponCode)})` : '';
    rows.push(row(`${L.discount}${code}`, `− ${fmtBDT(b.discount)}`, ';color:#059669'));
  }
  rows.push(row(L.delivery, b.freeDelivery ? L.free : fmtBDT(b.delivery)));
  if (b.fees > 0) rows.push(row(L.fees, fmtBDT(b.fees)));
  if (b.tax > 0) rows.push(row(L.tax, fmtBDT(b.tax)));
  rows.push(
    `<tr><td${cs} style="padding:12px 8px 6px;text-align:right;color:#0f172a;font-size:15px;font-weight:700;border-top:2px solid #0f172a">${L.total}</td>` +
      `<td style="padding:12px 8px 6px;text-align:right;color:#0f172a;font-size:15px;font-weight:800;border-top:2px solid #0f172a;white-space:nowrap">${fmtBDT(b.total)}</td></tr>`,
  );
  return rows.join('');
}

export function renderOrderItemsTable(order) {
  const items = Array.isArray(order?.line_items) ? order.line_items : [];
  if (items.length === 0) return '';
  const rows = items
    .map((it) => {
      const img = absoluteAssetUrl(it.image?.src || it.image?.url || '');
      const name = it.name || it.product_name || 'Item';
      const qty = Number(it.quantity || 1);
      // List price (pre-discount) so the rows add up to Subtotal; the
      // discount is then shown once, below, rather than hidden inside
      // each line.
      const lineTotal = Number(it.subtotal || it.total || 0);
      const sku = it.sku
        ? `<div style="font-size:11px;color:#94a3b8;margin-top:2px">${escapeHtml(it.sku)}</div>`
        : '';
      return `<tr>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;width:64px">
          ${img ? `<img src="${img}" alt="${escapeHtml(name)}" width="56" height="56" style="border-radius:8px;display:block;object-fit:cover;background:#f1f5f9" />` : `<div style="width:56px;height:56px;border-radius:8px;background:#f1f5f9"></div>`}
        </td>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle">
          <div style="font-size:14px;font-weight:600;color:#0f172a">${escapeHtml(name)}</div>
          ${sku}
        </td>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;text-align:center;font-size:13px;color:#475569">
          ×${qty}
        </td>
        <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;text-align:right;font-size:14px;font-weight:600;color:#0f172a;white-space:nowrap">
          ${fmtBDT(lineTotal)}
        </td>
      </tr>`;
    })
    .join('');
  const totalsBlock = renderMoneyRows(order, { lang: 'en', labelColspan: 3 });
  return `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:16px 0">
    <thead>
      <tr>
        <th colspan="2" style="padding:8px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Item</th>
        <th style="padding:8px;text-align:center;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Qty</th>
        <th style="padding:8px;text-align:right;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Price</th>
      </tr>
    </thead>
    <tbody>${rows}${totalsBlock}</tbody>
  </table>`;
}

// ─── Rich chunk builders (parity with internalOrderAlert.service.js) ────────
// These let the SAME order-notification template render whether it's sent via
// the built-in internal alert (buildInternalAlertVars) OR a user automation /
// system-event dispatch (buildTemplateVars). Without them, a template using
// {{orderItemsTable}}, {{totalsBlock}}, {{customerActions}}, etc. would show
// those tokens as raw text when sent through an automation.

const SEGMENT_TONE = {
  bronze: { bg: '#fef3c7', text: '#92400e', label: 'Bronze' },
  silver: { bg: '#e2e8f0', text: '#334155', label: 'Silver' },
  gold: { bg: '#fef9c3', text: '#854d0e', label: 'Gold' },
  platinum: { bg: '#e0e7ff', text: '#3730a3', label: 'Platinum' },
  new: { bg: '#d1fae5', text: '#065f46', label: 'New customer' },
};

function segmentBadgeHtml(segment) {
  const tone =
    SEGMENT_TONE[String(segment || '').toLowerCase()] || SEGMENT_TONE.new;
  return `<span style="display:inline-block;background:${tone.bg};color:${tone.text};font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;letter-spacing:0.04em;text-transform:uppercase;">${tone.label}</span>`;
}

function starRowHtml(rating = 0) {
  const r = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  if (!r) return '';
  return `<span style="color:#f59e0b;font-size:13px;letter-spacing:1px;">${'★'.repeat(r)}${'☆'.repeat(5 - r)}</span>`;
}

function repeatPillHtml(totalOrders = 0) {
  if ((Number(totalOrders) || 0) <= 1) {
    return `<span style="display:inline-block;background:#dbeafe;color:#1e40af;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;">First-time order</span>`;
  }
  return `<span style="display:inline-block;background:#dcfce7;color:#166534;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;">Repeat · ${totalOrders} orders</span>`;
}

// {{customerEnrichment}} — segment + repeat pill + stars + lifetime stats.
function renderCustomerEnrichment(customer) {
  if (!customer) return '';
  const stats = customer.stats || {};
  const totalOrders = stats.totalOrders || 0;
  const totalSpent = stats.totalSpent || 0;
  const cancelRate = stats.cancelRate || 0;
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:10px;">
    <tr>
      <td style="padding:6px 0;">${segmentBadgeHtml(customer.segment)}</td>
      <td style="padding:6px 0 6px 8px;">${repeatPillHtml(totalOrders)}</td>
      <td style="padding:6px 0 6px 8px;">${starRowHtml(customer.starRating)}</td>
    </tr>
    <tr>
      <td colspan="3" style="padding-top:8px;font-size:12px;color:#475569;">
        <strong style="color:#0f172a;">${totalOrders}</strong> total orders ·
        <strong style="color:#0f172a;">${fmtBDT(totalSpent)}</strong> lifetime spend ·
        <strong style="color:${cancelRate > 0.3 ? '#b91c1c' : '#0f172a'};">${Math.round(cancelRate * 100)}%</strong> cancel rate
      </td>
    </tr>
  </table>`;
}

// {{customerActions}} — one-tap Call / WhatsApp / Email buttons.
function renderCustomerActions(phone, email, country) {
  const e164 = phone ? normaliseE164(phone, country) : '';
  const waDigits = e164.replace(/\D+/g, '');
  const pill = (href, bg, color, border, label) =>
    `<a href="${href}" style="display:inline-block;margin:0 8px 8px 0;padding:9px 15px;background:${bg};color:${color};font-size:12px;font-weight:700;text-decoration:none;border-radius:8px;border:1px solid ${border};line-height:1;">${label}</a>`;
  const parts = [];
  if (e164) parts.push(pill(`tel:${e164}`, '#0ea5e9', '#ffffff', '#0ea5e9', '📞 Call'));
  if (waDigits)
    parts.push(pill(`https://wa.me/${waDigits}`, '#25d366', '#ffffff', '#25d366', '💬 WhatsApp'));
  if (email)
    parts.push(pill(`mailto:${escapeHtml(email)}`, '#ffffff', '#4338ca', '#c7d2fe', '✉️ Email'));
  if (!parts.length) return '';
  return `<div style="margin-top:12px;">${parts.join('')}</div>`;
}

// {{companyLogoImg}} — white chip logo for a coloured header (empty when none).
function renderCompanyLogoChip(company) {
  if (!company?.logoUrl) return '';
  const src = absoluteAssetUrl(company.logoUrl);
  return `<div style="display:inline-block;background:#ffffff;border-radius:8px;padding:6px 10px;margin-bottom:10px;line-height:0;">
    <img src="${escapeHtml(src)}" alt="${escapeHtml(company.name || 'Logo')}" height="26" style="height:26px;max-height:40px;display:block;border:0;" />
  </div>`;
}

// Multi-line WC address for {{billingAddressHtml}} / {{shippingAddressHtml}}.
function renderWcAddress(a = {}) {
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

// {{orderItemsTable}} — items WITHOUT a totals footer (the internal-alert
// layout renders {{totalsBlock}} on its own). Distinct from {{orderItems}},
// which bundles the totals in for simpler templates.
function renderOrderItemsTableNoTotals(order) {
  const items = order.line_items || [];
  const rows = items
    .map((li) => {
      const img = absoluteAssetUrl(li.image?.src || li.image?.url || '');
      const unit = parseFloat(li.price) || 0;
      const total = parseFloat(li.total) || unit * (li.quantity || 0);
      return `<tr>
        <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;width:60px;">
          ${img ? `<img src="${escapeHtml(img)}" alt="" width="48" height="48" style="display:block;border-radius:8px;object-fit:cover;border:1px solid #e2e8f0;" />` : `<div style="width:48px;height:48px;background:#f1f5f9;border-radius:8px;"></div>`}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;vertical-align:middle;">
          <div style="font-weight:600;color:#0f172a;font-size:13px;">${escapeHtml(li.name || 'Item')}</div>
          ${li.sku ? `<div style="font-size:11px;color:#94a3b8;">SKU: ${escapeHtml(li.sku)}</div>` : ''}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#0f172a;font-size:13px;width:60px;">× ${li.quantity || 0}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#64748b;font-size:12px;width:90px;">${fmtBDT(unit)}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:right;color:#0f172a;font-size:13px;font-weight:600;width:100px;">${fmtBDT(total)}</td>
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
    <tbody>${rows || '<tr><td colspan="5" style="padding:14px;text-align:center;color:#94a3b8;font-size:12px;">No items</td></tr>'}</tbody>
  </table>`;
}

// {{totalsBlock}} — subtotal / discount / delivery / total payable.
function renderOrderTotalsBlock(order) {
  return `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${renderMoneyRows(order, { lang: 'en' })}</table>`;
}

// Order shapes vary across dispatch paths:
//   · automations: a WooCommerce order object (.billing, .shipping, .line_items, .total, .number)
//   · system-event dispatcher: same
//   · manual-compose: caller-supplied bag (may have only orderNumber/orderTotal)
// `pickOrderField` accepts either nested or flat — operators editing
// templates shouldn't have to care which path triggered the send.
const pickOrderField = (order, ...keys) => {
  for (const k of keys) {
    const segs = k.split('.');
    let v = order;
    for (const s of segs) v = v?.[s];
    if (v != null && v !== '') return v;
  }
  return '';
};

/**
 * Build the variable map a template renders against.
 *
 * @param {object} args
 * @param {object} [args.company]   Company doc (or .lean)
 * @param {object} [args.customer]  Customer doc (or .lean) — has firstName/lastName/phone/email/segment/starRating/stats.*
 * @param {object} [args.order]     Order object — WooCommerce-shaped OR a flat bag from manual-compose
 * @param {object} [args.child]     Child sub-doc — name/gender/dob
 * @param {object} [args.extra]     Any caller-supplied bag (overrides built-ins; used for calendar_event eventName/eventDate)
 */
export function buildTemplateVars({ company, customer, order, child, extra } = {}) {
  const v = {
    currentYear: new Date().getFullYear(),
  };

  if (company) {
    v.companyName = company.name || '';
    v.companyLogo = absoluteAssetUrl(company.logoUrl);
    v.companyLogoImg = renderCompanyLogoChip(company);
    v.companyHeader = renderCompanyHeader(company);
    v.companyFavicon = absoluteAssetUrl(company.faviconUrl);
    v.companyStoreUrl = company.wooUrl || '';
    v.companyEmail = company.emailFromAddress || company.emailReplyTo || '';
    v.companyFromName = company.emailFromName || company.name || '';

    // Public-facing brand details — all dynamic per tenant so emails
    // (and the JSON-LD) never hard-code "BrainyBox" or a single URL.
    v.storeName = company.name || '';
    v.storeUrl = companyPublicUrl(company);
    v.storePhone =
      company.storefrontContactPhone || company.storePhone || '';
    v.storeAddress =
      company.storefrontContactAddress || company.storeAddress || '';
    v.storeEmail = company.storefrontContactEmail || v.companyEmail || '';
    const social = company.storefrontSocial || {};
    v.socialFacebook = social.facebook || '';
    v.socialInstagram = social.instagram || '';
    v.socialYoutube = social.youtube || '';
    v.socialTiktok = social.tiktok || '';
    v.socialLinkedin = social.linkedin || '';
    v.whatsappUrl = social.whatsapp || '';

    // Gmail Promotions annotation (store-wide "Shop now"; deal card when
    // promo fields are supplied on the send).
    v.promoSchema = renderPromoSchema(company, v);
  }

  if (customer) {
    v.customerName = `${customer.firstName || ''} ${customer.lastName || ''}`.trim();
    v.customerFirstName = customer.firstName || '';
    v.customerLastName = customer.lastName || '';
    v.customerPhone = customer.phone || '';
    v.customerEmail = customer.email || '';
    v.customerSegment = customer.segment || '';
    v.customerStars = customer.starRating || 0;
    v.totalOrders = customer.stats?.totalOrders || 0;
    v.totalSpent = customer.stats?.totalSpent || 0;
  }

  if (order) {
    // Prefer the WC billing block when present so order-event dispatches
    // (which only have `order` in scope, no separate customer) still
    // populate customer-prefixed variables.
    const billing = order.billing || {};
    if (!customer) {
      const first = billing.first_name || order.customerFirstName || '';
      const last = billing.last_name || order.customerLastName || '';
      v.customerName = `${first} ${last}`.trim();
      v.customerFirstName = first;
      v.customerLastName = last;
      v.customerPhone = billing.phone || order.customerPhone || '';
      v.customerEmail = billing.email || order.customerEmail || '';
    }

    v.orderNumber = pickOrderField(order, 'number', 'id', 'orderNumber');
    v.orderId = pickOrderField(order, 'id', 'orderId');
    const rawTotal = pickOrderField(order, 'total', 'orderTotal');
    v.orderTotal = fmtBDT(rawTotal);
    // Plain numeric total for schema.org JSON-LD (Gmail order card). It
    // wants a bare number like "1450", not the formatted "৳1,450".
    v.orderTotalRaw = String(
      Number(String(rawTotal ?? '').replace(/[^\d.]/g, '')) || 0,
    );
    // From the shared breakdown. `orderSubtotal` used to read
    // `order.subtotal` — a field WooCommerce orders don't have — and fall
    // back to the TOTAL, so every email printed the grand total as the
    // subtotal. There was also no discount variable at all.
    const money = orderBreakdown(order);
    v.orderSubtotal = fmtBDT(money.itemsSubtotal);
    v.orderDiscount = money.discount > 0 ? `− ${fmtBDT(money.discount)}` : fmtBDT(0);
    v.orderDiscountRaw = String(money.discount);
    v.couponCode = money.couponCode;
    // "ফ্রি" rather than "৳ 0" so a waived delivery reads as a benefit,
    // not as a missing number.
    v.orderShipping = money.freeDelivery ? 'ফ্রি' : fmtBDT(money.delivery);
    v.orderShippingRaw = String(money.delivery);
    // Full breakdown table in Bangla — drop {{orderMoneyBn}} into a
    // template to get Subtotal · Discount (CODE) · Delivery · Total.
    v.orderMoneyBn = `<table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${renderMoneyRows(order, { lang: 'bn' })}</table>`;
    v.orderStatus = pickOrderField(order, 'status', 'orderStatus');
    v.orderStatusSchema = schemaOrderStatus(v.orderStatus);
    v.orderTimeline = renderOrderTimeline(v);
    // `date_created` is absent on an order that has been built but not yet
    // read back from the store — which is exactly when the order-placed
    // email fires — so the date came out blank. Fall back to the GMT field,
    // then to now: an order-placed email is sent the moment it is placed.
    const created =
      pickOrderField(order, 'date_created', 'orderDate') ||
      order?.date_created_gmt ||
      new Date().toISOString();
    const createdDate = created ? new Date(created) : null;
    v.orderDate =
      createdDate && !isNaN(createdDate) ? createdDate.toLocaleDateString() : '';
    // ISO-8601 date for schema.org JSON-LD (Gmail order card).
    v.orderDateIso =
      createdDate && !isNaN(createdDate)
        ? createdDate.toISOString().slice(0, 10)
        : '';
    v.orderItems = renderOrderItemsTable(order);

    // Rich chunks (parity with the built-in internal alert) so the same
    // new-order template renders in the automation / system-event path too.
    v.orderDateTime =
      createdDate && !isNaN(createdDate)
        ? createdDate.toLocaleString(undefined, {
            dateStyle: 'medium',
            timeStyle: 'short',
          })
        : v.orderDate;
    v.orderItemsTable = renderOrderItemsTableNoTotals(order);
    v.totalsBlock = renderOrderTotalsBlock(order);
    v.paymentMethod = escapeHtml(
      pickOrderField(order, 'payment_method_title', 'payment_method') || '—',
    );
    v.customerNoteHtml = order.customer_note
      ? `<br><span style="font-style:italic;">Customer note: ${escapeHtml(order.customer_note)}</span>`
      : '';
    v.billingAddressHtml = renderWcAddress(billing);
    v.shippingAddressHtml = renderWcAddress(
      order.shipping?.address_1 ? order.shipping : billing,
    );
    // Deep link to the order's drawer in the portal (same as the internal
    // alert's "View order in portal" button).
    v.orderAdminUrl = `${trackingBaseUrl()}/orders?open=${encodeURIComponent(
      v.orderId,
    )}`;

    const ship = order.shipping || order.billing || {};
    v.shippingName = [ship.first_name, ship.last_name].filter(Boolean).join(' ');
    v.shippingAddress = [
      ship.address_1,
      ship.address_2,
      ship.city,
      ship.state,
      ship.postcode,
    ]
      .filter(Boolean)
      .join(', ');

    // Public order-tracking link (same as the Orders page button).
    v.trackingLink = buildTrackingLink({
      company,
      order,
      phone: v.customerPhone || billing.phone || '',
    });

    // Full, ready-to-paste JSON-LD <script> for Gmail's order card.
    v.orderSchema = renderOrderSchema(company, order, v);
  }

  // Customer contact chunks — built after customer + order blocks so phone /
  // email are populated from whichever source was available.
  v.customerContactLine = [v.customerPhone, v.customerEmail]
    .filter(Boolean)
    .map((s) => escapeHtml(s))
    .join(' · ');
  v.customerActions = renderCustomerActions(
    v.customerPhone,
    v.customerEmail,
    order?.billing?.country || '',
  );
  v.customerEnrichment = customer ? renderCustomerEnrichment(customer) : '';

  if (child) {
    v.childName = child.name || '';
    v.childGender = child.gender || '';
    v.childDob = child.dob ? new Date(child.dob).toLocaleDateString() : '';
  }

  if (extra) Object.assign(v, extra);
  return v;
}

// Stub vars for the test-send path. Builds a REAL sample order and runs
// it through buildTemplateVars so every order-derived variable —
// including {{orderSchema}}, {{promoSchema}}, {{orderTimeline}} and
// {{orderItems}} — is genuinely generated (not blanked). This is what
// makes a test send produce the same Gmail order-card markup a live
// order email would, so the operator can verify it end-to-end.
export function sampleTemplateVars(company) {
  // A representative WooCommerce-shaped order. buildTemplateVars reads
  // these exact fields, so the sample exercises the real code paths.
  const sampleOrder = {
    number: '1024',
    id: '1024',
    total: '1500',
    subtotal: '1400',
    shipping_total: '100',
    status: 'shipped',
    date_created: new Date().toISOString(),
    line_items: [
      { name: 'Wooden Pyramid', quantity: 1, total: '1400', image: {} },
    ],
    billing: {
      first_name: 'Sample',
      last_name: 'Customer',
      phone: '+8801XXXXXXXXX',
      email: 'sample@example.com',
    },
    shipping: {
      first_name: 'Sample',
      last_name: 'Customer',
      address_1: 'House 1, Road 2',
      city: 'Dhaka',
      postcode: '1212',
    },
    // A sample Pathao consignment id so buildTrackingLink() yields a real
    // {{trackingLink}} — which {{orderSchema}} requires (no link → the
    // schema generator returns empty). Without this, a test send would
    // show no Gmail order card even when the template is correct.
    meta_data: [{ key: 'pathao_consignment_id', value: 'DB123456SAMPLE' }],
  };

  return {
    // Real generation: orderSchema / promoSchema / orderTimeline /
    // orderItems / store* / social* all come out populated here.
    ...buildTemplateVars({
      company,
      order: sampleOrder,
      // Demo a promo card so {{promoSchema}} renders a full deal too.
      extra: {
        promoHeadline: '20% off everything',
        promoDiscount: '20% off',
        // Cart-abandoned vars. renderTemplate leaves an unknown {{var}}
        // as literal text, so without these a test send of an
        // abandoned-cart template would mail "৳ {{cartTotal}}".
        cartId: 'sample-cart-id',
        cartValue: 1850,
        cartTotal: fmtBDT(1850),
        hoursInactive: 6,
      },
    }),
    customerSegment: 'gold',
    customerStars: 4,
    totalOrders: 7,
    totalSpent: 12500,
    trackingLink: `${trackingBaseUrl()}/${company?._id || 'COMPANY_ID'}/track/DB123456SAMPLE?phone=%2B8801XXXXXXXXX`,
    childName: 'Sample',
    childGender: 'Female',
    childDob: new Date().toLocaleDateString(),
    eventName: 'Sample Event',
    eventDate: new Date().toISOString().slice(0, 10),
    // Sample product row so previews show the real {{topProducts}} UI;
    // live test sends compute actual best-sellers via
    // getTopSellingProductsHtml().
    topProducts: sampleTopProductsHtml(),
  };
}

// A representative top-sellers row for previews (4 cards, emoji stand-ins
// for product images) — mirrors the layout the live builder emits.
function sampleTopProductsHtml() {
  const tile = (emoji, label, price) =>
    `<td valign="top" style="padding:6px;width:112px;">` +
    `<a href="#" style="text-decoration:none;display:block;background:#ffffff;border:1px solid #ececec;border-radius:12px;padding:8px;width:104px;">` +
    `<div style="width:88px;height:88px;border-radius:8px;background:#f4f4f4;margin:0 auto 6px;text-align:center;font-size:42px;line-height:88px;">${emoji}</div>` +
    `<div style="font-family:'Noto Sans Bengali','Poppins',sans-serif;font-size:11px;font-weight:600;color:#232323;line-height:1.3;text-align:center;height:30px;overflow:hidden;">${label}</div>` +
    `<div style="font-family:'Poppins',sans-serif;font-size:12px;font-weight:700;color:#0094B6;text-align:center;margin-top:4px;">${price}</div>` +
    `</a></td>`;
  const cells = [
    tile('🧸', 'Wooden Pyramid', '৳ 2,850'),
    tile('🎳', 'Bowling Set', '৳ 2,090'),
    tile('🧩', 'Busy Cube', '৳ 1,450'),
    tile('🚗', 'Car Racing Toy', '৳ 990'),
  ].join('');
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;">` +
    `<tr><td align="center" style="padding:0;">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${cells}</tr></table>` +
    `</td></tr></table>`
  );
}
