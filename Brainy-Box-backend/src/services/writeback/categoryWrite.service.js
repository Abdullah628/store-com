import { MirrorCategory } from '../../models/mirrorCategory.model.js';
import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { getActiveCompanyId } from '../../utils/tenantContext.js';
import { enqueue, writebackActive } from './writeback.service.js';
import { createCategory, pingWoo } from '../woo.service.js';
import { normalizeSlug } from './productWrite.service.js';
import { logger } from '../../utils/logger.js';

/**
 * Categories, DB-first — the same posture products and orders already
 * have. Before this, creating a category POSTed straight to WooCommerce,
 * so a disconnected/standalone store got a 404 from WP and no category.
 * Now the category is written to our own mirror (the storefront's source
 * of truth) and, when Woo is connected, pushed there too / queued for the
 * write-back worker when it isn't.
 *
 * `parent` carries the sub-category relationship (e.g. "0-03 Months"
 * under "1 Year Old") and is just the parent's id, matching WC's shape.
 */

// Local ids stay negative until Woo hands out a real one, exactly like
// DB-first products. Derived from the doc's _id so it's stable.
function tempIdFrom(doc) {
  return -Math.abs(parseInt(String(doc._id).slice(-6), 16) || 1);
}

async function uniqueSlug(companyId, wanted, exceptWooId = null) {
  const base = normalizeSlug(wanted) || 'category';
  let slug = base;
  for (let i = 2; i < 50; i += 1) {
    const clash = await MirrorCategory.findOne({
      companyId,
      slug,
      isDeleted: { $ne: true },
      ...(exceptWooId != null ? { wooId: { $ne: Number(exceptWooId) } } : {}),
    })
      .select('_id')
      .lean();
    if (!clash) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${Date.now()}`;
}

function shape(doc) {
  return {
    id: doc.wooId,
    name: doc.name,
    slug: doc.slug,
    parent: doc.parent || 0,
    description: doc.description || '',
    count: doc.count || 0,
    image: doc.image || null,
  };
}

/** Create a category (optionally under a parent) without needing Woo. */
export async function createCategoryDbFirst(payload = {}, { source = '' } = {}) {
  const name = String(payload.name || '').trim();
  if (!name) {
    const err = new Error('Category name is required.');
    err.status = 400;
    throw err;
  }
  if (!writebackActive()) return createCategory(payload);

  const companyId = getActiveCompanyId();
  const parent = Number(payload.parent) || 0;
  if (parent) {
    const parentDoc = await MirrorCategory.findOne({
      companyId,
      wooId: parent,
      isDeleted: { $ne: true },
    })
      .select('_id')
      .lean();
    if (!parentDoc) {
      const err = new Error('The parent category no longer exists.');
      err.status = 400;
      throw err;
    }
  }
  const slug = await uniqueSlug(companyId, payload.slug || name);
  const body = { name, slug, parent, description: payload.description || '' };

  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    try {
      const wc = await createCategory(body);
      if (wc?.id) {
        await MirrorCategory.updateOne(
          { companyId, wooId: wc.id },
          {
            $set: {
              companyId,
              wooId: wc.id,
              name: wc.name,
              slug: wc.slug,
              parent: wc.parent || 0,
              description: wc.description || '',
              count: wc.count || 0,
              image: wc.image || null,
              isDeleted: false,
              lastSyncedAt: new Date(),
            },
          },
          { upsert: true },
        );
      }
      return wc;
    } catch (err) {
      logger.warn(
        `[categoryWrite] Woo create failed after ping OK; creating locally + queuing: ${err.message}`,
      );
    }
  }

  const doc = await MirrorCategory.create({
    companyId,
    wooId: 0, // replaced with a negative temp id below
    ...body,
    count: 0,
  });
  doc.wooId = tempIdFrom(doc);
  await doc.save();

  await enqueue({
    entity: 'category',
    op: 'create',
    wooId: null,
    localRef: String(doc._id),
    payload: body,
    source: source || 'category-create',
  });

  return shape(doc);
}

/** Rename / re-slug / re-parent a category. */
export async function updateCategoryDbFirst(wooId, payload = {}, { source = '' } = {}) {
  const id = Number(wooId);
  const companyId = getActiveCompanyId();
  const doc = await MirrorCategory.findOne({ companyId, wooId: id });
  if (!doc) {
    const err = new Error('Category not found.');
    err.status = 404;
    throw err;
  }
  if (payload.name !== undefined) doc.name = String(payload.name).trim() || doc.name;
  if (payload.description !== undefined) doc.description = String(payload.description);
  if (payload.slug !== undefined && String(payload.slug).trim()) {
    doc.slug = await uniqueSlug(companyId, payload.slug, id);
  }
  if (payload.parent !== undefined) {
    const parent = Number(payload.parent) || 0;
    if (parent === id) {
      const err = new Error('A category cannot be its own parent.');
      err.status = 400;
      throw err;
    }
    // Guard against loops: walking up from the new parent must not reach
    // this category.
    let cursor = parent;
    for (let hops = 0; cursor && hops < 20; hops += 1) {
      if (cursor === id) {
        const err = new Error('That would put the category inside itself.');
        err.status = 400;
        throw err;
      }
      const next = await MirrorCategory.findOne({ companyId, wooId: cursor })
        .select('parent')
        .lean();
      cursor = next?.parent || 0;
    }
    doc.parent = parent;
  }
  await doc.save();

  await enqueue({
    entity: 'category',
    op: 'update',
    wooId: id > 0 ? id : null,
    localRef: String(doc._id),
    payload: { name: doc.name, slug: doc.slug, parent: doc.parent, description: doc.description },
    source: source || 'category-update',
  });

  return shape(doc);
}

/**
 * Delete a category. Refuses while it still has children or products, so
 * a shop filter can never point at a category that just vanished.
 */
export async function deleteCategoryDbFirst(wooId, { source = '' } = {}) {
  const id = Number(wooId);
  const companyId = getActiveCompanyId();
  const doc = await MirrorCategory.findOne({ companyId, wooId: id });
  if (!doc) {
    const err = new Error('Category not found.');
    err.status = 404;
    throw err;
  }
  const child = await MirrorCategory.findOne({
    companyId,
    parent: id,
    isDeleted: { $ne: true },
  })
    .select('name')
    .lean();
  if (child) {
    const err = new Error(`Move or delete "${child.name}" first — it sits under this category.`);
    err.status = 409;
    throw err;
  }
  const used = await MirrorProduct.countDocuments({
    companyId,
    isDeleted: { $ne: true },
    'categories.id': id,
  });
  if (used > 0) {
    const err = new Error(
      `${used} product${used === 1 ? '' : 's'} still use this category. Remove it from them first.`,
    );
    err.status = 409;
    throw err;
  }

  doc.isDeleted = true;
  await doc.save();

  await enqueue({
    entity: 'category',
    op: 'delete',
    wooId: id > 0 ? id : null,
    localRef: String(doc._id),
    payload: {},
    source: source || 'category-delete',
  });

  return { id, deleted: true };
}
