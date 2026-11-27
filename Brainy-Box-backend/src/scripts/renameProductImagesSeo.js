// Backfill: rename mirrored product image files from WooCommerce's
// numeric attachment ids to SEO-friendly, product-name-based filenames,
// and fill in alt text.
//
//   products/1841/48213.jpg → products/1841/wooden-alphabet-puzzle.jpg
//
// ONE-TIME MIGRATION. Images mirrored since download-time SEO naming
// landed (seoProductImageRel in imageMirror.service) already arrive
// correctly named, so this only has to catch the historical backlog.
// Run it once after deploying; re-running is harmless but finds nothing.
//
// Renaming a file invalidates any image URL already baked into a cached
// storefront page. This script now PURGES that cache itself (see the
// revalidateStorefront call below) — without it, ISR serves the stale
// page to the first visitor, whose images 404, and only repairs on the
// SECOND view. That is exactly the "broken until I reload" symptom.
// Still worth running off-peak.
//
// NOT a schema migration — no model changes anywhere. It only rewrites
// values in fields that already exist (localImages[].localPath and
// images[].alt), so there is nothing to roll back on the schema side.
// It is idempotent: files already matching the scheme are skipped, so
// re-running is safe and cheap.
//
// Run:
//   node src/scripts/renameProductImagesSeo.js --dry     (report only)
//   node src/scripts/renameProductImagesSeo.js           (apply)
//   node src/scripts/renameProductImagesSeo.js --limit=50

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { renameImagesForCompany } from '../services/seoImageNaming.service.js';
import { revalidateStorefront } from '../services/storefrontRevalidate.service.js';
import { logger } from '../utils/logger.js';

function parseArgs(argv) {
  const dryRun = argv.includes('--dry') || argv.includes('--dry-run');
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) : undefined;
  return { dryRun, limit: Number.isFinite(limit) && limit > 0 ? limit : undefined };
}

async function run() {
  const { dryRun, limit } = parseArgs(process.argv.slice(2));
  await connectMongo();

  const companies = await Company.find({ isActive: true });
  logger.info(
    `[seo-image-rename] ${dryRun ? 'DRY RUN — nothing will be written' : 'APPLYING CHANGES'} · ` +
      `${companies.length} active companies${limit ? ` · limit ${limit}/company` : ''}`,
  );

  const totals = { scanned: 0, productsTouched: 0, filesRenamed: 0, altsWritten: 0 };

  for (const company of companies) {
    await runWithTenant(
      { company, companyId: String(company._id) },
      async () => {
        const t0 = Date.now();
        const out = await renameImagesForCompany(company, {
          dryRun,
          ...(limit ? { limit } : {}),
        });
        for (const k of Object.keys(totals)) totals[k] += out[k] || 0;
        // Purge the storefront's cached product data for THIS tenant as
        // soon as its files move, so no visitor is served HTML pointing
        // at a filename that no longer exists. Best-effort by design.
        if (!dryRun && out.filesRenamed > 0) {
          await revalidateStorefront({ tag: 'products', companySlug: company.slug });
        }
        logger.info(
          `  ${company.slug.padEnd(20)} ${String(out.scanned).padStart(5)} scanned · ` +
            `${String(out.productsTouched).padStart(5)} products · ` +
            `${String(out.filesRenamed).padStart(5)} files · ` +
            `${String(out.altsWritten).padStart(5)} alts · ${Date.now() - t0}ms`,
        );
      },
    );
  }

  logger.info(
    `[seo-image-rename] done · ${totals.scanned} scanned · ` +
      `${totals.productsTouched} products · ${totals.filesRenamed} files renamed · ` +
      `${totals.altsWritten} alt texts`,
  );
  if (dryRun && totals.filesRenamed > 0) {
    logger.info('[seo-image-rename] re-run without --dry to apply.');
  }

  await mongoose.disconnect();
}

run().catch(async (err) => {
  logger.error(`[seo-image-rename] failed: ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
