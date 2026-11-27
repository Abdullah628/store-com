import mongoose from 'mongoose';

// A queued change that must be pushed to WooCommerce.
//
// In the DB-first architecture every mutating action writes our MongoDB
// mirror FIRST (instant, never blocked by Woo), then enqueues one of these
// so a background worker (jobs/wooWritebackJob.js) can replay it to Woo.
// If Woo is down the job stays queued and is retried with backoff; when Woo
// comes back the backlog drains in order. Woo becoming unavailable therefore
// never blocks the business — it just falls behind and catches up.
//
// Modeled on automationJob.model.js (atomic claim, runAt-based backoff,
// stuck-rescue) so the worker can reuse the same proven drain pattern.

const wooWritebackSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },

    // What kind of entity this change targets. Drives which Woo REST call
    // the worker makes.
    entity: {
      type: String,
      enum: ['product', 'order', 'stock', 'review', 'category', 'tag', 'media'],
      required: true,
      index: true,
    },
    // The operation to replay against Woo.
    op: {
      type: String,
      enum: ['create', 'update', 'delete'],
      required: true,
    },

    // The Woo id of the target, when known. NULL for a `create` of an entity
    // that doesn't exist in Woo yet (created while Woo was offline / created
    // locally first). The worker fills this in after a successful create and
    // back-patches the mirror doc + any dependent queued jobs.
    wooId: { type: Number, default: null },

    // Stable local reference to the mirror doc this change belongs to
    // (the MirrorProduct/MirrorOrder `_id` as a string). Used to:
    //   · resolve wooId once a create completes (dependency ordering:
    //     "create product" must run before "update its stock"), and
    //   · clear the mirror doc's pendingWriteback flag when the queue for
    //     that doc is fully drained.
    localRef: { type: String, default: '', index: true },

    // The payload to send to Woo (WC REST shape). For `stock` this is the
    // minimal { stock_quantity, stock_status }; for `product`/`order` it's
    // the full/patch body. Mixed so each entity carries what it needs.
    payload: { type: mongoose.Schema.Types.Mixed, default: null },

    // Coalescing key. Multiple rapid edits to the same field-set of the same
    // entity collapse onto one pending job (the worker merges payloads)
    // instead of replaying every intermediate state. e.g.
    // "product:1234:stock". Empty = never coalesce.
    dedupeKey: { type: String, default: '', index: true },

    runAt: { type: Date, required: true, default: Date.now, index: true },
    status: {
      type: String,
      // queued  — waiting to be pushed
      // running — claimed by a worker
      // done    — successfully pushed to Woo
      // failed  — permanent failure (4xx validation); needs manual attention
      // skipped — no-op (e.g. target mirror doc vanished)
      enum: ['queued', 'running', 'done', 'failed', 'skipped'],
      default: 'queued',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: '' },
    pickedUpAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },

    // Audit: who/what enqueued this (portal action, storefront checkout,
    // a background job). Free-text, for the portal queue panel.
    source: { type: String, default: '' },
  },
  { timestamps: true },
);

// Worker query: due queued jobs, oldest first.
wooWritebackSchema.index({ status: 1, runAt: 1 });
// Fast "pending jobs for this doc" lookups (dependency resolution + flag clear).
wooWritebackSchema.index({ companyId: 1, localRef: 1, status: 1 });
// Coalescing lookups.
wooWritebackSchema.index({ companyId: 1, dedupeKey: 1, status: 1 });

wooWritebackSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const WooWriteback =
  mongoose.models.WooWriteback ||
  mongoose.model('WooWriteback', wooWritebackSchema);
