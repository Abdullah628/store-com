// One-shot cleanup for a real production bug: automationLog.model.js's
// idempotency index used to be (automationId, customerId, idempotencyKey).
// customerId was redundant (idempotencyKey already fully encodes whatever
// the caller needs deduped on — see the model file's comment) — and
// dangerous: if findCustomerForOrder() ever resolved a DIFFERENT (e.g.
// duplicate) Customer document for the same phone across two calls, the
// 3-field index treated it as a "new" combination every time, so
// orderEventsJob's 5-minute poll re-fired the SAME order_placed automation
// (and re-sent its email, incl. to any fixed/internal recipient) on every
// tick for as long as the order stayed inside its 90-minute lookback
// window.
//
// The model now enforces a tighter (automationId, idempotencyKey) unique
// index — but MongoDB can't build a unique index against a collection that
// already has duplicates under the new, narrower key. This script removes
// those duplicates FIRST (keeping the earliest row per group — the one
// whose actions actually reflect the real first-and-only-legitimate send)
// so the new index can build cleanly on the next deploy/restart.
//
// Re-runnable — once deduped, there's nothing left to dedupe on a second
// pass.
//
// Run: node src/scripts/dedupeAutomationLogs.js         # DRY RUN (default)
//      APPLY=1 node src/scripts/dedupeAutomationLogs.js # actually deletes

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { AutomationLog } from '../models/automationLog.model.js';
import { logger } from '../utils/logger.js';

const APPLY = process.env.APPLY === '1';

async function run() {
  await connectMongo();

  // Print what's actually live on the server right now — the fastest way
  // to tell "fix not deployed yet" apart from "deployed but still broken".
  // A healthy post-fix state shows a unique:true entry whose key is exactly
  // {automationId:1, idempotencyKey:1}. If that's missing (only the old
  // 3-field automationId+customerId+idempotencyKey unique index is present,
  // or no unique index at all), the model/index change hasn't taken effect
  // on this database yet — duplicates will keep firing regardless of what
  // this script deletes below, since nothing is blocking new ones.
  const liveIndexes = await AutomationLog.collection.indexes();
  logger.info('[dedupe-automation-logs] current indexes on automationlogs collection:');
  for (const idx of liveIndexes) {
    logger.info(
      `[dedupe-automation-logs]   ${idx.name}: ${JSON.stringify(idx.key)}${idx.unique ? ' (unique)' : ''}`,
    );
  }
  const hasNewUniqueIndex = liveIndexes.some(
    (idx) =>
      idx.unique &&
      Object.keys(idx.key).join(',') === 'automationId,idempotencyKey',
  );
  logger.info(
    `[dedupe-automation-logs] tightened unique index active: ${hasNewUniqueIndex ? 'YES' : 'NO — deploy the updated automationLog.model.js and restart the backend'}`,
  );

  // Group by the NEW unique key. Only idempotencyKey !== '' rows are
  // subject to the constraint (matches the index's partialFilterExpression).
  const groups = await AutomationLog.aggregate([
    { $match: { idempotencyKey: { $ne: '' } } },
    {
      $group: {
        _id: { automationId: '$automationId', idempotencyKey: '$idempotencyKey' },
        count: { $sum: 1 },
        ids: { $push: '$_id' },
        createdAts: { $push: '$createdAt' },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ]);

  let groupsFound = 0;
  let rowsWouldDelete = 0;
  let rowsDeleted = 0;

  for (const g of groups) {
    groupsFound += 1;
    // Pair up ids with their createdAt so we can sort and keep the
    // earliest — the first legitimate fire, before the bug started
    // re-triggering it.
    const paired = g.ids.map((id, i) => ({ id, createdAt: g.createdAts[i] }));
    paired.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const [keep, ...remove] = paired;

    logger.info(
      `[dedupe-automation-logs] automation=${g._id.automationId} key="${g._id.idempotencyKey}": ` +
        `${g.count} rows — keeping ${keep.id} (${new Date(keep.createdAt).toISOString()}), ` +
        `${APPLY ? 'deleting' : 'would delete'} ${remove.length}`,
    );
    rowsWouldDelete += remove.length;

    if (APPLY) {
      try {
        const { deletedCount } = await AutomationLog.deleteMany({
          _id: { $in: remove.map((r) => r.id) },
        });
        rowsDeleted += deletedCount;
      } catch (e) {
        logger.warn(
          `[dedupe-automation-logs]   delete failed for group ${g._id.automationId}/${g._id.idempotencyKey}: ${e.message}`,
        );
      }
    }
  }

  logger.info(
    `[dedupe-automation-logs] done · duplicateGroups=${groupsFound} rows=${rowsWouldDelete}${
      APPLY
        ? ` deleted=${rowsDeleted} — restart the backend now so the tightened unique index can build`
        : ' (DRY RUN — nothing deleted, re-run with APPLY=1 to commit)'
    }`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[dedupe-automation-logs] failed: ${err.message}`);
  process.exit(1);
});
