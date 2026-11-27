import { Company } from '../models/company.model.js';
import { EmailTemplate } from '../models/emailTemplate.model.js';
import { renderTemplate } from './email.service.js';
import { companyPublicUrl, fmtBDT, escapeHtml } from './templateVars.js';
import { normaliseE164 } from '../utils/phone.js';

/**
 * Manual cart follow-up — the "nudge this shopper now" action on the
 * portal's Carts page.
 *
 * Distinct from the cart_abandoned AUTOMATION, which fires on a schedule
 * for everyone. This is an operator picking one cart and reaching out,
 * so the templates live on the company (editable in the Carts settings
 * drawer) rather than in the automation builder.
 *
 * Two channels:
 *   · email    — sent server-side through the normal email pipeline
 *   · whatsapp — we cannot send on the merchant's behalf, so the portal
 *                opens wa.me with the rendered text pre-filled and then
 *                records that the follow-up happened.
 */

const CART_URL_NOTE = `
NOTE ON {{cartUrl}}: this links to the storefront cart page. A cart is
session-bound, so it restores only in the browser the shopper used. The
cart id is appended as ?c= so a future storefront change can rehydrate
it server-side; today the param is simply ignored.`.trim();

export const DEFAULT_CART_FOLLOWUP_SETTINGS = {
  emailSubject: 'পছন্দের খেলনাগুলো কার্টেই রয়ে গেছে 🛒',
  emailBody: `<p style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:14px;line-height:1.8;color:#4a4a4a;">
  প্রিয় {{customerFirstName}},<br><br>
  আপনি আমাদের ওয়েবসাইটে কিছু চমৎকার খেলনা পছন্দ করেছিলেন, কিন্তু অর্ডারটি এখনো সম্পূর্ণ হয়নি। চিন্তার কিছু নেই — আপনার কার্টটি আমরা নিরাপদে রেখে দিয়েছি।
</p>

<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
  <tr>
    <td align="center" bgcolor="#f0fbfe" style="background-color:#f0fbfe;border:2px dashed #0094B6;border-radius:14px;padding:18px 16px;text-align:center;">
      <div style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:13px;color:#4a4a4a;margin-bottom:6px;">আপনার কার্টের মোট মূল্য</div>
      <div style="font-family:'Poppins',Arial,sans-serif;font-size:26px;font-weight:700;color:#0094B6;line-height:1.2;">{{cartTotal}}</div>
    </td>
  </tr>
</table>

<p style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:14px;line-height:1.8;color:#4a4a4a;margin:0 0 8px;font-weight:600;">আপনার কার্টে যা আছে:</p>
{{cartItemsHtml}}

<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
  <tr>
    <td bgcolor="#fffbeb" style="background-color:#fffbeb;border-left:4px solid #d97706;border-radius:0 12px 12px 0;padding:14px 16px;">
      <div style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-weight:700;font-size:15px;color:#d97706;margin-bottom:6px;">⏳ একটু তাড়াতাড়ি করুন</div>
      <div style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:14px;line-height:1.8;color:#4a4a4a;">জনপ্রিয় খেলনাগুলোর স্টক দ্রুত ফুরিয়ে যায়, আর কার্টে রাখা পণ্য সংরক্ষিত থাকে না। আপনার পছন্দের জিনিসটি হাতছাড়া হওয়ার আগেই অর্ডারটি সম্পূর্ণ করে নিন।</div>
    </td>
  </tr>
</table>

<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:26px 0 20px;">
  <tr>
    <td align="center" style="text-align:center;">
      <a href="{{cartUrl}}" style="display:inline-block;background-color:#0094B6;color:#ffffff;font-family:'Noto Sans Bengali',Arial,sans-serif;font-weight:600;font-size:15px;text-decoration:none;padding:14px 32px;border-radius:999px;">👉&nbsp; অর্ডার সম্পূর্ণ করুন</a>
    </td>
  </tr>
</table>

<p style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:13px;line-height:1.8;color:#6b6b6b;text-align:center;margin:0;">
  কোনো প্রশ্ন বা সাহায্য প্রয়োজন? <a href="{{whatsappUrl}}" style="color:#0094B6;text-decoration:none;font-weight:600;">WhatsApp-এ মেসেজ করুন</a><br>
  অথবা কল করুন <a href="tel:{{storePhone}}" style="color:#0094B6;text-decoration:none;font-weight:600;">{{storePhone}}</a>
</p>`,

  // WhatsApp is PLAIN TEXT — wa.me renders no HTML. *bold* is WhatsApp's
  // own markup, and the newlines survive URL-encoding.
  whatsappMessage: `আসসালামু আলাইকুম {{customerFirstName}} 🌸

আমি {{storeName}} থেকে বলছি। আপনি আমাদের ওয়েবসাইটে কিছু খেলনা কার্টে রেখেছিলেন, কিন্তু অর্ডারটি সম্পূর্ণ হয়নি।

*আপনার কার্টে:*
{{cartItemsText}}

*মোট:* {{cartTotal}}

স্টক ফুরিয়ে যাওয়ার আগেই অর্ডারটি সম্পূর্ণ করে নিতে পারেন এখান থেকে:
{{cartUrl}}

কোনো প্রশ্ন থাকলে এই নম্বরেই জানাবেন — আমরা সাহায্য করতে প্রস্তুত। ধন্যবাদ! 💙`,
};

