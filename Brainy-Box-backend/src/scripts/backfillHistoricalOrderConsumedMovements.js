// One-shot backfill for the product "Movement history" (StockDetailDrawer)
// after the order_processing/order_restocked rewrite in
// stockAdjustments.controller.js#getProductMovements.
//
// That rewrite REPLACED the old `order_consumed` heuristic (synthesized
// on-the-fly from every completed, non-archived order's line items — no
// stored record, just inferred at read time) with real StockAdjustment
// rows written going forward by
// stockManagement.service.js#applyStockForOrderStatusChange. Orders
// processed BEFORE that write-path existed have no such row, so their
// historical "this order consumed N units" entry disappeared from the
// timeline entirely — this script recreates it.
//
// For every company × completed, non-archived MirrorOrder, and each of
// its line items with a resolvable product_id + qty > 0:
//   · Skip if a StockAdjustment already exists for this exact
//     (companyId, productId, reason=order_processing) referencing this
//     order number in its notes — covers BOTH orders the new live hook
//     already logged (no double entry) and a second run of this script
//     (idempotent).
//   · Otherwise create one order_processing StockAdjustment row,
//     quantityDelta = -quantity, notes = "Order #<number> (backfilled)",
//     adjustedAt = the order's completion/creation date, createdBy: null.
//
// This does NOT touch stock_quantity — the historical stock movement
// already happened in reality (or via WooCommerce's own reduction) long
// before this portal tracked it; this is purely an audit-trail entry so
// the timeline reads correctly. Matches the "status-only, no stock
// mutation" approach used by the other backfill scripts in this repo.
//
// Run: node src/scripts/backfillHistoricalOrderConsumedMovements.js         # DRY RUN (default)
//      APPLY=1 node src/scripts/backfillHistoricalOrderConsumedMovements.js # actually writes

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { MirrorOrder } from '../models/mirrorOrder.model.js';
import { StockAdjustment } from '../models/stockAdjustment.model.js';
import { isArchivedOrder } from '../utils/orderArchive.js';
import { logger } from '../utils/logger.js';

const APPLY = process.env.APPLY === '1';

function orderLabel(order) {
  return order.number || order.wooId || order.localId || String(order._id);
}

async function run() {
  await connectMongo();

  const companies = await Company.find({}, '_id name slug');
  let ordersScanned = 0;
  let ordersEligible = 0;
  let rowsCreated = 0;
  let rowsSkippedExisting = 0;

  for (const company of companies) {
    const orders = await MirrorOrder.find({
      companyId: company._id,
      status: 'completed',
      isDeleted: { $ne: true },
    }).lean();
    if (orders.length === 0) continue;

    // Pre-load every existing order_processing note for this company once,
    // so the per-order "already logged?" check below is an in-memory Set
    // lookup instead of a query per order.
    const existingNotes = new Set(
      (
        await StockAdjustment.find({
          companyId: company._id,
          reason: 'order_processing',
        })
          .select('notes')
          .lean()
      ).map((a) => a.notes),
    );

    let companyRowsCreated = 0;

    for (const order of orders) {
      if (isArchivedOrder(order)) continue;
      ordersScanned += 1;

      const label = orderLabel(order);
      const liveNote = `Order #${label}`;
      const backfillNote = `Order #${label} (backfilled)`;
      // The live hook (going forward) writes notes exactly as `liveNote`;
      // skip entirely if that already exists — this order was already
      // captured correctly and a backfill row would double-count it.
      // Also skip if a previous run of this script already backfilled it.
      if (existingNotes.has(liveNote) || existingNotes.has(backfillNote)) {
        rowsSkippedExisting += 1;
        continue;
      }

      const items = (order.line_items || []).filter(
        (li) => Number(li.product_id) > 0 && Number(li.quantity) > 0,
      );
      if (items.length === 0) continue;

      ordersEligible += 1;
      // MirrorOrder has no date_completed field — date_modified_gmt is the
      // closest proxy for "when this order reached its current (completed)
      // status", falling back to creation date / Mongo timestamp.
      const adjustedAt = order.date_modified_gmt
        ? new Date(order.date_modified_gmt)
        : order.date_created_gmt
          ? new Date(order.date_created_gmt)
          : order.createdAt
            ? new Date(order.createdAt)
            : new Date();

      for (const li of items) {
        const productId = Number(li.product_id);
        const qty = Number(li.quantity);
        logger.info(
          `[backfill-consumed] ${APPLY ? 'CREATING' : 'WOULD CREATE'}: ${company.slug} product ${productId} -${qty} · ${backfillNote}`,
        );
        if (APPLY) {
          try {
            await StockAdjustment.create({
              companyId: company._id,
              productId,
              quantityDelta: -qty,
              reason: 'order_processing',
              notes: backfillNote,
              adjustedAt,
              createdBy: null,
            });
            rowsCreated += 1;
            companyRowsCreated += 1;
          } catch (e) {
            logger.warn(
              `[backfill-consumed]   create failed for order ${label} product ${productId}: ${e.message}`,
            );
          }
        } else {
          rowsCreated += 1;
          companyRowsCreated += 1;
        }
      }
      // Mark this order's note as seen so a duplicate line item / a
      // theoretical duplicate MirrorOrder doc within the same run doesn't
      // create it twice.
      existingNotes.add(backfillNote);
    }

    if (companyRowsCreated > 0) {
      logger.info(
        `[backfill-consumed] ${company.name} (${company.slug}): ${companyRowsCreated} movement row(s) ${APPLY ? 'created' : 'would be created'}`,
      );
    }
  }

  logger.info(
    `[backfill-consumed] done · ordersScanned=${ordersScanned} ordersEligible=${ordersEligible} rows=${rowsCreated} skippedAlreadyLogged=${rowsSkippedExisting}${
      APPLY ? '' : ' (DRY RUN — nothing written, re-run with APPLY=1 to commit)'
    }`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[backfill-consumed] failed: ${err.message}`);
  process.exit(1);
});
