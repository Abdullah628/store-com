// Read-only diagnostic — verifies per-product SEO overrides (ProductSeo
// collection) are still correctly attached to their products after a
// company disconnects WordPress/WooCommerce.
//
// Context: ProductSeo is keyed by { companyId, wooProductId }, entirely
// independent of WordPress — it's our own Mongo collection, not WC post
// meta. wooProductId is MirrorProduct.wooId: the real WooCommerce id for
// products created while Woo was connected (unchanged by disconnecting),
// or a stable negative hash derived from the Mongo _id for products
// created standalone (see createProductDbFirst in productWrite.service.js).
// A full read of both the save path (productSeo.controller.js) and the
// storefront read/merge path (publicStorefront.controller.js) found no
// code bug that would corrupt or misfile this data. This script checks
// the LIVE data directly instead of relying on that code-reading alone:
//
//   1. Orphaned SEO docs — a ProductSeo row whose wooProductId doesn't
//      match ANY current MirrorProduct. Would mean saved SEO content that
//      no product can ever read back (e.g. the product was deleted, or —
//      the failure mode this script exists to catch — its id changed out
//      from under the SEO doc somehow).
//   2. Duplicate wooProductId — should be impossible (unique index), but
//      checked explicitly for peace of mind.
//   3. Coverage summary — how many products have an SEO override vs none
//      (having none is normal/expected, not a bug — it just means nobody
//      has filled it in yet).
//
// Read-only. Nothing is deleted or modified.
//
// Run: node src/scripts/checkProductSeoIntegrity.js

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { MirrorProduct } from '../models/mirrorProduct.model.js';
import { ProductSeo } from '../models/productSeo.model.js';
import { logger } from '../utils/logger.js';

async function run() {
  await connectMongo();

  const companies = await Company.find({ isActive: true }).select('_id name slug wooDisconnected');

  for (const company of companies) {
    const [products, seoDocs] = await Promise.all([
      MirrorProduct.find({ companyId: company._id, isDeleted: { $ne: true } })
        .select('wooId name slug')
        .lean(),
      ProductSeo.find({ companyId: company._id }).lean(),
    ]);

    if (products.length === 0 && seoDocs.length === 0) continue;

    const productByWooId = new Map(products.map((p) => [p.wooId, p]));
    const seenWooIds = new Map(); // wooProductId -> count, to catch dupes

    const orphaned = [];
    for (const doc of seoDocs) {
      seenWooIds.set(doc.wooProductId, (seenWooIds.get(doc.wooProductId) || 0) + 1);
      if (!productByWooId.has(doc.wooProductId)) {
        orphaned.push(doc);
      }
    }
    const duplicates = [...seenWooIds.entries()].filter(([, count]) => count > 1);

    logger.info(
      `[check-product-seo] ${company.name} (${company.slug}) wooDisconnected=${!!company.wooDisconnected}: ` +
        `${products.length} products, ${seoDocs.length} SEO overrides, ` +
        `${seoDocs.length - orphaned.length} matched, ` +
        `${orphaned.length} orphaned, ${duplicates.length} duplicate wooProductId groups`,
    );

    for (const doc of orphaned) {
      logger.warn(
        `[check-product-seo]   ORPHANED: ProductSeo ${doc._id} wooProductId=${doc.wooProductId} ` +
          `productSlug="${doc.productSlug}" seoTitle="${doc.seoTitle}" — no matching MirrorProduct found`,
      );
    }
    for (const [wooProductId, count] of duplicates) {
      logger.warn(
        `[check-product-seo]   DUPLICATE: wooProductId=${wooProductId} has ${count} ProductSeo docs (should be impossible — unique index)`,
      );
    }

    const withSeo = products.filter((p) => productHasSeo(p, seoDocs)).length;
    logger.info(
      `[check-product-seo]   coverage: ${withSeo}/${products.length} products have an SEO override configured`,
    );
  }

  logger.info('[check-product-seo] done — read-only, nothing was changed.');
  await mongoose.disconnect();
}

function productHasSeo(product, seoDocs) {
  return seoDocs.some((d) => d.wooProductId === product.wooId);
}

run().catch((err) => {
  logger.error(`[check-product-seo] failed: ${err.message}`);
  process.exit(1);
});
