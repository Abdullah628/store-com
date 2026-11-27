import { asyncHandler } from '../middleware/asyncHandler.js';
import { ProductSeo } from '../models/productSeo.model.js';
import { Company } from '../models/company.model.js';
import { getActiveCompany } from '../utils/tenantContext.js';
import {
  findProductForEditorBySlug as getProductBySlug,
  findProductForEditorById as getProductById,
} from '../services/storefrontProduct.service.js';
import { runAi, aiErrorMessage } from '../services/aiAssist.service.js';
import { validateJsonLdOrThrow } from '../utils/jsonLd.js';

// Portal-side CRUD for per-product SEO. All endpoints run inside the
// tenant context (the routes are mounted under `requireAuth`).
//
// The merchant uploads / edits via the storefront-settings sub-page
// for any product. We persist the override here; the public
// storefront merges it at read time.

function activeCompanyId(req) {
  const company =
    req.activeCompany || getActiveCompany() || req.user?.activeCompany;
  if (!company) {
    const err = new Error('No active company');
    err.status = 400;
    throw err;
  }
  return String(company._id || company.id || company);
}

function shape(doc) {
  if (!doc) return null;
  return {
    id: String(doc._id),
    wooProductId: doc.wooProductId,
    productSlug: doc.productSlug || '',
    seoTitle: doc.seoTitle || '',
    seoDescription: doc.seoDescription || '',
    focusKeyword: doc.focusKeyword || '',
    keywords: doc.keywords || '',
    ogImageUrl: doc.ogImageUrl || '',
    gtin: doc.gtin || '',
    mpn: doc.mpn || '',
    brand: doc.brand || '',
    googleProductCategory: doc.googleProductCategory || '',
    faqs: Array.isArray(doc.faqs)
      ? doc.faqs.map((f) => ({ question: f.question, answer: f.answer }))
      : [],
    robots: doc.robots || 'index,follow',
    customJsonLd: doc.customJsonLd || '',
    updatedAt: doc.updatedAt,
  };
}

function pick(body) {
  const out = {};
  const fields = [
    'seoTitle',
    'seoDescription',
    'focusKeyword',
    'keywords',
    'ogImageUrl',
    'gtin',
    'mpn',
    'brand',
    'googleProductCategory',
    'robots',
  ];
  for (const f of fields) {
    if (body[f] != null) out[f] = String(body[f]).trim();
  }
  if (Array.isArray(body.faqs)) {
    out.faqs = body.faqs
      .map((f) => ({
        question: String(f.question || '').trim(),
        answer: String(f.answer || '').trim(),
      }))
      .filter((f) => f.question && f.answer)
      .slice(0, 12);
  }
  // Validate + normalize pasted custom JSON-LD (throws 400 on bad input).
  if (body.customJsonLd != null) {
    out.customJsonLd = validateJsonLdOrThrow(body.customJsonLd);
  }
  return out;
}

// GET /api/products/seo?slug=<slug>
// Returns the override for the given product. Empty doc if not yet
// configured — the portal can render the editor with placeholders.
export const getProductSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const { slug, wooProductId } = req.query;

  let product = null;
  if (slug) product = await getProductBySlug(String(slug));
  else if (wooProductId)
    product = await getProductById(Number(wooProductId));
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const doc = await ProductSeo.findOne({
    companyId,
    wooProductId: product.id,
  });

  res.json({
    product: {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      images: product.images.slice(0, 1),
    },
    seo: shape(doc) || {
      wooProductId: product.id,
      productSlug: product.slug,
      seoTitle: '',
      seoDescription: '',
      focusKeyword: '',
      keywords: '',
      ogImageUrl: '',
      gtin: '',
      mpn: '',
      brand: '',
      googleProductCategory: '',
      faqs: [],
      robots: 'index,follow',
      customJsonLd: '',
    },
  });
});

// PUT /api/products/seo/:wooProductId
// Upsert. Writing all fields blank effectively clears the override.
export const upsertProductSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const wooProductId = Number(req.params.wooProductId);
  if (!Number.isFinite(wooProductId)) {
    return res.status(400).json({ error: 'Invalid wooProductId.' });
  }
  const product = await getProductById(wooProductId);
  if (!product) {
    return res.status(404).json({ error: 'Product not found.' });
  }

  const update = {
    ...pick(req.body),
    productSlug: product.slug,
  };

  const doc = await ProductSeo.findOneAndUpdate(
    { companyId, wooProductId },
    { $set: update, $setOnInsert: { companyId, wooProductId } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );

  res.json({ seo: shape(doc) });
});

// DELETE /api/products/seo/:wooProductId
// Removes the override entirely — product falls back to auto-generated
// SEO. Useful when the merchant changes their mind.
export const deleteProductSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const wooProductId = Number(req.params.wooProductId);
  await ProductSeo.deleteOne({ companyId, wooProductId });
  res.json({ ok: true });
});

