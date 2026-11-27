import mongoose from 'mongoose';

// Same `kind` slugs as EmailTemplate so the automation engine can resolve
// messaging templates by the same key it uses for email templates. SMS/
// WhatsApp/FB/IG bodies are plain text — no subject, no HTML.
const KINDS = [
  'custom',
  'order_processing',
  'order_completed',
  'order_shipped',
  'order_cancelled',
  'order_refunded',
  'birthday',
  'eid',
  'new_year',
  'promotional',
  'abandoned_cart',
  'review_request',
  'restock_alert',
];

const CHANNELS = ['sms', 'whatsapp', 'facebook', 'instagram'];

const messageTemplateSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: KINDS, default: 'custom', index: true },
    channel: {
      type: String,
      enum: CHANNELS,
      required: true,
      index: true,
    },
    body: { type: String, required: true }, // plain text with {{vars}}
    isActive: { type: Boolean, default: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

messageTemplateSchema.index({ companyId: 1, channel: 1, kind: 1 });

messageTemplateSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const MessageTemplate = mongoose.model(
  'MessageTemplate',
  messageTemplateSchema,
);

export const MESSAGE_TEMPLATE_KINDS = KINDS;
export const MESSAGE_TEMPLATE_CHANNELS = CHANNELS;
