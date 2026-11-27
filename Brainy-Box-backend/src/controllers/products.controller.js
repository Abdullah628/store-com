import { asyncHandler } from '../middleware/asyncHandler.js';
import { cacheable, invalidate } from '../utils/cache.js';
import {
  fetchAllProducts,
  fetchProduct,
  uploadMedia,
  fetchAllCategories,
  createCategory,
  fetchAllTags,
  createTag,
} from '../services/woo.service.js';
import {
  updateProductDbFirst,
  createProductDbFirst,
  deleteProductDbFirst,
} from '../services/writeback/productWrite.service.js';
import {
  saveMediaBuffer,
  deleteProductMediaByUrl,
} from '../services/mirror/imageMirror.service.js';
import { getActiveCompany, wooDisconnected } from '../utils/tenantContext.js';
import { config } from '../config/env.js';
import {
  createCategoryDbFirst,
  updateCategoryDbFirst,
  deleteCategoryDbFirst,
} from '../services/writeback/categoryWrite.service.js';

// Save uploaded product media locally (our server) instead of WordPress.
// Used when Woo is disconnected so uploads don't hit a dead WP. Returns
// { id, url } with an ABSOLUTE url so it renders on the storefront + portal.
function saveMediaLocal({ buffer, filename, mimetype }) {
  const company = getActiveCompany();
  const key = company?._id ? String(company._id) : '';
  if (!key) throw Object.assign(new Error('No active company.'), { status: 400 });
  const { id, url } = saveMediaBuffer(key, buffer, filename, mimetype);
  const base = (config.publicUrl || '').replace(/\/+$/, '');
  return { id, url: base ? `${base}${url}` : url };
}
import { computeFifoStockByProduct } from '../services/inventoryFifo.service.js';
import {
  getEngagement,
  setFakeSettings,
} from '../services/productEngagement.service.js';
import { revalidateStorefront } from '../services/storefrontRevalidate.service.js';

// Every product / category / tag write goes through this. As well as
// dropping our own caches it tells the storefront to drop ITS cached copy
// of the product list, the filter sidebar (facets) and the category tree —
// otherwise a new category or colour only appeared on the shop up to five
// minutes later, when the ISR window happened to expire.
const invalidateAll = async (companySlug) => {
  await Promise.all([invalidate('products:'), invalidate('dashboard:')]);
  // Best-effort and non-blocking: a storefront that's down or not
  // configured just falls back to its normal refresh window.
  for (const tag of ['products', 'facets', 'categories']) {
    revalidateStorefront({ tag, companySlug });
  }
};

export const listProducts = asyncHandler(async (req, res) => {
  if (req.query.refresh === '1') await invalidate('products:');
  const data = await cacheable('products:all', undefined, fetchAllProducts);

  // Enrich each product with FIFO-derived buying price + stock value.
  // Done OUTSIDE the cacheable() call because lot data lives in Mongo
  // (per-company) and changes whenever the operator adds a shipment or
  // a customer order depletes inventory — caching it inside the
  // products cache would serve stale costs after a fresh lot lands.
  //
  // `buyingPrice` is now the FIFO WEIGHTED-AVERAGE cost of the units on
  // hand right now — same calculation used by the Lots → Current Stock
  // view and the dashboard's profit/COGS math. Previously it was the
  // most-recent lot's landed cost, which diverged from dashboard
  // analytics whenever older lots were still on the shelf.
  const stockMap = await computeFifoStockByProduct({
    companyId: req.company._id,
    products: data,
  });
  const items = data.map((p) => {
    const fifo = stockMap.get(p.id);
    if (!fifo) return p;
    return {
      ...p,
      fifoStock: {
        averageCost: fifo.averageCost,
        stockValue: fifo.stockValue,
        currentStock: fifo.currentStock,
        remainingLots: fifo.remainingLots,
      },
      buyingPrice: fifo.averageCost,
    };
  });
  res.json({ count: items.length, items });
});

export const getProduct = asyncHandler(async (req, res) => {
  const data = await fetchProduct(req.params.id);
  res.json(data);
});

// Read-only engagement stats (storefront views + reactions) for a product,
// shown in the portal product drawer. Keyed by the numeric WC id so it
// matches what the storefront records.
export const getProductEngagementStats = asyncHandler(async (req, res) => {
  const data = await getEngagement(req.company._id, Number(req.params.id));
  res.json(data);
});

