#!/usr/bin/env node
/**
 * One-shot CLI for the cost-lot baseline import. Iterates every active
 * company and runs the baseline import inside that tenant's context.
 *
 * Usage (from backend/):
 *   npm run migrate:baseline                 # all companies
 *   npm run migrate:baseline -- --slug=foo   # only the company with this slug
 *
 * Idempotent — products that already have an `isMigrated: true` lot are
 * skipped, so re-running is safe and will pick up any newly-added products.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { runBaselineMigration } from '../controllers/costLots.controller.js';
import { Company } from '../models/company.model.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { logger } from '../utils/logger.js';

function getSlugFlag() {
  const arg = process.argv.find((a) => a.startsWith('--slug='));
  return arg ? arg.split('=')[1] : null;
}

async function migrateCompany(c) {
  logger.info(`[migrate][${c.slug}] starting…`);
  let result;
  await runWithTenant(
    { company: c, companyId: String(c._id) },
    async () => {
      result = await runBaselineMigration({ companyId: c._id });
    },
  );
  logger.info(
    `[migrate][${c.slug}] imported ${result.imported}, skipped ${result.skipped}`,
  );
  return result;
}

async function main() {
  const start = Date.now();
  try {
    await connectMongo();

    const slug = getSlugFlag();
    const filter = { isActive: true };
    if (slug) filter.slug = slug;
    const companies = await Company.find(filter);

    if (companies.length === 0) {
      logger.warn(
        '[migrate] no active companies found — run `npm run migrate:tenant` first',
      );
      process.exitCode = 1;
      return;
    }

    let totalImported = 0;
    let totalSkipped = 0;
    for (const c of companies) {
      try {
        const r = await migrateCompany(c);
        totalImported += r.imported;
        totalSkipped += r.skipped;
      } catch (e) {
        logger.error(`[migrate][${c.slug}] failed: ${e.message}`);
      }
    }
    const ms = Date.now() - start;
    logger.info(
      `[migrate] done in ${ms}ms — total imported ${totalImported}, skipped ${totalSkipped} across ${companies.length} compan${companies.length === 1 ? 'y' : 'ies'}`,
    );
    process.exitCode = 0;
  } catch (e) {
    logger.error(`[migrate] failed: ${e.message}`);
    if (e.stack) logger.error(e.stack);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

main();
