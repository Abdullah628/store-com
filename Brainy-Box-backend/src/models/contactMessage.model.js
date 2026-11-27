import mongoose from 'mongoose';

// Public-side contact submissions. One row per "Send Message" click on
// the storefront contact form. Per-tenant (companyId-scoped) so the
// merchant only sees messages addressed to their store.
//
// We track lifecycle state with `status` (new/read/archived) so the
// portal can group / filter the inbox without a separate read-receipts
// table. `respondedAt` is a free hook the portal can stamp when the
// merchant replies via Gmail / WhatsApp — we don't enforce a reply
// channel.
const contactMessageSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },

    // Form fields — required ones from the Figma plus optional phone /
    // order number / country to help the merchant triage.
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, maxlength: 200 },
    phone: { type: String, default: '', trim: true, maxlength: 40 },
    orderNumber: { type: String, default: '', trim: true, maxlength: 60 },
    country: { type: String, default: '', trim: true, maxlength: 8 },
    message: { type: String, required: true, trim: true, maxlength: 5000 },

    // Lifecycle.
    status: {
      type: String,
      enum: ['new', 'read', 'archived'],
      default: 'new',
      index: true,
    },
    respondedAt: { type: Date, default: null },

    // Lightweight provenance — useful for spam triage / IP rate limits.
    ipAddress: { type: String, default: '' },
    userAgent: { type: String, default: '', maxlength: 400 },
  },
  { timestamps: true },
);

contactMessageSchema.index({ companyId: 1, status: 1, createdAt: -1 });

export const ContactMessage =
  mongoose.models.ContactMessage ||
  mongoose.model('ContactMessage', contactMessageSchema);
