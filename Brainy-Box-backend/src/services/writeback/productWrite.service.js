import { MirrorProduct } from '../../models/mirrorProduct.model.js';
import { MirrorCategory } from '../../models/mirrorCategory.model.js';
import { MirrorTag } from '../../models/mirrorTag.model.js';
import { getActiveCompanyId } from '../../utils/tenantContext.js';
import { enqueue, writebackActive } from './writeback.service.js';
import {
  updateProduct,
  createProduct,
  deleteProduct,
  pingWoo,
} from '../woo.service.js';
import { logger } from '../../utils/logger.js';

// Resolve bare { id } refs (the WC REST "assign this category/tag" shape a
// product edit payload sends) to the full { id, name, slug } objects the
// mirror stores, by looking them up in the local category/tag mirrors.
// Used ONLY when Woo is unreachable — the normal path re-hydrates from
// Woo's own authoritative response instead (see hydrateProductFromWc),
// which is preferred since it reflects Woo's canonical name/slug exactly.
// Refs that can't be resolved (id not found locally) are dropped rather
// than kept as name-less stubs.
export async function resolveCategoryTagRefs(companyId, refs, Model) {
  const ids = (refs || [])
    .map((r) => Number(r?.id))
    .filter((id) => Number.isFinite(id));
  if (ids.length === 0) return [];
  const docs = await Model.find({
    companyId,
    wooId: { $in: ids },
    isDeleted: { $ne: true },
  })
    .select('wooId name slug')
    .lean();
  const byId = new Map(docs.map((d) => [d.wooId, d]));
  // Preserve the caller's ordering; drop any id we couldn't resolve.
  return ids
    .map((id) => {
      const d = byId.get(id);
      return d ? { id: d.wooId, name: d.name, slug: d.slug } : null;
    })
    .filter(Boolean);
}

// Normalize a user-entered slug to the WordPress/WooCommerce shape:
// lowercase, spaces/underscores → hyphens, strip anything but a-z 0-9 -,
// collapse repeats, trim leading/trailing hyphens.
export function normalizeSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Throw a tagged 409-style error if another product already uses this slug.
// `exceptWooId` lets a product keep its own slug on edit. Checks the mirror
// (which holds every product's slug) so we catch it BEFORE WooCommerce
// silently de-dupes by appending "-2".
async function ensureSlugAvailable(companyId, slug, exceptWooId = null) {
  if (!slug) return;
  const q = { companyId, slug, isDeleted: { $ne: true } };
  if (exceptWooId != null) q.wooId = { $ne: Number(exceptWooId) };
  const clash = await MirrorProduct.findOne(q).select('wooId name').lean();
  if (clash) {
    const err = new Error(
      `The slug “${slug}” is already used by another product${
        clash.name ? ` (“${clash.name}”)` : ''
      }. Choose a different slug.`,
    );
    err.status = 409;
    err.code = 'SLUG_TAKEN';
    throw err;
  }
}

// DB-first PRODUCT writes (create / edit / delete).
//
// Edits write our MirrorProduct first, then push to Woo now-or-queued.
// Creates go Woo-first when Woo is up (the caller/UI needs the real Woo id
// immediately); when Woo is down we create a local mirror doc with a
// temporary negative wooId and queue the Woo create, which back-fills the
// real id. Deletes tombstone the mirror doc + queue the Woo delete.
//
// When writeback isn't active for the tenant, all three fall back to the
// direct Woo call (legacy behavior).

