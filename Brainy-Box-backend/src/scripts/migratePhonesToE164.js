// One-shot phone migration. Two things in one pass, both idempotent:
//
//   1. Convert every Customer's `phone` from legacy `01...` / `880...`
//      forms to canonical E.164 (`+8801712345678`).
//
//   2. Backfill the `phoneKey` field on every Customer (last 10 digits
//      of the phone number). This is the cross-format dedup signal that
//      the customer service now uses for ALL lookups, so it needs to be
//      present on every existing row before the new code path is safe.
//
// Safe to re-run. Already-E.164 rows skip step 1 but still get their
// phoneKey backfilled if missing.
//
// Run: node src/scripts/migratePhonesToE164.js
//      (or: npm run migrate:phones)

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Customer } from '../models/customer.model.js';
import { normaliseE164, phoneKey } from '../utils/phone.js';
import { logger } from '../utils/logger.js';

async function run() {
  await connectMongo();

  let scanned = 0;
  let phoneUpdated = 0;
  let keyBackfilled = 0;
  let skipped = 0;
  let collisions = 0;

  const cursor = Customer.find(
    {},
    'phone phoneKey billingAddress shippingAddress',
  ).cursor();

  for await (const c of cursor) {
    scanned += 1;
    if (!c.phone) {
      skipped += 1;
      continue;
    }
    const existingKey = c.phoneKey || '';
    const targetKey = phoneKey(c.phone);

    // Step 1: convert legacy phone format → E.164, unless already in E.164.
    let nextPhone = c.phone;
    if (!c.phone.startsWith('+')) {
      const country =
        c.billingAddress?.country ||
        c.shippingAddress?.country ||
        'BD';
      const normalised = normaliseE164(c.phone, country);
      if (normalised && normalised !== c.phone) {
        // Guard: if another doc in the same company already has this
        // E.164 string we'd collide on the unique phone index. Skip
        // the conversion (the dedupe script will merge them later);
        // we still backfill phoneKey so the new index can engage.
        const collision = await Customer.findOne({
          _id: { $ne: c._id },
          companyId: c.companyId,
          phone: normalised,
        }).select('_id');
        if (collision) {
          collisions += 1;
          logger.warn(
            `[phones] phone collision: ${c._id} → ${normalised} already on ${collision._id}; phoneKey still backfilled, run dedupeCustomers next`,
          );
        } else {
          nextPhone = normalised;
        }
      }
    }

    // Step 2: build the update document.
    const set = {};
    if (nextPhone !== c.phone) set.phone = nextPhone;
    if (targetKey && targetKey !== existingKey) set.phoneKey = targetKey;
    if (Object.keys(set).length === 0) {
      skipped += 1;
      continue;
    }
    try {
      await Customer.collection.updateOne({ _id: c._id }, { $set: set });
      if (set.phone) phoneUpdated += 1;
      if (set.phoneKey) keyBackfilled += 1;
    } catch (err) {
      logger.warn(`[phones] update failed for ${c._id}: ${err.message}`);
    }
  }

  logger.info(
    `[phones] migration done · scanned=${scanned} phoneUpdatedToE164=${phoneUpdated} phoneKeyBackfilled=${keyBackfilled} skipped=${skipped} collisions=${collisions}`,
  );
  if (collisions > 0) {
    logger.info(
      `[phones] follow-up: run "npm run dedupe:customers" to merge the ${collisions} duplicate group(s) above into single records`,
    );
  }
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[phones] migration failed: ${err.message}`);
  process.exit(1);
});
