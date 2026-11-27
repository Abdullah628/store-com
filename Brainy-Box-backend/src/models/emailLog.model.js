import mongoose from 'mongoose';

// Append-only log of every email the portal attempts to send. Persists on
// failure too so the operator can see why a delivery didn't go out.
const emailLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    to: { type: [String], default: [] },
    cc: { type: [String], default: [] },
    bcc: { type: [String], default: [] },
    fromAddress: { type: String, default: '' },
    fromName: { type: String, default: '' },
    // The extra sender this went out from; null = the store's main email.
    // Lets a resend go out from the same address.
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailSender',
      default: null,
    },
    subject: { type: String, default: '' },
    bodyPreview: { type: String, default: '' }, // first ~200 chars of the rendered body
    // Full rendered HTML — kept so the operator can re-view or resend the
    // exact email that went out. Capped at ~256KB to prevent runaway log
    // bloat on large templates; emails that exceed this still send fine,
    // we just truncate the stored copy.
    bodyHtml: { type: String, default: '' },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailTemplate',
      default: null,
    },
    templateKind: { type: String, default: 'custom' },
    status: {
      type: String,
      // 'suppressed' = not sent because every recipient was blacklisted.
      enum: ['sent', 'failed', 'queued', 'suppressed'],
      default: 'sent',
      index: true,
    },
    error: { type: String, default: '' },
    messageId: { type: String, default: '' }, // SMTP id from nodemailer
    triggeredBy: { type: String, default: 'manual' }, // 'manual' | 'order_status' | 'cron' …
    triggeredById: {
      // Reference to the resource that caused the send (e.g. order id)
      type: String,
      default: '',
    },
    sentBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

emailLogSchema.index({ companyId: 1, createdAt: -1 });

emailLogSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const EmailLog = mongoose.model('EmailLog', emailLogSchema);