/** Update a product DB-first. */
export async function updateProductDbFirst(wooId, payload, { source = '' } = {}) {
  const id = Number(wooId);
  // Normalize + validate a slug edit before anything else. A blank/removed
  // slug is left untouched (WC keeps the existing one).
  if (payload.slug !== undefined && String(payload.slug).trim() !== '') {
    payload = { ...payload, slug: normalizeSlug(payload.slug) };
    if (writebackActive()) {
      await ensureSlugAvailable(getActiveCompanyId(), payload.slug, id);
    }
  }
  if (!writebackActive()) {
    return updateProduct(id, payload);
  }
  const companyId = getActiveCompanyId();
  const doc = await MirrorProduct.findOne({ companyId, wooId: id });

  // Apply the patch to our DB first.
  if (doc) {
    applyProductPatch(doc, payload);
    // Woo-connected path re-hydrates categories/tags from Woo's response
    // below once it's reachable. When Woo is disconnected/unreachable
    // there's no such response coming — resolve the bare-id refs against
    // our own category/tag mirrors now, so the edit doesn't leave
    // categories/tags looking empty until the next sync.
    if (Array.isArray(payload.categories)) {
      doc.categories = await resolveCategoryTagRefs(
        companyId,
        payload.categories,
        MirrorCategory,
      );
    }
    if (Array.isArray(payload.tags)) {
      doc.tags = await resolveCategoryTagRefs(companyId, payload.tags, MirrorTag);
    }
    doc.pendingWriteback = true;
    await doc.save();
  }

  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    try {
      const wc = await updateProduct(id, payload);
      if (doc) {
        // Re-hydrate categories/tags/images from Woo's AUTHORITATIVE
        // response — the edit payload only sends { id } for each
        // category/tag (the WC REST convention for "assign this one"),
        // not the full { id, name, slug } shape the mirror stores. Without
        // this the mirror (and the "reflect the edit immediately" response
        // below) would keep the bare-id stubs applyProductPatch wrote,
        // making categories/tags look empty right after saving.
        hydrateProductFromWc(doc, wc);
        doc.pendingWriteback = false;
        doc.lastSyncedAt = new Date();
        await doc.save();
      }
      return wc;
    } catch (err) {
      logger.warn(
        `[productWrite] Woo update failed after ping OK; queuing: ${err.message}`,
      );
    }
  }

  await enqueue({
    entity: 'product',
    op: 'update',
    wooId: id,
    localRef: doc ? String(doc._id) : '',
    payload,
    dedupeKey: `product:${id}:update`,
    source: source || 'product-update',
  });

  // Return the (locally-updated) shape so the UI reflects the edit at once.
  return doc ? shapeProductDoc(doc) : { id, ...payload };
}

/** Create a product DB-first (Woo-first when reachable). */
/**
 * A free slug derived from the product name.
 *
 * WooCommerce does this itself when a product is created through it, but
 * the DB-first path (Woo down, or disconnected) stored `slug: ''` — so a
 * product created offline had no storefront URL at all until someone
 * noticed. Deriving it here means the slug is never empty regardless of
 * which path created the product.
 *
 * Collisions get -2, -3, … rather than an error: the merchant never typed
 * this slug, so failing their save over it would be surprising.
 */
async function deriveSlugFromName(companyId, name) {
  const base = normalizeSlug(name) || 'product';
  let candidate = base;
  for (let n = 2; n < 100; n += 1) {
    const taken = await MirrorProduct.exists({
      companyId,
      slug: candidate,
      isDeleted: { $ne: true },
    });
    if (!taken) return candidate;
    candidate = `${base}-${n}`;
  }
  // Astronomically unlikely; keeps the function total.
  return `${base}-${Date.now().toString(36)}`;
}

