import mongoose from 'mongoose';

// Append-only log of every SMS / WhatsApp / Facebook / Instagram send
// attempt. Mirrors emailLog so the UI patterns line up.
const messageLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    channel: {
      type: String,
      enum: ['sms', 'whatsapp', 'facebook', 'instagram'],
      required: true,
      index: true,
    },
    // Channel-specific recipient identifier:
    //   sms       — E.164 phone number
    //   whatsapp  — E.164 phone number
    //   facebook  — Page-scoped user id (PSID)
    //   instagram — IG-scoped user id (IGSID)
    recipient: { type: String, default: '' },
    recipientName: { type: String, default: '' }, // snapshot
    body: { type: String, default: '' }, // capped at ~16KB by sender
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MessageTemplate',
      default: null,
    },
    templateKind: { type: String, default: 'custom' },
    status: {
      type: String,
      // 'scaffolded' = no provider configured; the call recorded but did not
      // hit a real gateway. Once a provider is wired, sends move through
      // queued → sent → delivered (delivered is provider-webhook driven).
      enum: ['scaffolded', 'queued', 'sent', 'delivered', 'failed'],
      default: 'sent',
      index: true,
    },
    error: { type: String, default: '' },
    providerMessageId: { type: String, default: '' }, // gateway-side id
    triggeredBy: { type: String, default: 'manual' }, // 'manual' | 'automation' | 'cron' …
    triggeredById: { type: String, default: '' },
    sentBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

messageLogSchema.index({ companyId: 1, createdAt: -1 });
messageLogSchema.index({ companyId: 1, channel: 1, createdAt: -1 });

messageLogSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const MessageLog = mongoose.model('MessageLog', messageLogSchema);