// PUT /:id/engagement/fake  { enabled?, views?, impressions?, reactions? }
// Update this product's fake / social-proof numbers.
export const setProductFakeSettings = asyncHandler(async (req, res) => {
  const data = await setFakeSettings(
    req.company._id,
    Number(req.params.id),
    req.body || {},
  );
  res.json(data);
});

export const patchProduct = asyncHandler(async (req, res) => {
  const data = await updateProductDbFirst(req.params.id, req.body, {
    source: 'portal-product-edit',
  });
  await invalidateAll(req.company?.slug);
  res.json(data);
});

export const postProduct = asyncHandler(async (req, res) => {
  const data = await createProductDbFirst(req.body, {
    source: 'portal-product-create',
  });
  await invalidateAll(req.company?.slug);
  res.status(201).json(data);
});

export const removeProduct = asyncHandler(async (req, res) => {
  const data = await deleteProductDbFirst(req.params.id, {
    source: 'portal-product-delete',
  });
  await invalidateAll(req.company?.slug);
  res.json(data);
});

export const postMedia = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required' });
  // Woo disconnected → save to our server, not WordPress (which is dead).
  if (wooDisconnected()) {
    const out = saveMediaLocal({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimetype: req.file.mimetype,
    });
    return res.json(out);
  }
  const data = await uploadMedia({
    buffer: req.file.buffer,
    filename: req.file.originalname,
    mimetype: req.file.mimetype,
  });
  res.json({ id: data.id, url: data.source_url });
});

// POST /products/media/video  (multipart, field "file")
// Uploads a product video to the media library. Same storage path as an
// image — WordPress accepts mp4/webm/mov — just with a larger size limit.
// The returned URL is saved onto the product's meta_data by the portal.
const VIDEO_MIME = /^video\/(mp4|webm|quicktime|ogg|x-m4v)$/i;
export const postVideo = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required' });
  if (!VIDEO_MIME.test(req.file.mimetype || '')) {
    return res.status(422).json({
      error: `Expected a video (mp4/webm/mov) but got "${req.file.mimetype || 'unknown'}".`,
    });
  }
  if (wooDisconnected()) {
    const out = saveMediaLocal({
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mimetype: req.file.mimetype,
    });
    return res.json(out);
  }
  const data = await uploadMedia({
    buffer: req.file.buffer,
    filename: req.file.originalname,
    mimetype: req.file.mimetype,
  });
  res.json({ id: data.id, url: data.source_url });
});

// DELETE /products/media?url=...
// Removes a product image or video we stored on OUR server (saveMediaLocal
// path — see saveMediaBuffer). Called by the portal whenever a product
// video is removed or replaced, so the old file doesn't sit on disk
// forever. No-op (deleted: false) for a WordPress media URL — that's
// WordPress's own media library to manage, we never touch it.
export const deleteProductMedia = asyncHandler(async (req, res) => {
  const company = getActiveCompany();
  const key = company?._id ? String(company._id) : '';
  if (!key) return res.status(400).json({ error: 'No active company.' });
  const url = String(req.query.url || req.body?.url || '');
  const deleted = deleteProductMediaByUrl(key, url);
  res.json({ deleted });
});

// Turn a Google Drive share link into a direct-download URL. Accepts the
// common share forms and returns a URL that responds with the raw file
// bytes. Non-Drive URLs pass through unchanged so this also works as a
// generic "import image from URL".
function normalizeImageUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return '';
  // https://drive.google.com/file/d/<ID>/view?usp=sharing
  let m = url.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (m) return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  // https://drive.google.com/open?id=<ID>  or  ...uc?id=<ID>
  m = url.match(/[?&]id=([^&]+)/);
  if (m && /drive\.google\.com/.test(url)) {
    return `https://drive.google.com/uc?export=download&id=${m[1]}`;
  }
  // Google Photos / lh3 / generic image URLs — use as-is.
  return url;
}