/** Per-company follow-up templates, falling back to the Bangla defaults. */
export async function getCartFollowUpSettings(companyId) {
  try {
    const c = await Company.findById(companyId).select('cartFollowUpSettings');
    const stored =
      c?.cartFollowUpSettings?.toObject?.() || c?.cartFollowUpSettings || {};
    // An empty string is a real "cleared" value, so only fall back on
    // genuinely absent keys.
    const out = { ...DEFAULT_CART_FOLLOWUP_SETTINGS };
    for (const [k, val] of Object.entries(stored)) {
      if (val !== undefined && val !== null && val !== '') out[k] = val;
    }
    return out;
  } catch {
    return { ...DEFAULT_CART_FOLLOWUP_SETTINGS };
  }
}

/** Render the cart's lines as an HTML table (email) — never a bare list. */
function cartItemsHtml(cart) {
  const lines = cart.lines || [];
  if (!lines.length) return '';
  const rows = lines
    .map(
      (l) => `  <tr>
    <td style="font-family:'Noto Sans Bengali',Arial,sans-serif;font-size:14px;line-height:1.6;color:#4a4a4a;padding:6px 0;border-bottom:1px solid #eeeeee;">${escapeHtml(l.name || '')}${
      l.variantLabel ? ` <span style="color:#8a8a8a;">(${escapeHtml(l.variantLabel)})</span>` : ''
    }</td>
    <td align="right" style="font-family:'Poppins',Arial,sans-serif;font-size:14px;color:#121212;padding:6px 0;border-bottom:1px solid #eeeeee;white-space:nowrap;">${l.quantity || 1} × ${fmtBDT(l.price || 0)}</td>
  </tr>`,
    )
    .join('\n');
  return `<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">\n${rows}\n</table>`;
}

/** Same lines as plain text, for WhatsApp. */
function cartItemsText(cart) {
  return (cart.lines || [])
    .map((l) => `• ${l.name || ''}${l.variantLabel ? ` (${l.variantLabel})` : ''} — ${l.quantity || 1} × ${fmtBDT(l.price || 0)}`)
    .join('\n');
}

/**
 * Variables available in both follow-up templates.
 *
 * Deliberately a small, self-contained set rather than the full
 * buildTemplateVars bag: a cart has no order, and half of those
 * variables would render as literal {{...}} text (renderTemplate leaves
 * unknown keys untouched), which would land in a real customer's inbox.
 */
export function buildCartFollowUpVars(company, cart, customer) {
  const storeUrl = companyPublicUrl(company) || '';
  const firstName =
    customer?.firstName ||
    (cart.identity?.fullName || '').trim().split(/\s+/)[0] ||
    '';
  const social = company.storefrontSocial || {};

  return {
    // Empty-safe: renderTemplate has no conditionals, so a missing name
    // must degrade to a neutral word rather than leaving "প্রিয় ,".
    customerFirstName: firstName || 'গ্রাহক',
    customerFullName: customer
      ? `${customer.firstName || ''} ${customer.lastName || ''}`.trim()
      : cart.identity?.fullName || '',
    customerPhone: customer?.phone || cart.identity?.phone || '',
    customerEmail: customer?.email || cart.identity?.email || '',

    cartTotal: fmtBDT(cart.subtotal || 0),
    cartValue: cart.subtotal || 0,
    cartCount: (cart.lines || []).length,
    cartItemsHtml: cartItemsHtml(cart),
    cartItemsText: cartItemsText(cart),
    cartUrl: storeUrl ? `${storeUrl}/cart?c=${cart._id}` : '',
    checkoutUrl: storeUrl ? `${storeUrl}/checkout` : '',

    storeName: company.name || '',
    storeUrl,
    storePhone:
      company.storefrontContactPhone || company.storePhone || '',
    storeEmail:
      company.storefrontContactEmail || company.emailFromAddress || '',
    whatsappUrl: social.whatsapp || '',
    currentYear: new Date().getFullYear(),
  };
}

/**
 * The subject/body the email follow-up should actually use.
 *
 * A saved EmailTemplate wins when one is selected, so a merchant can
 * design the email in the Email Templates editor (with preview and test
 * send) instead of pasting HTML into the Carts drawer. Falls back to the
 * inline copy if the template was deleted — otherwise removing a
 * template would silently break the follow-up button.
 */
export async function resolveFollowUpEmail(settings) {
  if (settings.emailTemplateId) {
    const tpl = await EmailTemplate.findById(settings.emailTemplateId)
      .select('subject body name')
      .lean()
      .catch(() => null);
    if (tpl?.body) {
      return { subject: tpl.subject || settings.emailSubject, body: tpl.body, source: tpl.name };
    }
  }
  return { subject: settings.emailSubject, body: settings.emailBody, source: 'inline' };
}

/** Render one channel. Returns { subject, body } for email; { text } for whatsapp. */
export function renderCartFollowUp(settings, vars, channel) {
  if (channel === 'whatsapp') {
    const { html } = renderTemplate(
      { subject: '', body: settings.whatsappMessage || '' },
      vars,
    );
    return { text: html };
  }
  return renderTemplate(
    { subject: settings.emailSubject || '', body: settings.emailBody || '' },
    vars,
  );
}

/**
 * wa.me deep link. The number must be digits-only with country code and
 * NO leading '+', which is why this cannot just use the stored E.164
 * string verbatim.
 */
export function whatsappDeepLink(phone, text) {
  const e164 = normaliseE164(phone, 'BD') || String(phone || '');
  const digits = e164.replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text || '')}`;
}

export { CART_URL_NOTE };
