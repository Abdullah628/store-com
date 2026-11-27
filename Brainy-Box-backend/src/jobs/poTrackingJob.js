import cron from 'node-cron';
import { PurchaseOrder } from '../models/purchaseOrder.model.js';
import { logger } from '../utils/logger.js';

// Auto-advance purchase orders whose `orderDate` has arrived from
// trackingStage `pending` → `ordered`. The operator can still manually
// move stages at any time; this job just keeps "we said we'd order it
// today" honest without a human having to remember.
//
// Idempotent: only touches POs that are still 'pending' AND whose
// orderDate has passed AND that haven't been auto-advanced before
// (trackingAutoAdvancedAt guard). Manual edits to other stages bypass
// the cron entirely.
async function advanceDueOrders() {
  const now = new Date();
  const out = await PurchaseOrder.updateMany(
    {
      trackingStage: 'pending',
      orderDate: { $ne: null, $lte: now },
      // Only auto-advance approved POs — drafts / pending-approval ones
      // shouldn't be marked as "ordered with vendor" automatically.
      status: { $in: ['approved', 'receiving'] },
      $or: [
        { trackingAutoAdvancedAt: null },
        { trackingAutoAdvancedAt: { $exists: false } },
      ],
    },
    {
      $set: {
        trackingStage: 'ordered',
        trackingAutoAdvancedAt: now,
      },
    },
  );
  if (out.modifiedCount > 0) {
    logger.info(
      `[cron][po-tracking] advanced ${out.modifiedCount} PO${out.modifiedCount === 1 ? '' : 's'} from pending → ordered`,
    );
  }
  return { advanced: out.modifiedCount };
}

export async function runPoTrackingTasks() {
  try {
    await advanceDueOrders();
  } catch (e) {
    logger.warn(`[cron][po-tracking] failed: ${e.message}`);
  }
}

// Run every 30 minutes at :15 and :45 so we don't pile on the top-of-hour.
export function startPoTrackingCron() {
  cron.schedule(
    '15,45 * * * *',
    () => {
      runPoTrackingTasks().catch((e) =>
        logger.error(`[cron] po-tracking failed: ${e.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled purchase-order tracking (every 30 minutes UTC)');
}
