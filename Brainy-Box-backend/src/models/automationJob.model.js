import mongoose from 'mongoose';

// Deferred automation step. Created by the engine whenever a `wait` action
// is encountered; picked up by `automationWorker.js` cron once `runAt`
// has passed. Stores enough context to resume the action chain exactly
// where it left off without re-running prior steps.
const automationJobSchema = new mongoose.Schema(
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
    logId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AutomationLog',
      required: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    // Legacy: flat index into automation.actions used before branched
    // conditions existed. Still honoured for older queued jobs.
    nextActionIndex: { type: Number, default: 0 },
    // New: path into the nested action tree, e.g. [2, 'yes', 1] means
    // "resume root.actions[2].yesActions from index 1". Empty array means
    // resume root.actions from index 0.
    nextActionPath: { type: mongoose.Schema.Types.Mixed, default: null },
    // Captured context — order / child / extra vars at the time the
    // automation started. Avoids stale lookups when waits span hours.
    context: { type: mongoose.Schema.Types.Mixed, default: null },
    triggeredBy: { type: String, default: '' },

    runAt: { type: Date, required: true, index: true },
    status: {
      type: String,
      // 'skipped' — resume no-op'd because a dependency (automation / log /
      // customer) was deleted during the wait. Distinct from 'failed' (an
      // error during resume) and 'done' (successfully completed).
      enum: ['queued', 'running', 'done', 'failed', 'skipped'],
      default: 'queued',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: '' },
    pickedUpAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Worker query: queued + runAt <= now, sorted oldest first.
automationJobSchema.index({ status: 1, runAt: 1 });

automationJobSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const AutomationJob = mongoose.model(
  'AutomationJob',
  automationJobSchema,
);
