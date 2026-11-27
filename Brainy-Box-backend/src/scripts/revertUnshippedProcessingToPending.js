// One-shot cleanup for the "orders always started as processing" bug
// (fixed in orderWrite.service.js / publicOrders.controller.js / the
// OrderEditor default — orders now start `pending`). Every order created
// BEFORE that fix landed is stuck at `processing` even if it was never
// actually shipped via Pathao or Steadfast.
//
// This script finds MirrorOrder docs that are:
//   · status === 'processing'
//   · never shipped — no Pathao consignment (pathaoConsignmentId, or the
//     legacy WC meta keys a WP Pathao plugin might have written) and no
//     Steadfast/normalized consignment (_courier.consignmentId)
//   · never stock-decremented by this portal (no _brainybox_stock_decremented
//     meta marker) — this is the authoritative "did we actually take
//     stock" signal; an order with the marker set is left completely
//     untouched (status AND stock), since reverting its status without
//     restoring stock would desync the two, and per the maintainer's
//     call this script is status-only, never touches stock.
// ...and flips their status to `pending`.
//
// Archived / soft-deleted orders are skipped.
//
// Re-runnable — once an order is `pending` it no longer matches the
// `status: 'processing'` filter, so a second run is a no-op.
//
// Run: node src/scripts/revertUnshippedProcessingToPending.js         # DRY RUN (default)
//      APPLY=1 node src/scripts/revertUnshippedProcessingToPending.js # actually writes

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { MirrorOrder } from '../models/mirrorOrder.model.js';
import { logger } from '../utils/logger.js';

const APPLY = process.env.APPLY === '1';

// Every WC meta key the Pathao ship flow (and third-party WP plugins) may
// have stamped a consignment id under — mirrors ALL_CONSIGNMENT_KEYS in
// pathao.controller.js so a legacy-shipped order isn't misclassified as
// "never shipped" just because it predates the _courier field.
const PATHAO_CONSIGNMENT_META_KEYS = [
  '_pathao_consignment_id',
  'pathao_consignment_id',
  '_wc_pathao_consignment_id',
  'pathao_consignment_no',
  '_pathao_courier_id',
  'pathao_courier_id',
  'pathao_courier_no',
  '_pathao_consignment',
];

const STOCK_MARKER_KEY = '_brainybox_stock_decremented';

function hasPathaoMeta(doc) {
  return (doc.meta_data || []).some(
    (m) => PATHAO_CONSIGNMENT_META_KEYS.includes(m.key) && String(m.value || '').trim(),
  );
}

function hasStockMarker(doc) {
  return (doc.meta_data || []).some(
    (m) => m.key === STOCK_MARKER_KEY && String(m.value) === '1',
  );
}

async function run() {
  await connectMongo();

  const companies = await Company.find({}, '_id name slug');
  let scanned = 0;
  let eligible = 0;
  let skippedShipped = 0;
  let skippedMarked = 0;
  let updated = 0;

  for (const company of companies) {
    const candidates = await MirrorOrder.find({
      companyId: company._id,
      status: 'processing',
      isDeleted: { $ne: true },
    });
    if (candidates.length === 0) continue;

    logger.info(
      `[revert-processing] ${company.name} (${company.slug}): ${candidates.length} processing order(s) to check`,
    );

    for (const doc of candidates) {
      scanned += 1;

      const shipped =
        !!(doc.pathaoConsignmentId && doc.pathaoConsignmentId.trim()) ||
        !!(doc._courier && doc._courier.consignmentId && doc._courier.consignmentId.trim()) ||
        hasPathaoMeta(doc);
      if (shipped) {
        skippedShipped += 1;
        continue;
      }

      if (hasStockMarker(doc)) {
        // Stock really was decremented for this order despite it never
        // showing a consignment id (e.g. a manual adjustment predating
        // this whole feature, or a courier link that got cleared later).
        // Leave it alone entirely — status-only script, and reverting
        // status here without also restoring stock would desync the two.
        skippedMarked += 1;
        logger.warn(
          `[revert-processing]   SKIP (stock marker set, needs manual review): order ${doc.number || doc.wooId || doc.localId} (${doc._id})`,
        );
        continue;
      }

      eligible += 1;
      logger.info(
        `[revert-processing]   ${APPLY ? 'REVERTING' : 'WOULD REVERT'}: order ${doc.number || doc.wooId || doc.localId} (${doc._id}) processing -> pending`,
      );

      if (APPLY) {
        doc.status = 'pending';
        doc.date_modified_gmt = new Date().toISOString();
        try {
          await doc.save();
          updated += 1;
        } catch (e) {
          logger.warn(
            `[revert-processing]   save failed for ${doc._id}: ${e.message}`,
          );
        }
      }
    }
  }

  logger.info(
    `[revert-processing] done · scanned=${scanned} eligible=${eligible} skippedShipped=${skippedShipped} skippedStockMarked=${skippedMarked}${
      APPLY ? ` updated=${updated}` : ' (DRY RUN — nothing written, re-run with APPLY=1 to commit)'
    }`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[revert-processing] failed: ${err.message}`);
  process.exit(1);
});
