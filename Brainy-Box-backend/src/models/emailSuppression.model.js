import mongoose from 'mongoose';

// Per-company email suppression list. Two lists in one collection:
//   · blacklist — never send to this address (auto on hard bounce, or
//     added manually by an admin).
//   · whitelist — always send, even if it would otherwise be blacklisted.
//     Whitelist wins over blacklist so an admin can force-allow an
//     address that keeps getting auto-suppressed.
//
// Checked in email.service.sendEmail() before every send, so it covers
// automation, manual compose, test sends, and resends alike.

const emailSuppressionSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // Always stored lowercased + trimmed so lookups are exact.
    email: { type: String, required: true, lowercase: true, trim: true },
    list: {
      type: String,
      enum: ['blacklist', 'whitelist'],
      default: 'blacklist',
      index: true,
    },
    // 'auto' — added by a hard bounce; 'manual' — added by an admin.
    source: { type: String, enum: ['auto', 'manual'], default: 'manual' },
    reason: { type: String, default: '' },
    // The last hard SMTP error that caused/triggered the suppression.
    lastError: { type: String, default: '' },
    // How many times this address has hard-failed (recipient-fault only).
    failCount: { type: Number, default: 0 },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

// One entry per (company, email). The send-gate + admin upserts rely on
// this being unique so blacklist/whitelist is a single toggle per address.
emailSuppressionSchema.index({ companyId: 1, email: 1 }, { unique: true });

emailSuppressionSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const EmailSuppression = mongoose.model(
  'EmailSuppression',
  emailSuppressionSchema,
);
