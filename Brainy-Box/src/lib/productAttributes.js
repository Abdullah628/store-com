import {
  COLOR_ATTRIBUTE,
  COLOR_SWATCH_META_KEY,
  COLOR_IMAGE_META_KEY,
  normalizeHex,
} from './colors.js';

/**
 * Colours ⇄ the product's "Color" attribute.
 *
 * WooCommerce has no dedicated colour field — colours live as a product
 * attribute named "Color", which is exactly what the storefront reads for
 * the shop's Colour filter and the swatches under the product image.
 *
 * The attribute only holds NAMES (they're shopper-facing and drive the
 * filter). A colour picked off the colour wheel also has a hex, which
 * rides along on the product's meta under `_bb_color_swatches` as
 * { "Colour name": "#HEX" } so the storefront can draw that exact shade.
 */
export function isColorAttribute(a) {
  return /^colou?r$/i.test(String(a?.name || '').trim());
}

function readSwatchMap(product) {
  const raw = (product?.meta_data || []).find((m) => m?.key === COLOR_SWATCH_META_KEY)?.value;
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    for (const [name, hex] of Object.entries(parsed)) {
      const clean = normalizeHex(hex);
      if (clean) out[String(name)] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

/** The colours saved on a product: [{ name, hex }] in the merchant's order. */
export function readColors(product) {
  const attr = (product?.attributes || []).find(isColorAttribute);
  const swatches = readSwatchMap(product);
  return (attr?.options || [])
    .map((o) => String(o).trim())
    .filter(Boolean)
    .map((name) => ({ name, hex: swatches[name] || '' }));
}

// Names only, de-duplicated case-insensitively, order preserved.
function uniqueColors(colors) {
  const seen = new Set();
  return (colors || [])
    .map((c) => (typeof c === 'string' ? { name: c, hex: '' } : c || {}))
    .map((c) => ({ name: String(c.name || '').trim(), hex: normalizeHex(c.hex) }))
    .filter((c) => {
      if (!c.name) return false;
      const key = c.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * The attributes to save: every other attribute the product already had
 * (Type, Material, …) untouched, plus Color when colours are picked.
 * `visible` puts it on the storefront; it is NOT a WooCommerce variation
 * attribute — a simple product can still offer colours to choose from.
 */
export function buildAttributes(form) {
  // A section with no values would render as an empty filter group in the
  // shop, so half-finished ones are dropped rather than published.
  const others = (form?.otherAttributes || [])
    .map((a) => ({
      ...a,
      name: String(a?.name || '').trim(),
      options: (a?.options || []).map((o) => String(o).trim()).filter(Boolean),
      // `visible` is what puts a section in the shop's filter sidebar.
      visible: a?.visible !== false,
    }))
    .filter((a) => a.name && a.options.length > 0)
    .map((a, i) => ({ ...a, position: i }));
  const colors = uniqueColors(form?.colors);
  if (colors.length === 0) return others;
  return [
    ...others,
    {
      id: 0, // 0 = product-level attribute, not a global taxonomy
      name: COLOR_ATTRIBUTE,
      position: others.length,
      visible: true,
      variation: false,
      options: colors.map((c) => c.name),
    },
  ];
}

/**
 * The meta entry carrying hand-picked shades, or a cleared one when no
 * colour needs a custom hex (so an old map never lingers).
 */
export function buildColorSwatchMeta(form) {
  const map = {};
  for (const c of uniqueColors(form?.colors)) {
    if (c.hex) map[c.name] = c.hex;
  }
  return {
    key: COLOR_SWATCH_META_KEY,
    value: Object.keys(map).length ? JSON.stringify(map) : '',
  };
}

/**
 * Which photo belongs to which colour.
 *
 * Images are matched by FILE NAME, not by URL or position: the storefront
 * serves the same file from a different host, and images get reordered —
 * both of which would break a URL or index. Stored as
 * { "Sky Blue": "hand-bell-blue.png" }, one photo per colour.
 */
export function imageKey(src) {
  const clean = String(src || '').split(/[?#]/)[0];
  const name = clean.split('/').pop() || '';
  return name.trim().toLowerCase();
}

export function readColorImages(product) {
  const raw = (product?.meta_data || []).find((m) => m?.key === COLOR_IMAGE_META_KEY)?.value;
  if (!raw) return {};
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [colour, file] of Object.entries(parsed)) {
      const key = imageKey(file);
      if (key) out[String(colour)] = key;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The meta entry pairing colours with photos, dropping any pair whose
 * colour or photo has since been removed — a stale pair would leave the
 * shopper clicking a colour that jumps nowhere.
 */
export function buildColorImageMeta(form) {
  const colours = new Set(
    (form?.colors || [])
      .map((c) => (typeof c === 'string' ? c : c?.name))
      .map((n) => String(n || '').trim())
      .filter(Boolean),
  );
  const files = new Set((form?.images || []).map((img) => imageKey(img?.src)).filter(Boolean));
  const map = {};
  for (const [colour, file] of Object.entries(form?.colorImages || {})) {
    if (colours.has(colour) && files.has(file)) map[colour] = file;
  }
  return {
    key: COLOR_IMAGE_META_KEY,
    value: Object.keys(map).length ? JSON.stringify(map) : '',
  };
}

/**
 * Assign a colour to an image, keeping it one-to-one: the colour leaves
 * whatever photo it was on, and that photo gives up any colour it had.
 * Passing an empty colour just clears the photo.
 */
export function assignColorToImage(colorImages, colour, file) {
  const next = {};
  for (const [c, f] of Object.entries(colorImages || {})) {
    if (c === colour || f === file) continue; // drop both sides of the swap
    next[c] = f;
  }
  if (colour && file) next[colour] = file;
  return next;
}

/** The colour currently shown on this image, or '' if none. */
export function colorOfImage(colorImages, src) {
  const key = imageKey(src);
  const hit = Object.entries(colorImages || {}).find(([, f]) => f === key);
  return hit ? hit[0] : '';
}
