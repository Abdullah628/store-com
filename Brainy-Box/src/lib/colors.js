// The colours a merchant can pick for a product. Names are what get saved
// on the product's "Color" attribute — they become the shop's Colour
// filter and the label a shopper reads — so they stay human-readable. The
// hex is only the swatch we draw.
//
// A colour that isn't on this list is fine too: the picker lets the
// merchant choose any shade from the colour wheel and name it, and that
// name→hex pair travels to the storefront on the product's meta so the
// swatch matches exactly (see productAttributes.js).
export const COLOR_PALETTE = [
  // Reds / pinks
  { name: 'Red', hex: '#D24332' },
  { name: 'Cherry Red', hex: '#B3202B' },
  { name: 'Coral', hex: '#F27059' },
  { name: 'Salmon', hex: '#FA8072' },
  { name: 'Peach', hex: '#FFCBA4' },
  { name: 'Pink', hex: '#F2A5B5' },
  { name: 'Baby Pink', hex: '#F7CFD8' },
  { name: 'Hot Pink', hex: '#E84A8A' },
  { name: 'Magenta', hex: '#C2185B' },
  { name: 'Maroon', hex: '#7B2D26' },
  // Oranges / yellows
  { name: 'Orange', hex: '#E8833A' },
  { name: 'Tangerine', hex: '#F4761F' },
  { name: 'Amber', hex: '#F0A500' },
  { name: 'Mustard', hex: '#D69447' },
  { name: 'Yellow', hex: '#F5C547' },
  { name: 'Lemon', hex: '#F7E463' },
  { name: 'Gold', hex: '#D4AF37' },
  // Greens
  { name: 'Green', hex: '#7EAD8C' },
  { name: 'Lime', hex: '#A8CF45' },
  { name: 'Mint', hex: '#B8E6D0' },
  { name: 'Sage', hex: '#A8C8B4' },
  { name: 'Olive', hex: '#7A8450' },
  { name: 'Forest Green', hex: '#2F6B3F' },
  { name: 'Emerald', hex: '#1F9E6B' },
  { name: 'Teal', hex: '#1B7B91' },
  // Blues
  { name: 'Sky Blue', hex: '#9EC1D0' },
  { name: 'Baby Blue', hex: '#BFD9E8' },
  { name: 'Blue', hex: '#5E9BB8' },
  { name: 'Royal Blue', hex: '#2B4C9B' },
  { name: 'Navy', hex: '#274C77' },
  { name: 'Turquoise', hex: '#40C4C4' },
  { name: 'Aqua', hex: '#7FD8D8' },
  // Purples
  { name: 'Purple', hex: '#9E8FBF' },
  { name: 'Violet', hex: '#7A4FC0' },
  { name: 'Lavender', hex: '#C9B8E8' },
  { name: 'Lilac', hex: '#D7BDE2' },
  { name: 'Plum', hex: '#6B3A5B' },
  // Browns / neutrals
  { name: 'Brown', hex: '#8B5A2B' },
  { name: 'Chocolate', hex: '#5C3A21' },
  { name: 'Tan', hex: '#D2B48C' },
  { name: 'Natural Wood', hex: '#DEB887' },
  { name: 'Beige', hex: '#E8DCC1' },
  { name: 'Cream', hex: '#F4ECDA' },
  { name: 'Ivory', hex: '#FFFFF0' },
  { name: 'Khaki', hex: '#BDB76B' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Off White', hex: '#F5F3EE' },
  { name: 'Light Grey', hex: '#D3D3D3' },
  { name: 'Grey', hex: '#A0A0A0' },
  { name: 'Charcoal', hex: '#3A3A3A' },
  { name: 'Black', hex: '#0F0F0F' },
  { name: 'Silver', hex: '#C0C0C0' },
  // Mixed
  { name: 'Rainbow', hex: 'linear-gradient(135deg,#D24332,#F5C547,#7EAD8C,#5E9BB8,#9E8FBF)' },
  { name: 'Multicolour', hex: 'linear-gradient(135deg,#D24332,#F5C547,#7EAD8C,#5E9BB8)' },
  { name: 'Transparent', hex: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%) 50% / 10px 10px' },
];

/** "#abc" / "abcdef" → "#AABBCC"; anything else → ''. */
export function normalizeHex(value) {
  const raw = String(value || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return `#${raw.split('').map((c) => c + c).join('').toUpperCase()}`;
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw.toUpperCase()}`;
  return '';
}

// Swatch for a colour name: the merchant's own picked shade wins, then the
// palette, then the same substring match the storefront uses so a name
// like "Light Blue" still draws something sensible.
export function swatchFor(name, customHex = '') {
  const picked = normalizeHex(customHex);
  if (picked) return picked;
  const key = String(name || '').trim().toLowerCase();
  if (!key) return '#D3D3D3';
  const exact = COLOR_PALETTE.find((c) => c.name.toLowerCase() === key);
  if (exact) return exact.hex;
  const partial = COLOR_PALETTE.find((c) => key.includes(c.name.toLowerCase()));
  return partial ? partial.hex : '#D3D3D3';
}

// The attribute name the storefront looks for. WooCommerce stores it as a
// plain product attribute called "Color".
export const COLOR_ATTRIBUTE = 'Color';
// Product meta key holding { "Colour name": "#HEX" } for colours the
// merchant picked off the wheel.
export const COLOR_SWATCH_META_KEY = '_bb_color_swatches';
// Product meta key holding { "Colour name": "image-file.jpg" } — which
// photo the storefront shows when a shopper picks that colour.
export const COLOR_IMAGE_META_KEY = '_bb_color_images';
