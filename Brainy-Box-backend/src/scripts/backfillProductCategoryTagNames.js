// One-shot repair for the "categories/tags saved empty" bug (fixed in
// productWrite.service.js — product edits used to overwrite the mirror's
// full { id, name, slug } category/tag objects with the bare { id } shape
// the WC REST update payload sends, silently blanking out every name).
//
// Any product edited BEFORE that fix landed is stuck with corrupted
// category/tag entries: { id: 5, name: '', slug: '' }. This breaks the
// storefront's category filter sidebar (getFacets groups by slug, so every
// corrupted category collapses into one nameless, blank entry) as well as
// the portal's own product edit form (shows the categories as gone).
//
// This script re-resolves every product's categories/tags against the
// company's own MirrorCategory/MirrorTag records (which ARE correctly
// synced from Woo already) and repairs any entry that's missing a name or
// slug. A category/tag id that no longer resolves (deleted upstream) is
// dropped from the product rather than left as a stub.
//
// Re-runnable — once repaired, a product's categories/tags all have real
// names and the script skips it on the next pass.
//
// Run: node src/scripts/backfillProductCategoryTagNames.js         # DRY RUN (default)
//      APPLY=1 node src/scripts/backfillProductCategoryTagNames.js # actually writes

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import { MirrorCategory } from '../models/mirrorCategory.model.js';
import { MirrorTag } from '../models/mirrorTag.model.js';
import { resolveCategoryTagRefs } from '../services/writeback/productWrite.service.js';
import { logger } from '../utils/logger.js';

const APPLY = process.env.APPLY === '1';

// A ref is corrupted if it's missing a usable name — this is the exact
// shape the old bug produced ({ id, name: '', slug: '' }).
function isCorrupted(ref) {
  return !ref || !String(ref.name || '').trim();
}

function needsRepair(refs) {
  return Array.isArray(refs) && refs.some(isCorrupted);
}

async function run() {
  await connectMongo();

  const companies = await Company.find({}, '_id name slug');
  let scanned = 0;
  let eligible = 0;
  let updated = 0;
  let categoriesRepaired = 0;
  let tagsRepaired = 0;

  for (const company of companies) {
    // Only bother looking at companies that actually have products.
    const products = await MirrorProduct.find({
      companyId: company._id,
      isDeleted: { $ne: true },
    });
    if (products.length === 0) continue;

    let companyTouched = 0;

    for (const doc of products) {
      scanned += 1;
      const catBroken = needsRepair(doc.categories);
      const tagBroken = needsRepair(doc.tags);
      if (!catBroken && !tagBroken) continue;

      eligible += 1;
      companyTouched += 1;

      const before = {
        categories: (doc.categories || []).map((c) => `${c?.id}:"${c?.name || ''}"`),
        tags: (doc.tags || []).map((t) => `${t?.id}:"${t?.name || ''}"`),
      };

      let newCategories = doc.categories;
      let newTags = doc.tags;

      if (catBroken) {
        newCategories = await resolveCategoryTagRefs(
          company._id,
          doc.categories,
          MirrorCategory,
        );
        categoriesRepaired += 1;
      }
      if (tagBroken) {
        newTags = await resolveCategoryTagRefs(company._id, doc.tags, MirrorTag);
        tagsRepaired += 1;
      }

      logger.info(
        `[backfill-cat-tag] ${APPLY ? 'REPAIRING' : 'WOULD REPAIR'}: ${company.slug} product ${doc.name || doc.wooId} (${doc._id})`,
      );
      if (catBroken) {
        logger.info(
          `[backfill-cat-tag]   categories: [${before.categories.join(', ')}] -> [${newCategories.map((c) => `${c.id}:"${c.name}"`).join(', ')}]`,
        );
      }
      if (tagBroken) {
        logger.info(
          `[backfill-cat-tag]   tags: [${before.tags.join(', ')}] -> [${newTags.map((t) => `${t.id}:"${t.name}"`).join(', ')}]`,
        );
      }

      if (APPLY) {
        doc.categories = newCategories;
        doc.tags = newTags;
        try {
          await doc.save();
          updated += 1;
        } catch (e) {
          logger.warn(
            `[backfill-cat-tag]   save failed for ${doc._id}: ${e.message}`,
          );
        }
      }
    }

    if (companyTouched > 0) {
      logger.info(
        `[backfill-cat-tag] ${company.name} (${company.slug}): ${companyTouched} product(s) with corrupted category/tag data`,
      );
    }
  }

  logger.info(
    `[backfill-cat-tag] done · scanned=${scanned} eligible=${eligible} categoriesRepaired=${categoriesRepaired} tagsRepaired=${tagsRepaired}${
      APPLY ? ` updated=${updated}` : ' (DRY RUN — nothing written, re-run with APPLY=1 to commit)'
    }`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[backfill-cat-tag] failed: ${err.message}`);
  process.exit(1);
});
