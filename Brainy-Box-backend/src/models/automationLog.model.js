import mongoose from 'mongoose';

// One log per automation execution attempt for a single recipient. The
// composite unique index (automationId, idempotencyKey) stops duplicate
// runs when an event fires twice in quick succession (e.g. orderEventsJob's
// 5-minute poll re-scanning the same order inside its lookback window).
//
// customerId is deliberately NOT part of the uniqueness key even though
// every caller passes one alongside idempotencyKey. Every idempotencyKey
// value already fully encodes whatever the caller needs deduped on (order
// id, customer id + segment, customer id + tag, etc. — see the call sites
// in orderEventsJob.js, automation.service.js, etc.), so re-including
// customerId here is pure redundancy — and a dangerous one: if
// findCustomerForOrder() ever resolves a DIFFERENT (e.g. duplicate) Customer
// document for the same phone across two calls, the old 3-field index let
// the same order_placed automation fire — and re-send its email — every
// single time, since (automationId, customerId, key) looked "new" each
// time even though the order itself hadn't changed. See
// backend/src/scripts/dedupeAutomationLogs.js for the one-off cleanup this
// tightened constraint needed before it could build against existing data.
const actionRunSchema = new mongoose.Schema(
  {
    type: String,
    status: {
      type: String,
      enum: ['pending', 'success', 'failed', 'skipped'],
      default: 'pending',
    },
    error: { type: String, default: '' },
    detail: { type: mongoose.Schema.Types.Mixed, default: null },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { _id: false },
);

const automationLogSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    automationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Automation',
      required: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    recipientEmail: { type: String, default: '' },
    recipientPhone: { type: String, default: '' },
    triggeredBy: { type: String, default: '' }, // event name or 'manual' / 'test'
    idempotencyKey: { type: String, default: '' },
    status: {
      type: String,
      enum: ['running', 'success', 'partial', 'failed', 'skipped'],
      default: 'running',
      index: true,
    },
    actions: { type: [actionRunSchema], default: [] },
    error: { type: String, default: '' },
    triggerData: { type: mongoose.Schema.Types.Mixed, default: null },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// Idempotency — same automation + trigger key can only log once, full stop.
automationLogSchema.index(
  { automationId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $ne: '' } } },
);
// customerId is still useful to query/filter by (e.g. "show this
// customer's automation history") — keep a plain non-unique index for that.
automationLogSchema.index({ customerId: 1, createdAt: -1 });
automationLogSchema.index({ companyId: 1, createdAt: -1 });

automationLogSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const AutomationLog = mongoose.model(
  'AutomationLog',
  automationLogSchema,
);
