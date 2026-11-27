import { asyncHandler } from '../../middleware/asyncHandler.js';
import { fetchAllProducts } from '../../services/woo.service.js';
import {
  createProductDbFirst,
  updateProductDbFirst,
  deleteProductDbFirst,
} from '../../services/writeback/productWrite.service.js';
import { invalidate } from '../../utils/cache.js';
import { escapeRegex, paginate } from '../../utils/agentHelpers.js';

const invalidateAll = () =>
  Promise.all([invalidate('products:'), invalidate('dashboard:')]);

function stockStateOf(p) {
  if (p.stock_status === 'outofstock') return 'out';
  if (p.manage_stock && Number(p.stock_quantity) > 0 && Number(p.stock_quantity) <= 5) {
    return 'low';
  }
  return 'in';
}

// Minimal projection for list results — a voice agent asking "do you have
// wooden trucks under 1000 taka" doesn't need description/meta_data/every
// image. GET /agent/products/:id returns the full object when the agent
// actually needs the details of ONE product.
function shapeProductSummary(p) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    sku: p.sku,
    status: p.status,
    price: p.price,
    regular_price: p.regular_price,
    sale_price: p.sale_price,
    stock_status: p.stock_status,
    stock_quantity: p.stock_quantity,
    image: p.images?.[0]?.src || '',
    categories: (p.categories || []).map((c) => c.name),
  };
}

// GET /agent/products — filters/paginates SERVER-SIDE (the portal's own
// product list fetches everything and filters client-side; that's fine for
// a browser, wasteful for a token-metered caller). Available to both admin
// and customer scope — the catalog itself isn't sensitive.
export const listAgentProducts = asyncHandler(async (req, res) => {
  const all = await fetchAllProducts();
  const { q, status, category, stock, minPrice, maxPrice, page = '1', perPage = '20' } = req.query;

  let items = all;
  if (status) items = items.filter((p) => p.status === status);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    items = items.filter((p) => re.test(p.name || '') || re.test(p.sku || ''));
  }
  if (category) {
    const cat = String(category).toLowerCase();
    items = items.filter((p) =>
      (p.categories || []).some((c) => c.slug === cat || String(c.id) === cat),
    );
  }
  if (stock) items = items.filter((p) => stockStateOf(p) === stock);
  if (minPrice) items = items.filter((p) => Number(p.price || 0) >= Number(minPrice));
  if (maxPrice) items = items.filter((p) => Number(p.price || 0) <= Number(maxPrice));

  const result = paginate(items, page, perPage);
  res.json({
    count: result.total,
    page: result.page,
    perPage: result.perPage,
    totalPages: result.totalPages,
    items: result.items.map(shapeProductSummary),
  });
});

// GET /agent/products/:id — accepts a Woo id or an exact SKU, whichever the
// agent has on hand. Full object (not the trimmed list projection).
export const getAgentProduct = asyncHandler(async (req, res) => {
  const items = await fetchAllProducts();
  const idNum = Number(req.params.id);
  const p =
    items.find((x) => x.id === idNum) ||
    items.find((x) => x.sku === req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  res.json(p);
});

export const createAgentProduct = asyncHandler(async (req, res) => {
  const data = await createProductDbFirst(req.body || {}, {
    source: 'agent-product-create',
  });
  await invalidateAll();
  res.status(201).json(data);
});

export const updateAgentProduct = asyncHandler(async (req, res) => {
  const data = await updateProductDbFirst(req.params.id, req.body || {}, {
    source: 'agent-product-update',
  });
  await invalidateAll();
  res.json(data);
});

// Archive (Woo's "delete" is itself a soft trash unless forced) — same
// underlying call the portal's own delete button uses.
export const deleteAgentProduct = asyncHandler(async (req, res) => {
  const data = await deleteProductDbFirst(req.params.id, {
    source: 'agent-product-delete',
  });
  await invalidateAll();
  res.json(data);
});
