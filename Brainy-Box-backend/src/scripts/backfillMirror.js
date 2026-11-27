// One-off mirror backfill for a single company (or all).
//
//   node src/scripts/backfillMirror.js <companySlug>
//   node src/scripts/backfillMirror.js --all
//
// Pulls every WooCommerce + Pathao entity into the local DB mirror and
// downloads all images to uploads/<slug>/. Safe to re-run (idempotent
// upserts + skip-existing image downloads). Run this BEFORE flipping a
// company's mirrorEnabled flag so the first DB read is fully warmed.

import 'dotenv/config';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import {
  runMirrorForCompany,
} from '../services/mirror/mirrorSync.service.js';
import { logger } from '../utils/logger.js';

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Usage: node src/scripts/backfillMirror.js <companySlug> | --all');
    process.exit(1);
  }
  await connectMongo();

  let companies;
  if (arg === '--all') {
    companies = await Company.find({ isActive: true });
  } else {
    const c = await Company.findOne({ slug: arg.toLowerCase() });
    if (!c) {
      console.error(`No company with slug "${arg}"`);
      process.exit(1);
    }
    companies = [c];
  }

  for (const company of companies) {
    if (!company.wooUrl) {
      logger.info(`[backfill] ${company.slug}: no WooCommerce configured — skipping`);
      continue;
    }
    const t0 = Date.now();
    logger.info(`[backfill] ${company.slug}: starting full mirror…`);
    try {
      const summary = await runMirrorForCompany(company);
      logger.info(
        `[backfill] ${company.slug}: done in ${Math.round((Date.now() - t0) / 1000)}s`,
      );
      console.log(JSON.stringify({ slug: company.slug, summary }, null, 2));
    } catch (err) {
      logger.error(`[backfill] ${company.slug}: FAILED — ${err.message}`);
    }
  }

  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
