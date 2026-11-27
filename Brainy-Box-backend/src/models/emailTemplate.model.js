import mongoose from 'mongoose';

// `kind` is a short slug used for auto-trigger lookups. The system-email
// dispatcher (services/systemEmail.service.js) picks the template whose
// kind matches the firing event AND whose `autoTrigger` flag is on.
// 'custom' is the catch-all for ad-hoc / promotional templates that
// aren't auto-fired.
//
// Order-* kinds map to order-lifecycle events:
//   order_placed         — order created (via portal or WC); customer email
//   internal_order_alert — same trigger as order_placed but sent to the
//                          operator's internal staff inbox with customer
//                          enrichment (segment, repeat-buyer flag, etc.)
//   order_processing     — WC status flipped to processing
//   order_shipped        — Pathao consignment created
//   order_delivered      — Pathao reported Delivered / Partial Delivery
//   order_completed      — WC status flipped to completed
//   order_cancelled      — WC status flipped to cancelled / failed
//   order_refunded       — WC status flipped to refunded
//
// User-account kinds map to admin actions on users:
//   user_invited     — admin created a new user (includes temp password)
//   password_reset   — admin reset somebody's password (includes new password)
const KINDS = [
  'custom',
  'order_placed',
  'internal_order_alert',
  'order_processing',
  'order_shipped',
  'order_delivered',
  'order_completed',
  'order_cancelled',
  'order_refunded',
  'user_invited',
  'password_reset',
  'birthday',
  'eid',
  'new_year',
  'promotional',
];

// Subset that the system-email dispatcher recognises. Promotional / holiday
// kinds aren't auto-triggered by the system — they're for manual campaigns.
// internal_order_alert IS auto-fired on every new order (analog of
// order_placed but to the operator inbox), so it lives here.
const SYSTEM_TRIGGER_KINDS = [
  'order_placed',
  'internal_order_alert',
  'order_processing',
  'order_shipped',
  'order_delivered',
  'order_completed',
  'order_cancelled',
  'order_refunded',
  'user_invited',
  'password_reset',
];

const CHANNELS = ['email', 'whatsapp', 'facebook', 'sms'];

const emailTemplateSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    // `kind` is a free-form slug now — the legal values are owned by
    // the per-company EmailTemplateKind collection (see
    // emailTemplateKind.model.js). We keep the field lower-cased and
    // trimmed for hygiene but no longer enum-validate at the schema
    // layer; the controller checks that the slug exists for the
    // active company before insert / update.
    kind: {
      type: String,
      default: 'custom',
      lowercase: true,
      trim: true,
      index: true,
    },
    // Channel decides how the template is rendered + delivered. Existing
    // templates default to 'email' so legacy rows stay valid.
    channel: {
      type: String,
      enum: CHANNELS,
      default: 'email',
      index: true,
    },
    subject: { type: String, default: '', trim: true }, // empty for whatsapp/fb
    body: { type: String, required: true }, // HTML for email, plain for others
    isActive: { type: Boolean, default: true },
    // When true AND the kind is a system-trigger kind, the dispatcher
    // auto-sends this template the moment its event fires (no Automation
    // rule needed). When false the template only fires through manual
    // compose / explicit Automation actions.
    autoTrigger: { type: Boolean, default: false },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

emailTemplateSchema.index({ companyId: 1, kind: 1 });

emailTemplateSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const EmailTemplate = mongoose.model(
  'EmailTemplate',
  emailTemplateSchema,
);

export const EMAIL_TEMPLATE_KINDS = KINDS;
export const EMAIL_TEMPLATE_CHANNELS = CHANNELS;
export const EMAIL_SYSTEM_TRIGGER_KINDS = SYSTEM_TRIGGER_KINDS;
