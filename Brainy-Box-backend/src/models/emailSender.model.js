import mongoose from 'mongoose';
import { encryptSecret, decryptSecret } from '../utils/crypto.js';

const cryptoSet = (v) => (v == null || v === '' ? '' : encryptSecret(v));

// An extra "send from" address a store can pick on an automation's
// send-email step. The main SMTP settings on Company stay the default for
// every other email, and for any step with no sender picked.
//
// smtpMode:
//   'own'  — logs in with this sender's own mailbox (the usual case: most
//            hosts reject a From address the login doesn't own).
//   'main' — reuses the store's main SMTP login and only changes the From
//            header, for servers that allow aliases (e.g. Gmail "send as").
const emailSenderSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    label: { type: String, default: '', trim: true, maxlength: 80 },
    fromName: { type: String, default: '', trim: true, maxlength: 120 },
    fromAddress: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    replyTo: { type: String, default: '', trim: true, maxlength: 254 },
    smtpMode: { type: String, enum: ['own', 'main'], default: 'own' },
    smtpHost: { type: String, default: '', trim: true },
    smtpPort: { type: Number, default: 587 },
    smtpSecure: { type: Boolean, default: false },
    smtpUser: { type: String, default: '', trim: true },
    smtpPassword: { type: String, default: '', set: cryptoSet },
  },
  { timestamps: true },
);

emailSenderSchema.methods.decryptCreds = function () {
  let smtpPassword = '';
  try {
    smtpPassword = decryptSecret(this.smtpPassword);
  } catch {
    smtpPassword = '';
  }
  return {
    smtpHost: this.smtpHost,
    smtpPort: this.smtpPort,
    smtpSecure: this.smtpSecure,
    smtpUser: this.smtpUser,
    smtpPassword,
  };
};

// Never expose the encrypted password — just whether one is set.
emailSenderSchema.methods.toJSON = function () {
  const o = this.toObject();
  return {
    id: o._id.toString(),
    label: o.label,
    fromName: o.fromName,
    fromAddress: o.fromAddress,
    replyTo: o.replyTo,
    smtpMode: o.smtpMode,
    smtpHost: o.smtpHost,
    smtpPort: o.smtpPort,
    smtpSecure: o.smtpSecure === true,
    smtpUser: o.smtpUser,
    smtpPasswordSet: !!o.smtpPassword,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
};

export const EmailSender = mongoose.model('EmailSender', emailSenderSchema);