// POST /api/products/seo/:wooProductId/suggest
// AI-generate all SEO fields (title, description, focus keyword,
// keywords, brand) + a few FAQ Q&As from the product's own name, price,
// description, tags and categories. Returns a suggestion object the
// portal can drop into the editor (merchant reviews before saving).
export const suggestProductSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const company = await Company.findById(companyId);
  const wooProductId = Number(req.params.wooProductId);
  const product = await getProductById(wooProductId);
  if (!product) return res.status(404).json({ error: 'Product not found.' });
  // Optional merchant steer — e.g. "focus on the safety angle for
  // first-time parents" or "target the Chittagong market". Appended to the
  // prompt verbatim; the JSON-shape instructions above still apply.
  const instruction = String(req.body?.instruction || '').trim().slice(0, 500);

  const stripHtml = (s) =>
    String(s || '')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1500);
  const price = product.salePrice || product.price || product.regularPrice || '';
  const cats = (product.categories || []).map((c) => c.name).filter(Boolean);
  const tags = (product.tags || []).map((t) => t.name).filter(Boolean);

  const system =
    'You are a senior e-commerce SEO specialist for a warm, playful kids & ' +
    'baby toy brand. Generate search-optimised metadata for ONE product page. ' +
    'Write for real shoppers AND search engines: natural, benefit-led, no ' +
    'keyword stuffing.' +
    (company?.seoLocation
      ? ` The store primarily serves ${company.seoLocation} — weave in local intent where natural.`
      : '') +
    '\nReturn ONLY valid JSON with this exact shape: ' +
    '{"seoTitle": string (<=60 chars, include the product + a key benefit), ' +
    '"seoDescription": string (<=155 chars, compelling, action-oriented), ' +
    '"focusKeyword": string (the single best primary keyword), ' +
    '"keywords": string (8-12 comma-separated head + long-tail + local terms), ' +
    '"brand": string (the brand name, or the store name if unknown), ' +
    '"mpn": string (a manufacturer part number ONLY if one is obvious from the ' +
    'data, e.g. the SKU; otherwise return ""), ' +
    '"googleProductCategory": string (the best-fitting Google Product Taxonomy ' +
    'path for this item, e.g. "Toys & Games > Toys > Educational Toys"), ' +
    '"faqs": [{"question": string, "answer": string}] (3-5 buyer questions ' +
    'with helpful, honest answers — safety, age, materials, care, delivery)}.' +
    '\nNEVER invent a GTIN/barcode — there is no GTIN field; leave real ' +
    'barcodes to the merchant.';

  const user =
    `Store/brand: ${company?.name || 'the store'}.\n` +
    `Product name: ${product.name}.\n` +
    (price ? `Price: ৳${price}.\n` : '') +
    (product.sku ? `SKU: ${product.sku}.\n` : '') +
    (cats.length ? `Categories: ${cats.join(', ')}.\n` : '') +
    (tags.length ? `Tags: ${tags.join(', ')}.\n` : '') +
    (product.shortDescription
      ? `Short description: ${stripHtml(product.shortDescription)}\n`
      : '') +
    (product.description
      ? `Full description: ${stripHtml(product.description)}\n`
      : '') +
    (instruction ? `Extra instruction from the merchant: ${instruction}\n` : '') +
    'Generate the SEO JSON now.';

  try {
    const { provider, data } = await runAi(company, {
      system,
      user,
      json: true,
      maxTokens: 900,
    });
    const out = {
      seoTitle: String(data?.seoTitle || '').slice(0, 70),
      seoDescription: String(data?.seoDescription || '').slice(0, 180),
      focusKeyword: String(data?.focusKeyword || '').slice(0, 80),
      keywords: String(data?.keywords || '').slice(0, 400),
      brand: String(data?.brand || company?.name || '').slice(0, 120),
      // MPN: prefer the model's value, fall back to the SKU. GTIN is left
      // empty on purpose — a fabricated barcode is worse than none.
      mpn: String(data?.mpn || product.sku || '').slice(0, 120),
      googleProductCategory: String(data?.googleProductCategory || '').slice(0, 200),
      // OG image defaults to the product's own featured image so social /
      // WhatsApp previews always have a picture without manual work.
      ogImageUrl: product.images?.[0]?.src || '',
      faqs: Array.isArray(data?.faqs)
        ? data.faqs
            .map((f) => ({
              question: String(f.question || '').trim().slice(0, 200),
              answer: String(f.answer || '').trim().slice(0, 1500),
            }))
            .filter((f) => f.question && f.answer)
            .slice(0, 8)
        : [],
    };
    res.json({ provider, suggestion: out });
  } catch (err) {
    res.status(err.status || 502).json({ error: aiErrorMessage(err) });
  }
});

// GET /api/products/seo
// Optional bulk list — for a portal overview page showing which
// products have SEO configured. Lightweight: just ids + flags.
export const listProductSeo = asyncHandler(async (req, res) => {
  const companyId = activeCompanyId(req);
  const items = await ProductSeo.find({ companyId })
    .select('wooProductId productSlug seoTitle focusKeyword robots updatedAt')
    .lean();
  res.json({ items });
});
