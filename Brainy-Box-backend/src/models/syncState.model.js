import mongoose from 'mongoose';

// Per-company, per-source sync control + observability. One doc per
// (companyId, syncType). Holds the incremental high-water mark, an
// advisory lock (lockedAt) so two cron ticks can't overlap a company,
// retry/backoff state, and last-run counts for the portal status UI.
//
// syncType values:
//   woo:products | woo:orders | woo:categories | woo:tags |
//   woo:reviews | pathao:consignments | pathao:refdata | images
const syncStateSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    syncType: { type: String, required: true },

    status: {
      type: String,
      enum: ['idle', 'running', 'error'],
      default: 'idle',
    },
    lastFullSyncAt: { type: Date, default: null },
    lastIncrementalAt: { type: Date, default: null },
    // ISO string of the max date_modified_gmt seen — incremental
    // pulls request only rows changed after this.
    highWaterMark: { type: String, default: '' },

    lastError: { type: String, default: '' },
    attempts: { type: Number, default: 0 },
    nextRunAt: { type: Date, default: null },

    // Advisory lock. Set when a run starts, cleared on finish. A stale
    // lock older than the lock TTL is reclaimable (guards against a
    // crash mid-run).
    lockedAt: { type: Date, default: null },

    counts: {
      inserted: { type: Number, default: 0 },
      updated: { type: Number, default: 0 },
      deleted: { type: Number, default: 0 },
      images: { type: Number, default: 0 },
    },
    lastRunMs: { type: Number, default: 0 },
  },
  { timestamps: true },
);

syncStateSchema.index({ companyId: 1, syncType: 1 }, { unique: true });

export const SyncState =
  mongoose.models.SyncState || mongoose.model('SyncState', syncStateSchema);
