// Default copy for every (kind × channel) combo. Polished HTML emails with
// the company logo at the top, a coloured hero ribbon, an itemised
// order-items table (for order templates), and a tidy branded footer.
// WhatsApp / Facebook keep plain-text copy with the same merge vars.
//
// All merge tokens use the `{{var}}` substitution handled by
// services/email.service.js#renderTemplate. The automation engine fills
// these from buildVars(): companyName, companyLogo, companyStoreUrl,
// orderItems (a pre-rendered HTML table), customerFirstName, etc.

// One shared visual shell. Each kind passes its own accent color so the
// hero ribbon stays distinct (green for completed, amber for shipped,
// rose for cancelled, etc).
function emailShell({ accent = '#10b981', preheader = '', title, intro, body, cta }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#0f172a">
  <!-- Preheader for inbox preview -->
  <div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#f1f5f9;opacity:0">
    ${preheader}
  </div>

  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f1f5f9">
    <tr>
      <td align="center" style="padding:32px 16px">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,0.06)">

          <!-- Header — uses the company's uploaded logo. Renders the
               company name as a wordmark when no logo is on file. -->
          <tr>
            <td style="padding:24px 32px 8px;text-align:center;border-bottom:1px solid #f1f5f9">
              {{companyHeader}}
            </td>
          </tr>

          <!-- Accent ribbon -->
          <tr>
            <td style="background:${accent};height:4px;line-height:4px;font-size:0">&nbsp;</td>
          </tr>

          <!-- Hero / title -->
          <tr>
            <td style="padding:32px 32px 0">
              <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;color:#0f172a;line-height:1.25">
                ${title}
              </h1>
              ${intro ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#475569">${intro}</p>` : ''}
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:8px 32px 24px;font-size:15px;line-height:1.6;color:#0f172a">
              ${body}
            </td>
          </tr>

          ${
            cta
              ? `<tr>
                  <td style="padding:0 32px 32px" align="center">
                    <a href="${cta.href}" style="display:inline-block;padding:12px 24px;background:${accent};color:#ffffff;text-decoration:none;border-radius:10px;font-size:14px;font-weight:600">
                      ${cta.label}
                    </a>
                  </td>
                </tr>`
              : ''
          }

          <!-- Footer -->
          <tr>
            <td style="padding:24px 32px;background:#0f172a;color:#cbd5e1;font-size:12px;line-height:1.6;text-align:center">
              <div style="font-weight:600;color:#ffffff;margin-bottom:4px">{{companyName}}</div>
              <div style="opacity:.75">
                Questions? Reply to this email or visit
                <a href="{{companyStoreUrl}}" style="color:#cbd5e1;text-decoration:underline">our store</a>.
              </div>
              <div style="margin-top:12px;opacity:.55">
                © {{currentYear}} {{companyName}} · All rights reserved.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// One entry per kind. Each defines a label, the email shell config, and
// the whatsapp / facebook copy.
const DEFAULTS = {
  // Bengali "order confirmed" — what the customer receives the moment a
  // new WooCommerce order is detected. customerOrderConfirmation.service
  // reads THIS template's body from the DB and renders it with order vars,
  // so the operator can rewrite the message text without touching code.
  // The invoice PDF is attached automatically regardless of the body.
  order_placed: {
    label: 'Order confirmed (customer)',
    email: {
      subject: '✅ অর্ডার নিশ্চিত · #{{orderNumber}} · {{companyName}}',
      body: emailShell({
        accent: '#10b981',
        preheader: 'আপনার অর্ডারটি সফলভাবে গ্রহণ করা হয়েছে',
        title: 'আপনার অর্ডারটি গ্রহণ করা হয়েছে! ✅',
        intro:
          'ধন্যবাদ <strong>{{customerFirstName}}</strong> — <strong>{{companyName}}</strong>-এ অর্ডার করার জন্য। আমাদের টিম শীঘ্রই আপনার সাথে যোগাযোগ করবে।',
        body: `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background:#f8fafc;border-radius:10px;margin:8px 0 16px">
            <tr>
              <td style="padding:10px 14px;font-size:13px">
                <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#64748b">অর্ডার নম্বর</div>
                <div style="font-size:15px;font-weight:700;color:#0f172a;margin-top:2px">#{{orderNumber}}</div>
              </td>
              <td style="padding:10px 14px;font-size:13px;border-left:1px solid #e2e8f0">
                <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#64748b">তারিখ</div>
                <div style="font-size:13px;color:#0f172a;margin-top:2px">{{orderDate}}</div>
              </td>
            </tr>
          </table>

          {{orderItems}}

          <p style="margin:24px 0 6px;font-weight:600;color:#0f172a">পরবর্তী ধাপ</p>
          <p style="margin:0;color:#475569;line-height:1.7">
            ১. আমাদের টিম শীঘ্রই আপনার অর্ডার নিশ্চিত করতে ফোনে যোগাযোগ করবে।<br>
            ২. পণ্য প্রস্তুত হওয়ার পর কুরিয়ারে পাঠিয়ে দেওয়া হবে।<br>
            ৩. ডেলিভারির সময় পণ্য বুঝে নিয়ে পেমেন্ট সম্পন্ন করুন।
          </p>

          <p style="margin:24px 0 0;padding:12px 14px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;color:#065f46;font-size:13px;line-height:1.6">
            📄 আপনার ইনভয়েস PDF আকারে এই ইমেইলের সাথে সংযুক্ত আছে — ডাউনলোড করে রেখে দিন।
          </p>`,
      }),
    },
    whatsapp: `ধন্যবাদ {{customerFirstName}}! আপনার অর্ডার #{{orderNumber}} ({{orderTotal}}) গ্রহণ করা হয়েছে। শীঘ্রই যোগাযোগ করব। — {{companyFromName}}`,
    facebook: `অর্ডার নিশ্চিত! {{customerFirstName}}, আপনার অর্ডার #{{orderNumber}} গ্রহণ করা হয়েছে।`,
  },

  order_processing: {
    label: 'Order received / processing',
    email: {
      subject: '🎁 We got your order #{{orderNumber}}',
      body: emailShell({
        accent: '#0ea5e9',
        preheader: 'Thanks {{customerFirstName}} — your order is being prepared.',
        title: 'Thanks for your order, {{customerFirstName}}!',
        intro:
          "We received your order and the team is packing it up now. Here's what's coming your way:",
        body: `{{orderItems}}
          <p style="margin:16px 0 4px;font-weight:600;color:#0f172a">Shipping to</p>
          <p style="margin:0;color:#475569">{{shippingName}}<br/>{{shippingAddress}}</p>
          <p style="margin:24px 0 0;color:#475569">We'll send another email the moment it ships.</p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Visit our store' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, we got your order #{{orderNumber}} ({{orderTotal}}). We're packing it now and will let you know when it ships. — {{companyFromName}}`,
    facebook: `Hi {{customerFirstName}}, your order #{{orderNumber}} is being prepared. We'll update you when it's on the way!`,
  },

  order_completed: {
    label: 'Order completed / delivered',
    email: {
      subject: '✨ Order #{{orderNumber}} has been delivered',
      body: emailShell({
        accent: '#10b981',
        preheader: 'Your order #{{orderNumber}} has arrived. We hope you love it!',
        title: 'Your order is here! 🎉',
        intro:
          'Order <strong>#{{orderNumber}}</strong> was delivered on {{orderDate}}. We hope you love everything!',
        body: `{{orderItems}}
          <p style="margin:24px 0 4px;font-weight:600;color:#0f172a">A small favour</p>
          <p style="margin:0;color:#475569">
            If you enjoyed your purchase, a quick review would mean the world to us. And if anything is off — reply to this email and we'll make it right.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Shop again' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, your order #{{orderNumber}} has been delivered. Hope you love it! Reply here if anything is off. — {{companyFromName}}`,
    facebook: `{{customerFirstName}}, order #{{orderNumber}} has been delivered. Thanks for shopping with us!`,
  },

  order_shipped: {
    label: 'Order shipped',
    email: {
      subject: '🚚 Your order #{{orderNumber}} is on the way',
      body: emailShell({
        accent: '#f59e0b',
        preheader: 'Good news — your parcel has just shipped.',
        title: 'On the way to you!',
        intro:
          'Great news, <strong>{{customerFirstName}}</strong> — your order is now with the courier and will be delivered soon.',
        body: `{{orderItems}}
          <p style="margin:16px 0 4px;font-weight:600;color:#0f172a">Delivering to</p>
          <p style="margin:0;color:#475569">{{shippingName}}<br/>{{shippingAddress}}</p>
          <p style="margin:24px 0 0;color:#475569">We'll send another email the moment it arrives at your door.</p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Track on our store' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, your order #{{orderNumber}} has been picked up by the courier and is on the way. We'll let you know when it arrives. — {{companyFromName}}`,
    facebook: `Good news {{customerFirstName}} — order #{{orderNumber}} just shipped!`,
  },

  order_cancelled: {
    label: 'Order cancelled',
    email: {
      subject: 'Order #{{orderNumber}} was cancelled',
      body: emailShell({
        accent: '#ef4444',
        preheader: 'Your order #{{orderNumber}} has been cancelled.',
        title: 'Your order was cancelled',
        intro:
          'Hi <strong>{{customerFirstName}}</strong>, we wanted to let you know that order <strong>#{{orderNumber}}</strong> has been cancelled.',
        body: `{{orderItems}}
          <p style="margin:24px 0 0;color:#475569">
            If this wasn't expected — just reply to this email and we'll look into it right away.
            Any payment will be refunded according to our refund policy.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Browse our store' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, order #{{orderNumber}} was cancelled. Reply here if this wasn't expected. — {{companyFromName}}`,
    facebook: `{{customerFirstName}}, order #{{orderNumber}} has been cancelled. Let us know if you have any questions.`,
  },

  // Pathao reported "Delivered" / "Partial Delivery". Fires on the
  // delivery event itself (often a few hours before WC's status is
  // flipped to `completed` by the status-sync job).
  order_delivered: {
    label: 'Order delivered',
    email: {
      subject: '📦 Order #{{orderNumber}} just arrived',
      body: emailShell({
        accent: '#22c55e',
        preheader: 'Your parcel has been delivered. We hope you love it!',
        title: 'Just delivered! 📦',
        intro:
          'Great news, <strong>{{customerFirstName}}</strong> — the courier just confirmed your order <strong>#{{orderNumber}}</strong> has been delivered.',
        body: `{{orderItems}}
          <p style="margin:16px 0 4px;font-weight:600;color:#0f172a">A small favour</p>
          <p style="margin:0;color:#475569">
            If you enjoyed your purchase, a quick reply would mean the world. And if anything is off — let us know and we'll make it right.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Shop again' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, the courier just confirmed your order #{{orderNumber}} has been delivered. Hope you love it! Reply if anything is off. — {{companyFromName}}`,
    facebook: `{{customerFirstName}}, order #{{orderNumber}} just arrived. Thanks for choosing us!`,
  },

  order_refunded: {
    label: 'Order refunded',
    email: {
      subject: '💸 Refund processed for order #{{orderNumber}}',
      body: emailShell({
        accent: '#8b5cf6',
        preheader: 'Your refund is on its way to your account.',
        title: 'Refund processed',
        intro:
          'We have processed a refund for order <strong>#{{orderNumber}}</strong>. Depending on your payment method, it may take a few business days to appear in your account.',
        body: `{{orderItems}}
          <p style="margin:24px 0 0;color:#475569">
            If you don't see the refund within 7 business days, reply to this email and we'll chase it up.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Continue shopping' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, the refund for order #{{orderNumber}} ({{orderTotal}}) has been processed. Allow a few days for it to land in your account. — {{companyFromName}}`,
    facebook: `{{customerFirstName}}, refund for #{{orderNumber}} is on its way.`,
  },

  birthday: {
    label: 'Customer / child birthday',
    email: {
      subject: '🎂 Happy birthday, {{childName}}!',
      body: emailShell({
        accent: '#ec4899',
        preheader: "It's {{childName}}'s big day today!",
        title: 'Happy birthday, {{childName}}! 🎂',
        intro:
          "Wishing you a day filled with cake, laughter, and presents — from all of us at <strong>{{companyName}}</strong>.",
        body: `<p style="margin:0 0 12px;color:#475569">
            We've got something special waiting for the birthday star — stop by the store this week to find out what.
          </p>
          <p style="margin:0;color:#475569">Big hugs to {{customerFirstName}} and the whole family!</p>`,
        cta: { href: '{{companyStoreUrl}}', label: '🎁 Claim your birthday treat' },
      }),
    },
    whatsapp: `🎂 Happy birthday {{childName}}! Wishing you a wonderful day from all of us at {{companyFromName}}. We've got a little birthday surprise waiting for you in store!`,
    facebook: `🎂 Happy birthday {{childName}}! Have an amazing day from {{companyFromName}}.`,
  },

  eid: {
    label: 'Eid greeting',
    email: {
      subject: '🌙 Eid Mubarak from {{companyFromName}}',
      body: emailShell({
        accent: '#16a34a',
        preheader: 'Eid Mubarak to you and your family!',
        title: 'Eid Mubarak! 🌙',
        intro:
          'Wishing you and your loved ones a joyful Eid filled with peace, blessings, and happiness.',
        body: `<p style="margin:0 0 12px;color:#475569">
            From our family to yours — may this Eid bring you everything your heart desires.
          </p>
          <p style="margin:0;color:#475569">— The team at {{companyFromName}}</p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Shop Eid collection' },
      }),
    },
    whatsapp: `Eid Mubarak {{customerFirstName}}! 🌙 May your day be filled with joy and blessings. — {{companyFromName}}`,
    facebook: `🌙 Eid Mubarak to {{customerFirstName}} and family from {{companyFromName}}!`,
  },

  new_year: {
    label: 'New Year greeting',
    email: {
      subject: '🎉 Happy New Year, {{customerFirstName}}!',
      body: emailShell({
        accent: '#0ea5e9',
        preheader: 'Wishing you a brilliant year ahead.',
        title: 'Happy New Year, {{customerFirstName}}! 🎉',
        intro:
          'A new year, a fresh start, and lots of good things ahead — that\'s our wish for you in {{currentYear}}.',
        body: `<p style="margin:0 0 12px;color:#475569">
            Thanks for being part of our story this past year. We can't wait to see what we'll do together next.
          </p>
          <p style="margin:0;color:#475569">— Everyone at {{companyFromName}}</p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Start the year with us' },
      }),
    },
    whatsapp: `Happy New Year {{customerFirstName}}! 🎉 Wishing you a wonderful year ahead. — {{companyFromName}}`,
    facebook: `🎉 Happy New Year {{customerFirstName}} from {{companyFromName}}!`,
  },

  promotional: {
    label: 'Promotional / sale',
    email: {
      subject: '✨ {{customerFirstName}}, a little something for you',
      body: emailShell({
        accent: '#f97316',
        preheader: 'A special offer just for you — inside.',
        title: 'A treat just for you',
        intro:
          "We've got a special offer running this week and wanted to make sure you didn't miss it. Hand-picked for you, <strong>{{customerFirstName}}</strong>.",
        body: `<p style="margin:0 0 12px;color:#475569">
            Pop into the store before it's gone — these deals don't stick around long.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Shop the sale' },
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, we've got a special offer for you this week at {{companyFromName}} — drop by before it's gone!`,
    facebook: `{{customerFirstName}}, a special offer is waiting for you at {{companyFromName}} — don't miss out!`,
  },

  // Internal "new order received" alert sent to the operator's staff
  // inbox (configured per company via `company.internalOrderAlertEmail`).
  // Renders a rich summary of the order with customer enrichment baked
  // in via pre-rendered HTML blocks:
  //   · {{customerEnrichment}} — segment badge + repeat-buyer pill +
  //                              star rating + lifetime stats
  //   · {{billingAddressHtml}}, {{shippingAddressHtml}} — multi-line
  //   · {{orderItemsTable}}  — full items table with images, qty, totals
  //   · {{totalsBlock}}      — subtotal / discount / shipping / total
  // These rich vars are populated by internalOrderAlert.service so the
  // operator can rewrite the surrounding copy without breaking layout.
  internal_order_alert: {
    label: 'Internal "new order" alert (staff)',
    email: {
      subject: '🛒 New order #{{orderNumber}} · {{orderTotal}} · {{customerName}}',
      body: `<!doctype html>
<html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Inter,system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
<table cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f1f5f9;padding:24px 0;">
<tr><td align="center">
  <table cellpadding="0" cellspacing="0" border="0" style="max-width:640px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">

    <tr><td style="padding:20px 22px;background:linear-gradient(135deg,#10b981,#14b8a6);color:#ffffff;">
      {{companyLogoImg}}
      <div style="font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;opacity:0.85;">{{companyName}} · new order</div>
      <table cellpadding="0" cellspacing="0" border="0" style="width:100%;margin-top:6px;">
        <tr>
          <td style="vertical-align:bottom;">
            <div style="font-size:22px;font-weight:800;">Order #{{orderNumber}}</div>
            <div style="font-size:12px;opacity:0.9;margin-top:4px;">{{orderDateTime}}</div>
          </td>
          <td align="right" style="vertical-align:bottom;">
            <div style="font-size:10px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;opacity:0.85;">Order total</div>
            <div style="font-size:24px;font-weight:800;line-height:1.1;">{{orderTotal}}</div>
          </td>
        </tr>
      </table>
      <a href="{{orderAdminUrl}}" style="display:inline-block;margin-top:14px;background:#ffffff;color:#0f766e;font-size:13px;font-weight:700;text-decoration:none;padding:9px 16px;border-radius:8px;">View order in portal &rarr;</a>
    </td></tr>

    <tr><td style="padding:18px 22px 8px;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">Items</div>
      {{orderItemsTable}}
    </td></tr>

    <tr><td style="padding:4px 22px 18px;">
      {{totalsBlock}}
      <div style="text-align:right;padding-top:4px;font-size:12px;color:#64748b;">
        Payment: <strong style="color:#0f172a;">{{paymentMethod}}</strong>
        {{customerNoteHtml}}
      </div>
    </td></tr>

    <tr><td style="padding:16px 22px;border-top:1px solid #e2e8f0;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;margin-bottom:8px;">Customer</div>
      <table cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <tr><td style="padding:14px 16px;">
          <div style="font-size:15px;font-weight:700;color:#0f172a;">{{customerName}}</div>
          <div style="font-size:13px;color:#475569;margin-top:2px;">{{customerContactLine}}</div>
          {{customerActions}}
          {{customerEnrichment}}
        </td></tr>
      </table>
    </td></tr>

    <tr><td style="padding:0 22px 18px;">
      <table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="vertical-align:top;width:50%;padding-right:8px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;">Billing</div>
            <div style="font-size:12px;line-height:1.5;color:#334155;margin-top:4px;">{{billingAddressHtml}}</div>
          </td>
          <td style="vertical-align:top;width:50%;padding-left:8px;">
            <div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#64748b;">Shipping</div>
            <div style="font-size:12px;line-height:1.5;color:#334155;margin-top:4px;">{{shippingAddressHtml}}</div>
          </td>
        </tr>
      </table>
    </td></tr>

    <tr><td style="padding:14px 22px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;text-align:center;">
      Auto-generated by {{companyName}} when a new order arrives. &nbsp;·&nbsp;
      <a href="{{orderAdminUrl}}" style="color:#0ea5e9;text-decoration:none;font-weight:600;">Open in portal</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`,
    },
    // No WhatsApp / Facebook variants — internal alerts are email-only.
  },

  // Sent to a newly-invited user with their temporary password. The
  // admin sets the password manually when creating the account; this
  // email is the only place the user sees it before logging in.
  user_invited: {
    label: 'User invited (welcome + temp password)',
    email: {
      subject: 'Welcome to {{companyName}} — your account is ready',
      body: emailShell({
        accent: '#6366f1',
        preheader: 'Your {{companyName}} account is ready. Sign in details inside.',
        title: 'Welcome aboard, {{userName}}!',
        intro:
          '<strong>{{invitedByName}}</strong> added you to <strong>{{companyName}}</strong> as <strong>{{userRole}}</strong>. Here are your sign-in details.',
        body: `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background:#f8fafc;border-radius:10px;margin:8px 0 16px">
            <tr>
              <td style="padding:12px 14px;font-size:13px">
                <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#64748b">Email</div>
                <div style="font-size:14px;font-weight:600;color:#0f172a;margin-top:2px;font-family:'SFMono-Regular',Menlo,Consolas,monospace">{{userEmail}}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 14px;font-size:13px;border-top:1px solid #e2e8f0">
                <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#64748b">Temporary password</div>
                <div style="font-size:14px;font-weight:600;color:#0f172a;margin-top:2px;font-family:'SFMono-Regular',Menlo,Consolas,monospace">{{temporaryPassword}}</div>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 12px;color:#475569">
            Please change this password the moment you log in — it's intended to be used once and rotated immediately.
          </p>
          <p style="margin:0;color:#475569;font-size:13px">
            If you weren't expecting this email, you can safely ignore it.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Sign in to {{companyName}}' },
      }),
    },
    // No WhatsApp / Facebook variants — credentials must go via email.
  },

  // Sent when an admin resets a user's password from the user
  // management UI. Includes the plaintext new password — the user is
  // expected to rotate it on next login.
  password_reset: {
    label: 'Password reset (admin-initiated)',
    email: {
      subject: 'Your {{companyName}} password has been reset',
      body: emailShell({
        accent: '#f59e0b',
        preheader: 'Your password was just reset by an administrator.',
        title: 'Your password has been reset',
        intro:
          '<strong>{{resetByName}}</strong> just reset your <strong>{{companyName}}</strong> account password. Use the new one below to sign in.',
        body: `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;margin:8px 0 16px">
            <tr>
              <td style="padding:12px 14px;font-size:13px">
                <div style="font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#92400e">New password</div>
                <div style="font-size:15px;font-weight:700;color:#0f172a;margin-top:2px;font-family:'SFMono-Regular',Menlo,Consolas,monospace">{{newPassword}}</div>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 12px;color:#475569">
            Sign in with your existing email (<strong style="color:#0f172a">{{userEmail}}</strong>) and the password above. Please change it once you're in.
          </p>
          <p style="margin:0;color:#b91c1c;font-size:13px">
            If <strong>you didn't request this reset</strong>, contact your administrator immediately — your account may be compromised.
          </p>`,
        cta: { href: '{{companyStoreUrl}}', label: 'Sign in now' },
      }),
    },
    // No WhatsApp / Facebook variants — credentials must go via email.
  },

  custom: {
    label: 'Blank / custom',
    email: {
      subject: 'Hello {{customerFirstName}}',
      body: emailShell({
        accent: '#475569',
        preheader: 'A message from {{companyName}}',
        title: 'Hello, {{customerFirstName}}',
        intro: 'A short message from the team at <strong>{{companyName}}</strong>.',
        body: `<p style="margin:0;color:#475569">
            Write your message here. Available merge variables include
            <code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-size:12px">{{customerFirstName}}</code>,
            <code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-size:12px">{{orderNumber}}</code>,
            <code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-size:12px">{{orderItems}}</code>,
            <code style="background:#f1f5f9;padding:1px 4px;border-radius:3px;font-size:12px">{{companyLogo}}</code>.
          </p>`,
      }),
    },
    whatsapp: `Hi {{customerFirstName}}, write your message here. — {{companyFromName}}`,
    facebook: `Hi {{customerFirstName}}, write your message here.`,
  },
};

// Builds one set of (kind × channel) template definitions. Returns an
// array of `{ name, kind, channel, subject, body, isActive }` shapes ready
// to feed to EmailTemplate.create / bulkWrite.
export function defaultTemplateDefinitions() {
  const out = [];
  for (const [kind, def] of Object.entries(DEFAULTS)) {
    out.push({
      name: `${def.label} (email)`,
      kind,
      channel: 'email',
      subject: def.email.subject,
      body: def.email.body,
      isActive: true,
    });
    if (def.whatsapp) {
      out.push({
        name: `${def.label} (WhatsApp)`,
        kind,
        channel: 'whatsapp',
        subject: '',
        body: def.whatsapp,
        isActive: true,
      });
    }
    if (def.facebook) {
      out.push({
        name: `${def.label} (Facebook)`,
        kind,
        channel: 'facebook',
        subject: '',
        body: def.facebook,
        isActive: true,
      });
    }
  }
  return out;
}
