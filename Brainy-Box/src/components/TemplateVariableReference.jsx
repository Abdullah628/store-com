import { useState } from 'react';
import { Info, Copy, Check } from 'lucide-react';
import clsx from 'clsx';

// Single source of truth for the template-variable catalog the editor
// shows. Mirrors `backend/src/services/templateVars.js → buildTemplateVars`
// — when a new variable is added there, append it here so every editor
// surface (Automation flow builder, Email page, Compose) picks it up.
export const TEMPLATE_VARIABLES = [
  {
    group: 'Customer',
    note: 'Always populated. Pulled from the matched customer (lookup by recipient email / phone).',
    items: [
      ['customerName', 'Full name (first + last)'],
      ['customerFirstName', 'First name only'],
      ['customerLastName', 'Last name only'],
      ['customerPhone', 'Phone number'],
      ['customerEmail', 'Email address'],
      ['customerSegment', 'Bronze / Silver / Gold / Platinum'],
      ['customerStars', 'Star rating (0–5)'],
      ['totalOrders', 'Lifetime order count'],
      ['totalSpent', 'Lifetime spend (raw number, ৳)'],
    ],
  },
  {
    group: 'Order',
    note: 'Populated when an order is in scope (order_placed, order_completed, order_shipped, manual compose with order id).',
    items: [
      ['orderNumber', 'Order # the customer sees'],
      ['orderId', 'Internal order ID'],
      ['orderTotal', 'Total in ৳ (formatted)'],
      ['orderSubtotal', 'Items subtotal in ৳, before discount and delivery (formatted)'],
      ['orderDiscount', 'Coupon discount in ৳ (formatted; ৳ 0 when none)'],
      ['couponCode', 'Coupon code the customer used (blank when none)'],
      ['orderShipping', 'Delivery charge in ৳ (formatted; "ফ্রি" when free)'],
      ['orderMoneyBn', 'Full Bangla breakdown rows: সাবটোটাল · ছাড় · ডেলিভারি চার্জ · সর্বমোট'],
      ['orderStatus', 'WooCommerce status slug'],
      ['orderDate', 'Order date (locale-formatted)'],
      ['orderItems', 'HTML table of line items'],
      ['orderTimeline', '✨ Visual status tracker (Placed → Packed → On the Way → Delivered) — lights up to the current status'],
      ['shippingName', 'Recipient name on the parcel'],
      ['shippingAddress', 'Full shipping address (single line)'],
      ['trackingLink', 'Public order tracking link (same as the Orders page button; empty until a Pathao consignment exists)'],
    ],
  },
  {
    group: 'Gmail rich features (structured data)',
    note: 'Drop these in <head>. Invisible in the email; Gmail reads them to show its order / promo cards. Needs the sending domain to pass DKIM/DMARC.',
    items: [
      ['orderSchema', '✨ Gmail "order placed / Track parcel" card — fully dynamic (brand name, URL, logo, socials, order, status). Put in <head>.'],
      ['promoSchema', '✨ Gmail Promotions-tab annotation ("Shop now" + a deal card when promo fields are set). Put in <head>.'],
      ['orderStatusSchema', 'schema.org OrderStatus URL for the current status (used inside orderSchema).'],
      ['orderTotalRaw', 'Plain numeric total (e.g. 1450) — what JSON-LD needs.'],
      ['orderDateIso', 'ISO date (YYYY-MM-DD) — what JSON-LD needs.'],
    ],
  },
  {
    group: 'Marketing',
    note: 'Computed live from your sales. Great for promo / newsletter emails.',
    items: [
      ['topProducts', "This month's top 5 in-stock best-sellers as a product row (image, name, price, link)"],
    ],
  },
  {
    group: 'Brand / store (dynamic, any tenant)',
    note: 'Pulled from your storefront settings — use these instead of hard-coding your name / links.',
    items: [
      ['storeName', 'Your store / brand name'],
      ['storeUrl', 'Public storefront URL'],
      ['storePhone', 'Contact phone'],
      ['storeAddress', 'Store address'],
      ['storeEmail', 'Support email'],
      ['whatsappUrl', 'WhatsApp link'],
      ['socialFacebook', 'Facebook URL'],
      ['socialInstagram', 'Instagram URL'],
      ['socialYoutube', 'YouTube URL'],
      ['socialTiktok', 'TikTok URL'],
      ['socialLinkedin', 'LinkedIn URL'],
    ],
  },
  {
    group: 'Child',
    note: 'Populated when the automation trigger is child_birthday and the matching child is known.',
    items: [
      ['childName', "Child's name"],
      ['childGender', 'Male / Female / Other'],
      ['childDob', 'Date of birth (locale-formatted)'],
    ],
  },
  {
    group: 'Abandoned cart',
    note: 'Populated when the automation trigger is cart_abandoned. Use {{cartTotal}} for anything the customer reads — {{cartValue}} is the raw number.',
    items: [
      ['cartTotal', 'Cart subtotal, formatted for display (e.g. "৳ 1,850")'],
      ['cartValue', 'Cart subtotal as a raw number, for conditions/arithmetic'],
      ['hoursInactive', 'How many hours the cart has sat untouched'],
      ['cartId', 'Internal cart id — useful for building a deep link'],
    ],
  },
  {
    group: 'Coupon',
    note: 'Populated when a "Create coupon" action runs earlier in the same automation — not tied to any one trigger.',
    items: [
      ['couponCode', 'The issued coupon code (a fresh one-time code, or the shared code — depends on the coupon\'s own settings)'],
      ['discount', 'The discount amount alone, e.g. "10%" or "100৳" — pair it with your own wording, e.g. "{{discount}} ছাড়"'],
    ],
  },
  {
    group: 'Calendar event',
    note: 'Populated when the automation trigger is calendar_event (a picked holiday or custom date).',
    items: [
      ['eventName', 'Name of the matched date (e.g. "Eid-ul-Fitr")'],
      ['eventDate', 'Matched date in YYYY-MM-DD'],
    ],
  },
  {
    group: 'Lead time',
    note: 'Populated on any date-trigger fire (child_birthday or calendar_event). 0 = day-of, 7 = "fired 7 days before".',
    items: [
      ['daysUntilEvent', 'How many days BEFORE the event this fire was scheduled for'],
    ],
  },
  {
    group: 'Company / branding',
    note: 'Always populated from your company profile.',
    items: [
      ['companyName', "Your company's display name"],
      ['companyHeader', 'Pre-rendered HTML header (logo + wordmark)'],
      ['companyLogo', 'Logo URL (absolute)'],
      ['companyFavicon', 'Favicon URL (absolute)'],
      ['companyStoreUrl', 'WooCommerce store URL'],
      ['companyEmail', 'Reply-to / from address'],
      ['companyFromName', '"From" name on the email envelope'],
      ['currentYear', 'Current calendar year (e.g. 2026)'],
    ],
  },
];

