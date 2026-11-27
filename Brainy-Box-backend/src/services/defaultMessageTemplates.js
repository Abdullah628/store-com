// Starter copy for every (kind × channel) combo across SMS, WhatsApp,
// Facebook Messenger and Instagram Direct. Plain text only — these are
// not email shells. Merge tokens (`{{var}}`) are resolved by
// messaging.service.js#renderMessageTemplate using the same vars bag
// the email module uses.

// Soft SMS budget so a single segment (~160 GSM-7 chars or 70 UCS-2) is
// realistic. Operators can rewrite per market; the defaults stay terse.
const DEFAULTS = {
  order_processing: {
    label: 'Order received / processing',
    sms: `Hi {{customerFirstName}}, we got your order #{{orderNumber}} ({{orderTotal}}). Packing now. -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, thanks for ordering from {{companyName}}! 📦 We received order #{{orderNumber}} ({{orderTotal}}) and are packing it now. We'll let you know as soon as it ships.`,
    facebook: `Hi {{customerFirstName}}, your order #{{orderNumber}} is being prepared. We'll update you when it's on the way!`,
    instagram: `Hi {{customerFirstName}} 👋 thanks for ordering from {{companyName}}! We're packing order #{{orderNumber}} now and will DM you when it ships.`,
  },
  order_completed: {
    label: 'Order completed / delivered',
    sms: `Hi {{customerFirstName}}, order #{{orderNumber}} is delivered. Hope you love it! -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, order #{{orderNumber}} has been delivered. Hope you love it! 💜 Reply here if anything is off — happy to help.`,
    facebook: `{{customerFirstName}}, order #{{orderNumber}} has been delivered. Thanks for shopping with us!`,
    instagram: `Hi {{customerFirstName}} ✨ order #{{orderNumber}} has been delivered. Tag us in your photos — we love seeing it!`,
  },
  order_shipped: {
    label: 'Order shipped',
    sms: `Hi {{customerFirstName}}, order #{{orderNumber}} just shipped. -{{companyName}}`,
    whatsapp: `📦 Hi {{customerFirstName}}, order #{{orderNumber}} just shipped! The courier has it now — we'll let you know when it arrives.`,
    facebook: `Good news {{customerFirstName}} — order #{{orderNumber}} just shipped! 🚚`,
    instagram: `🚚 {{customerFirstName}}, order #{{orderNumber}} has shipped. On its way to you!`,
  },
  order_cancelled: {
    label: 'Order cancelled',
    sms: `Hi {{customerFirstName}}, order #{{orderNumber}} was cancelled. Reply if unexpected. -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, order #{{orderNumber}} has been cancelled. Reply here if this wasn't expected and we'll sort it out.`,
    facebook: `{{customerFirstName}}, order #{{orderNumber}} has been cancelled. Let us know if you have questions.`,
    instagram: `Hi {{customerFirstName}}, your order #{{orderNumber}} has been cancelled. DM us if this wasn't expected.`,
  },
  order_refunded: {
    label: 'Order refunded',
    sms: `Hi {{customerFirstName}}, refund for #{{orderNumber}} ({{orderTotal}}) is on the way. -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, the refund for order #{{orderNumber}} ({{orderTotal}}) has been processed. Allow a few days to land in your account.`,
    facebook: `{{customerFirstName}}, refund for #{{orderNumber}} is on its way 💳`,
    instagram: `Hi {{customerFirstName}}, your refund for #{{orderNumber}} ({{orderTotal}}) is being processed.`,
  },
  birthday: {
    label: 'Customer / child birthday',
    sms: `Happy birthday {{childName}}! 🎂 Treat from {{companyName}}.`,
    whatsapp: `🎂 Happy birthday {{childName}}! Wishing you a wonderful day from all of us at {{companyName}}. We've got a little birthday surprise waiting for you in store.`,
    facebook: `🎂 Happy birthday {{childName}}! Have an amazing day from {{companyName}}.`,
    instagram: `🎂✨ Happy birthday {{childName}}! Drop by {{companyName}} — a little gift is waiting for you.`,
  },
  eid: {
    label: 'Eid greeting',
    sms: `Eid Mubarak {{customerFirstName}}! 🌙 -{{companyName}}`,
    whatsapp: `Eid Mubarak {{customerFirstName}}! 🌙 May your day be filled with joy and blessings. — {{companyName}}`,
    facebook: `🌙 Eid Mubarak to {{customerFirstName}} and family from {{companyName}}!`,
    instagram: `🌙 Eid Mubarak {{customerFirstName}}! Wishing you joy and blessings from {{companyName}}.`,
  },
  new_year: {
    label: 'New Year greeting',
    sms: `Happy New Year {{customerFirstName}}! 🎉 -{{companyName}}`,
    whatsapp: `Happy New Year {{customerFirstName}}! 🎉 Wishing you a wonderful year ahead. — {{companyName}}`,
    facebook: `🎉 Happy New Year {{customerFirstName}} from {{companyName}}!`,
    instagram: `🎉 Happy New Year {{customerFirstName}}! Big things ahead at {{companyName}} — stay tuned.`,
  },
  promotional: {
    label: 'Promotional / sale',
    sms: `{{customerFirstName}}, special offer at {{companyName}} this week! -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, we've got a special offer for you this week at {{companyName}} — drop by before it's gone! 🎁`,
    facebook: `{{customerFirstName}}, a special offer is waiting for you at {{companyName}} — don't miss out!`,
    instagram: `🎁 {{customerFirstName}}, swipe through our new drop at {{companyName}} — special prices this week only!`,
  },
  abandoned_cart: {
    label: 'Abandoned cart nudge',
    sms: `Hi {{customerFirstName}}, you left items in your cart at {{companyName}}. Finish here: {{companyStoreUrl}}`,
    whatsapp: `Hi {{customerFirstName}}, you left a few things in your cart at {{companyName}}. They're still waiting for you here: {{companyStoreUrl}}`,
    facebook: `{{customerFirstName}}, your cart is still waiting! Finish your order at {{companyStoreUrl}}.`,
    instagram: `Hi {{customerFirstName}} 🛒 your cart at {{companyName}} is waiting. Tap the link in our bio when you're ready.`,
  },
  review_request: {
    label: 'Review request',
    sms: `Hi {{customerFirstName}}, how was your order from {{companyName}}? A quick review would mean a lot. 🙏`,
    whatsapp: `Hi {{customerFirstName}}, hope you're loving your order from {{companyName}}! 🙏 A quick review would really help us out: {{companyStoreUrl}}`,
    facebook: `{{customerFirstName}}, would you mind leaving a quick review for {{companyName}}? It really helps!`,
    instagram: `Hi {{customerFirstName}}! ⭐ If you have a sec, a quick review for {{companyName}} would mean the world.`,
  },
  restock_alert: {
    label: 'Back in stock alert',
    sms: `Good news {{customerFirstName}}! {{productName}} is back in stock at {{companyName}}.`,
    whatsapp: `Good news {{customerFirstName}}! 🎉 {{productName}} is back in stock at {{companyName}} — grab it before it's gone.`,
    facebook: `{{customerFirstName}}, {{productName}} is back in stock at {{companyName}}!`,
    instagram: `🎉 {{customerFirstName}}, {{productName}} is back in stock at {{companyName}}. Don't sleep on it!`,
  },
  custom: {
    label: 'Blank / custom',
    sms: `Hi {{customerFirstName}}, write your message here. -{{companyName}}`,
    whatsapp: `Hi {{customerFirstName}}, write your message here. — {{companyName}}`,
    facebook: `Hi {{customerFirstName}}, write your message here.`,
    instagram: `Hi {{customerFirstName}}, write your message here.`,
  },
};

const CHANNEL_LABELS = {
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
};

/**
 * Returns `[{ name, kind, channel, body, isActive }]` ready for insertMany.
 * One row per (kind × channel) combo where defaults exist.
 */
export function defaultMessageTemplateDefinitions() {
  const out = [];
  for (const [kind, def] of Object.entries(DEFAULTS)) {
    for (const channel of ['sms', 'whatsapp', 'facebook', 'instagram']) {
      const body = def[channel];
      if (!body) continue;
      out.push({
        name: `${def.label} (${CHANNEL_LABELS[channel]})`,
        kind,
        channel,
        body,
        isActive: true,
      });
    }
  }
  return out;
}