export async function createProductDbFirst(payload, { source = '' } = {}) {
  // Normalize + guard a provided slug so two products can't share one.
  if (payload.slug !== undefined && String(payload.slug).trim() !== '') {
    payload = { ...payload, slug: normalizeSlug(payload.slug) };
    if (writebackActive()) {
      await ensureSlugAvailable(getActiveCompanyId(), payload.slug, null);
    }
  } else if (payload.name) {
    // No slug supplied — derive one from the name so every product has a
    // usable URL, whichever create path runs below.
    const companyId = getActiveCompanyId();
    if (companyId) {
      payload = { ...payload, slug: await deriveSlugFromName(companyId, payload.name) };
    }
  }
  if (!writebackActive()) {
    return createProduct(payload);
  }
  const companyId = getActiveCompanyId();

  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    // Woo up: create there first so we get the real id, then mirror it.
    try {
      const wc = await createProduct(payload);
      if (wc?.id) {
        await MirrorProduct.updateOne(
          { companyId, wooId: wc.id },
          {
            $set: {
              companyId,
              wooId: wc.id,
              name: wc.name,
              slug: wc.slug,
              sku: wc.sku,
              type: wc.type,
              status: wc.status,
              price: wc.price,
              regular_price: wc.regular_price,
              sale_price: wc.sale_price,
              stock_status: wc.stock_status,
              stock_quantity: wc.stock_quantity,
              manage_stock: wc.manage_stock,
              images: wc.images || [],
              categories: wc.categories || [],
              tags: wc.tags || [],
              pendingWriteback: false,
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
        `[productWrite] Woo create failed after ping OK; creating locally + queuing: ${err.message}`,
      );
    }
  }

  // Woo down: create a local mirror doc with a temporary negative wooId, then
  // queue the Woo create (which back-fills the real id onto this doc).
  // No Woo response to hydrate categories/tags from yet — resolve the
  // bare-id refs against our own category/tag mirrors, same as the
  // Woo-down update path above.
  const [resolvedCategories, resolvedTags] = await Promise.all([
    Array.isArray(payload.categories)
      ? resolveCategoryTagRefs(companyId, payload.categories, MirrorCategory)
      : Promise.resolve([]),
    Array.isArray(payload.tags)
      ? resolveCategoryTagRefs(companyId, payload.tags, MirrorTag)
      : Promise.resolve([]),
  ]);
  const doc = await MirrorProduct.create({
    companyId,
    wooId: 0, // placeholder; replaced with a negative temp id below
    name: payload.name || 'New Product',
    slug: payload.slug || '',
    sku: payload.sku || '',
    type: payload.type || 'simple',
    status: 'publish',
    price: String(payload.regular_price || payload.price || ''),
    regular_price: String(payload.regular_price || ''),
    sale_price: String(payload.sale_price || ''),
    stock_status: Number(payload.stock_quantity) > 0 ? 'instock' : 'outofstock',
    stock_quantity:
      payload.stock_quantity == null ? null : Number(payload.stock_quantity),
    manage_stock: payload.manage_stock ?? true,
    images: payload.images || [],
    attributes: Array.isArray(payload.attributes) ? payload.attributes : [],
    categories: resolvedCategories,
    tags: resolvedTags,
    meta_data: Array.isArray(payload.meta_data) ? payload.meta_data : [],
    pendingWriteback: true,
    isDeleted: false,
  });
  // Assign a stable negative temp wooId derived from the _id.
  const temp = -Math.abs(parseInt(String(doc._id).slice(-6), 16) || 1);
  doc.wooId = temp;
  await doc.save();

  await enqueue({
    entity: 'product',
    op: 'create',
    wooId: null,
    localRef: String(doc._id),
    payload,
    source: source || 'product-create',
  });

  return shapeProductDoc(doc);
}

/** Delete a product DB-first. */
export async function deleteProductDbFirst(wooId, { source = '' } = {}) {
  const id = Number(wooId);
  if (!writebackActive()) {
    return deleteProduct(id);
  }
  const companyId = getActiveCompanyId();

  // Tombstone in our DB first (reads filter isDeleted).
  await MirrorProduct.updateOne(
    { companyId, wooId: id },
    { $set: { isDeleted: true, pendingWriteback: true } },
  );

  const wooUp = await pingWoo().catch(() => false);
  if (wooUp) {
    try {
      const wc = await deleteProduct(id);
      await MirrorProduct.updateOne(
        { companyId, wooId: id },
        { $set: { pendingWriteback: false, lastSyncedAt: new Date() } },
      );
      return wc;
    } catch (err) {
      logger.warn(
        `[productWrite] Woo delete failed after ping OK; queuing: ${err.message}`,
      );
    }
  }

  await enqueue({
    entity: 'product',
    op: 'delete',
    wooId: id,
    localRef: '',
    payload: null,
    source: source || 'product-delete',
  });

  return { id, deleted: true, _pendingWoo: true };
}

// Merge a WC product patch onto a mirror doc (the fields we mirror + edit).
//
// categories/tags are NOT applied here even when the payload sends them —
// the WC REST convention for a product PUT is to send just `{ id }` per
// category/tag (the caller's intent is "assign this one"), not the full
// `{ id, name, slug }` shape the mirror stores for rendering without a
// live Woo lookup. Writing the bare-id payload straight onto the mirror
// would immediately collapse "Toys" into an unnamed stub. The real,
// name-carrying values land via hydrateProductFromWc() below once Woo's
// authoritative response comes back.
function applyProductPatch(doc, p) {
  const map = {
    name: 'name',
    slug: 'slug',
    sku: 'sku',
    type: 'type',
    status: 'status',
    description: 'description',
    short_description: 'short_description',
    price: 'price',
    regular_price: 'regular_price',
    sale_price: 'sale_price',
    stock_status: 'stock_status',
    manage_stock: 'manage_stock',
    weight: 'weight',
  };
  for (const [k, field] of Object.entries(map)) {
    if (p[k] !== undefined) doc[field] = p[k];
  }
  if (p.stock_quantity !== undefined) {
    doc.stock_quantity =
      p.stock_quantity == null ? null : Number(p.stock_quantity);
  }
  if (Array.isArray(p.images)) doc.images = p.images;
  if (Array.isArray(p.meta_data)) doc.meta_data = p.meta_data;
  // Attributes (Colour, Type, …) drive the storefront's filter sidebar and
  // the colour swatches on the product page, so a standalone store must be
  // able to set them without Woo echoing them back.
  if (Array.isArray(p.attributes)) doc.attributes = p.attributes;
  if (Array.isArray(p.default_attributes)) doc.default_attributes = p.default_attributes;
}

// Overwrite the mirror doc's canonical fields from a full WooCommerce
// product object (the response of a create/update) — mirrors
// hydrateOrderFromWc in orderWrite.service.js. This is where categories/
// tags actually land in their full { id, name, slug } shape; Woo always
// echoes the complete assigned set back, so this is authoritative.
function hydrateProductFromWc(doc, wc) {
  if (!wc || typeof wc !== 'object') return;
  if (wc.name != null) doc.name = wc.name;
  if (wc.slug != null) doc.slug = wc.slug;
  if (wc.sku != null) doc.sku = wc.sku;
  if (wc.price != null) doc.price = wc.price;
  if (wc.regular_price != null) doc.regular_price = wc.regular_price;
  if (wc.sale_price != null) doc.sale_price = wc.sale_price;
  if (wc.stock_status) doc.stock_status = wc.stock_status;
  if (wc.stock_quantity !== undefined) doc.stock_quantity = wc.stock_quantity;
  if (Array.isArray(wc.images)) doc.images = wc.images;
  if (Array.isArray(wc.categories)) doc.categories = wc.categories;
  if (Array.isArray(wc.tags)) doc.tags = wc.tags;
  if (Array.isArray(wc.meta_data)) doc.meta_data = wc.meta_data;
  if (Array.isArray(wc.attributes)) doc.attributes = wc.attributes;
}

// Minimal WC-shaped product from a mirror doc (enough for the portal UI to
// render the edited/created row immediately).
function shapeProductDoc(doc) {
  return {
    id: doc.wooId,
    attributes: doc.attributes || [],
    name: doc.name,
    slug: doc.slug,
    sku: doc.sku,
    type: doc.type,
    status: doc.status,
    price: doc.price,
    regular_price: doc.regular_price,
    sale_price: doc.sale_price,
    stock_status: doc.stock_status,
    stock_quantity: doc.stock_quantity,
    manage_stock: doc.manage_stock,
    images: doc.images || [],
    categories: doc.categories || [],
    tags: doc.tags || [],
    _pendingWoo: !!doc.pendingWriteback,
  };
}
