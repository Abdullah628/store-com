// DESTRUCTIVE — hard-deletes every Customer record from Mongo.
//
// WC orders are NOT touched. After running, your Customer collection is
// empty; running "Sync from orders" in the portal (or hitting
// /api/customers/sync) will rebuild fresh customer rows from the WC
// order history.
//
// Usage:
//   CONFIRM=YES npm run nuke:customers
//
// Optionally scope to one company:
//   CONFIRM=YES COMPANY_ID=64a1b2c3d4e5f6789012345 npm run nuke:customers
//
// Without CONFIRM=YES the script is a no-op that just reports how many
// would be deleted — safe to run as a preview.

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Customer } from '../models/customer.model.js';
import { logger } from '../utils/logger.js';

const CONFIRM = process.env.CONFIRM === 'YES';
const COMPANY_ID = process.env.COMPANY_ID || '';

async function run() {
  await connectMongo();

  const filter = COMPANY_ID
    ? { companyId: new mongoose.Types.ObjectId(COMPANY_ID) }
    : {};

  const count = await Customer.countDocuments(filter);
  logger.info(
    `[nuke] ${count} customer record${count === 1 ? '' : 's'} matched ` +
      (COMPANY_ID ? `for company ${COMPANY_ID}` : 'across ALL companies'),
  );

  if (!CONFIRM) {
    logger.info(
      `[nuke] DRY RUN — set CONFIRM=YES to actually delete. Example:\n` +
        `  CONFIRM=YES ${COMPANY_ID ? `COMPANY_ID=${COMPANY_ID} ` : ''}npm run nuke:customers`,
    );
    await mongoose.disconnect();
    return;
  }

  // Quick 5-second pause so you can ctrl-C if you misread the count.
  logger.warn(
    `[nuke] WILL DELETE ${count} customer record${count === 1 ? '' : 's'} ` +
      `in 5 seconds — press Ctrl+C now to abort.`,
  );
  await new Promise((r) => setTimeout(r, 5000));

  const result = await Customer.deleteMany(filter);
  logger.info(`[nuke] deleted ${result.deletedCount} customer rows`);
  logger.info(
    `[nuke] next: run "npm run dev" / restart the API, then click "Sync from ` +
      `orders" in the portal (or POST /api/customers/sync) to rebuild from WC.`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[nuke] failed: ${err.message}`);
  process.exit(1);
});
