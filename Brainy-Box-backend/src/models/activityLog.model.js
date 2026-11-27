import mongoose from 'mongoose';

// Append-only audit trail. Captures who did what, when, against which
// resource. `actorId` is the user the action is *attributed to* (the
// impersonated user in impersonation flows). `impersonatedById` is the
// real user behind the action — null for normal sessions.
const activityLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      default: null,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorRole: { type: String, default: '' },
    actorEmail: { type: String, default: '' },
    impersonatedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    action: { type: String, required: true, index: true },
    method: { type: String, default: '' },
    path: { type: String, default: '' },
    targetType: { type: String, default: '' },
    targetId: { type: String, default: '' },
    statusCode: { type: Number, default: 0 },
    ip: { type: String, default: '' },
    userAgent: { type: String, default: '' },
    // Parsed device fingerprint — populated by the activity middleware
    // from the User-Agent header so the log page can render "Chrome on
    // Windows" without reparsing on every read.
    device: {
      browser: { type: String, default: '' },
      os: { type: String, default: '' },
      // 'desktop' | 'mobile' | 'tablet' | 'bot' | ''
      kind: { type: String, default: '' },
    },
    // IP → geo lookup result. Populated by the offline GeoLite2 service
    // in `services/geo.service.js`. Empty when the IP is private (LAN /
    // localhost) or unresolvable. Kept flat so the log page can search
    // by city/country without nesting into a sub-object.
    geo: {
      country: { type: String, default: '' },
      countryCode: { type: String, default: '' },
      region: { type: String, default: '' },
      city: { type: String, default: '' },
    },
    // Field-level diff for the curated audit models (PurchaseOrder,
    // CapitalEntry, EmailTemplate, Customer). Shape:
    //   { changedFields: ['amount', 'description'],
    //     before: { amount: 100, description: '…' },
    //     after:  { amount: 150, description: '…' },
    //     summary: 'amount: 100 → 150' }
    // Only set on update calls that went through `writeDiff()`. Null
    // for creates, deletes, and uncurated models.
    diff: {
      changedFields: { type: [String], default: undefined },
      before: { type: mongoose.Schema.Types.Mixed, default: null },
      after: { type: mongoose.Schema.Types.Mixed, default: null },
      summary: { type: String, default: '' },
    },
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

activityLogSchema.index({ actorId: 1, createdAt: -1 });
activityLogSchema.index({ companyId: 1, createdAt: -1 });

activityLogSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