// Total variable count — derived once so the toggle badge stays
// truthful when new variables get appended.
const VARIABLE_COUNT = TEMPLATE_VARIABLES.reduce(
  (s, g) => s + g.items.length,
  0,
);

/**
 * Collapsible, copy-to-clipboard list of every template variable the
 * backend's `buildTemplateVars()` exposes. Groups by source so the
 * operator knows which trigger a variable requires (e.g. `orderItems`
 * only makes sense when there's an order in scope).
 *
 * `defaultOpen` lets the parent decide whether the panel starts
 * expanded — handy on a brand-new template (no body yet) where the
 * operator needs to see the variables to know what to write.
 */
export default function TemplateVariableReference({ defaultOpen = false }) {
  const [copied, setCopied] = useState(null);
  const copy = async (key) => {
    const text = `{{${key}}}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1200);
    } catch {
      /* clipboard blocked — silent */
    }
  };
  return (
    <details
      open={defaultOpen}
      className="rounded-lg border border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-900/40"
    >
      <summary className="flex cursor-pointer select-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
        <span className="flex items-center gap-1.5">
          <Info size={12} className="text-sky-500" />
          Template variables
          <span className="rounded-full bg-sky-500/10 px-1.5 py-0 text-[10px] font-bold text-sky-600 dark:text-sky-300">
            {VARIABLE_COUNT}
          </span>
        </span>
        <span className="text-[10px] font-normal text-slate-500">
          click to copy
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-3 dark:border-slate-700">
        {TEMPLATE_VARIABLES.map((g) => (
          <div key={g.group}>
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              {g.group}
            </div>
            <p className="mt-0.5 text-[10px] italic text-slate-500">{g.note}</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {g.items.map(([key, desc]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => copy(key)}
                  title={desc}
                  className={clsx(
                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] transition',
                    copied === key
                      ? 'border-emerald-400 bg-emerald-50 text-emerald-700 dark:border-emerald-500/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
                  )}
                >
                  {copied === key ? (
                    <Check size={9} />
                  ) : (
                    <Copy size={9} className="opacity-60" />
                  )}
                  {`{{${key}}}`}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