// POST /products/media/from-url  { url, filename? }
// Imports an image from a Google Drive (or any public) link: fetches the
// bytes server-side, then uploads to the WordPress Media Library via the
// same path as a file upload, returning { id, url }.
export const postMediaFromUrl = asyncHandler(async (req, res) => {
  const src = normalizeImageUrl(req.body?.url);
  if (!src || !/^https?:\/\//i.test(src)) {
    return res.status(400).json({ error: 'A valid image URL is required.' });
  }

  let resp;
  try {
    resp = await fetch(src, {
      redirect: 'follow',
      headers: { 'User-Agent': 'BrainyBox/1.0 (+image-import)' },
    });
  } catch (e) {
    return res
      .status(502)
      .json({ error: `Could not reach the link: ${e.message}` });
  }
  if (!resp.ok) {
    return res.status(502).json({
      error: `Link returned ${resp.status}. Make sure it's shared as "Anyone with the link".`,
    });
  }

  let mimetype = (resp.headers.get('content-type') || '').split(';')[0].trim();
  // Google Drive sometimes serves an HTML interstitial (virus-scan / quota
  // warning) instead of the image for large files — detect + reject with a
  // helpful message rather than uploading a junk HTML "image".
  if (!mimetype || /^text\/html/i.test(mimetype)) {
    return res.status(422).json({
      error:
        'That link did not return an image. For Google Drive, set sharing to ' +
        '"Anyone with the link" and use a normal file share link (large files ' +
        'may show a scan warning — try a smaller image or a direct image URL).',
    });
  }
  if (!/^image\//i.test(mimetype)) {
    return res
      .status(422)
      .json({ error: `Expected an image but the link is "${mimetype}".` });
  }

  const arrayBuf = await resp.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  // ~15MB guard — WordPress upload limits + sane product-image size.
  if (buffer.length > 15 * 1024 * 1024) {
    return res
      .status(413)
      .json({ error: 'Image is larger than 15MB — please use a smaller file.' });
  }

  const ext = mimetype.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
  const filename =
    String(req.body?.filename || '').trim() ||
    `drive-import-${Date.now()}.${ext}`;

  if (wooDisconnected()) {
    const out = saveMediaLocal({ buffer, filename, mimetype });
    return res.json(out);
  }
  const data = await uploadMedia({ buffer, filename, mimetype });
  res.json({ id: data.id, url: data.source_url });
});

export const listCategories = asyncHandler(async (req, res) => {
  const data = await fetchAllCategories();
  res.json(data);
});
// DB-first so a standalone store (no WordPress) can create categories —
// this used to POST straight to Woo and 404 when it was disconnected.
// `parent` makes it a sub-category (e.g. months under "1 Year Old").
export const postCategory = asyncHandler(async (req, res) => {
  const data = await createCategoryDbFirst(req.body, { source: 'portal' });
  await invalidateAll(req.company?.slug);
  res.status(201).json(data);
});
export const patchCategory = asyncHandler(async (req, res) => {
  const data = await updateCategoryDbFirst(req.params.id, req.body, { source: 'portal' });
  await invalidateAll(req.company?.slug);
  res.json(data);
});
export const removeCategory = asyncHandler(async (req, res) => {
  const data = await deleteCategoryDbFirst(req.params.id, { source: 'portal' });
  await invalidateAll(req.company?.slug);
  res.json(data);
});

// Every filter section the catalogue already uses, with the values seen on
// products: [{ name: 'Material', values: ['Wood', 'Plastic'] }]. The
// product drawer offers these as suggestions so merchants reuse a section
// (and spell its values the same) instead of creating near-duplicates —
// each distinct name becomes its own filter section in the shop sidebar.
export const listAttributes = asyncHandler(async (req, res) => {
  const products = await cacheable('products:all', undefined, fetchAllProducts);
  const sections = new Map();
  for (const p of products || []) {
    for (const a of p.attributes || []) {
      const name = String(a?.name || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const entry = sections.get(key) || { name, values: new Map(), count: 0 };
      entry.count += 1;
      for (const opt of a.options || []) {
        const value = String(opt).trim();
        if (!value) continue;
        entry.values.set(value.toLowerCase(), value);
      }
      sections.set(key, entry);
    }
  }
  res.json(
    [...sections.values()]
      .map((s) => ({ name: s.name, values: [...s.values.values()].sort(), products: s.count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
});

export const listTags = asyncHandler(async (req, res) => {
  const data = await fetchAllTags();
  res.json(data);
});
export const postTag = asyncHandler(async (req, res) => {
  const data = await createTag(req.body);
  await invalidateAll(req.company?.slug);
  res.status(201).json(data);
});
