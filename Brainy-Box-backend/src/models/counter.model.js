import mongoose from 'mongoose';

// Atomic named counters. One doc per (companyId, name) — e.g. the running
// order-number sequence. `seq` is bumped with an atomic `$inc` in a single
// findOneAndUpdate so concurrent requests never get the same value (no race,
// unlike a "read the max and add one" scheme).
const counterSchema = new mongoose.Schema(
  {
    // Composite key: `<companyId>:<name>`, e.g. "6a0007…:orderNumber".
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false },
);

export const Counter =
  mongoose.models.Counter || mongoose.model('Counter', counterSchema);

/**
 * Atomically increment and return the next value of a named counter for a
 * company. On first use the counter is seeded so the FIRST returned value is
 * exactly `startAt` (default 1); every later call increments by one.
 *
 * Race-safety: the seed is an insert-only upsert ($setOnInsert), idempotent
 * no matter how many callers hit it at once. The value is then produced by a
 * single atomic $inc findOneAndUpdate — so concurrent callers each get a
 * distinct consecutive number.
 *
 * @param {string} companyId
 * @param {string} name      counter name, e.g. 'orderNumber'
 * @param {number} [startAt] value the FIRST call returns (default 1)
 * @returns {Promise<number>} the next sequence value
 */
export async function nextSequence(companyId, name, startAt = 1) {
  const _id = `${companyId}:${name}`;
  // 1) Seed the base to (startAt - 1), but ONLY on first insert. If the
  //    counter already exists this is a no-op (nothing matches to set).
  await Counter.updateOne(
    { _id },
    { $setOnInsert: { seq: startAt - 1 } },
    { upsert: true },
  );
  // 2) Atomically bump + return. First call: (startAt-1) + 1 = startAt.
  const doc = await Counter.findOneAndUpdate(
    { _id },
    { $inc: { seq: 1 } },
    { new: true },
  );
  return doc.seq;
}
