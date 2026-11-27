/**
 * A colour name (what the merchant typed, and what shoppers read) → the
 * CSS background the swatch is drawn with.
 *
 * A shade picked off the portal's colour wheel arrives on the product as
 * `colorSwatches: { "Ocean Teal": "#0FB5A8" }` and wins outright; this
 * table is the fallback for plain names, including colours that came from
 * WooCommerce long before the picker existed.
 */
export function colorSwatch(name: string, custom?: string): string {
  const picked = String(custom || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(picked)) return picked.toUpperCase();
  return colorToSwatch(name);
}

// Map a colour name from WC to a CSS background. Falls back to a
// neutral grey so unknown colour names still render as a swatch.
export function colorToSwatch(name: string): string {
  const key = name.toLowerCase();
  const map: Record<string, string> = {
    // Longest/most specific names first — the lookup below matches on
    // substrings, so "forest green" must win over "green".
    'forest green': '#2F6B3F',
    'natural wood': '#DEB887',
    'royal blue': '#2B4C9B',
    'baby blue': '#BFD9E8',
    'sky blue': '#9EC1D0',
    'light grey': '#D3D3D3',
    'light gray': '#D3D3D3',
    'hot pink': '#E84A8A',
    'baby pink': '#F7CFD8',
    'cherry red': '#B3202B',
    'off white': '#F5F3EE',
    multicolour: 'linear-gradient(135deg,#D24332,#F5C547,#7EAD8C,#5E9BB8)',
    multicolor: 'linear-gradient(135deg,#D24332,#F5C547,#7EAD8C,#5E9BB8)',
    rainbow: 'linear-gradient(135deg,#D24332,#F5C547,#7EAD8C,#5E9BB8,#9E8FBF)',
    charcoal: '#3A3A3A',
    chocolate: '#5C3A21',
    turquoise: '#40C4C4',
    tangerine: '#F4761F',
    lavender: '#C9B8E8',
    magenta: '#C2185B',
    emerald: '#1F9E6B',
    crimson: '#B3202B',
    salmon: '#FA8072',
    maroon: '#7B2D26',
    violet: '#7A4FC0',
    silver: '#C0C0C0',
    yellow: '#F5C547',
    orange: '#E8833A',
    purple: '#9E8FBF',
    olive: '#7A8450',
    coral: '#F27059',
    peach: '#FFCBA4',
    lemon: '#F7E463',
    khaki: '#BDB76B',
    beige: '#E8DCC1',
    cream: '#F4ECDA',
    ivory: '#FFFFF0',
    lilac: '#D7BDE2',
    amber: '#F0A500',
    brown: '#8B5A2B',
    black: '#0F0F0F',
    white: '#FFFFFF',
    green: '#7EAD8C',
    blue: '#5E9BB8',
    navy: '#274C77',
    pink: '#F2A5B5',
    teal: '#1B7B91',
    mint: '#B8E6D0',
    sage: '#A8C8B4',
    lime: '#A8CF45',
    gold: '#D4AF37',
    plum: '#6B3A5B',
    aqua: '#7FD8D8',
    tan: '#D2B48C',
    red: '#D24332',
    grey: '#A0A0A0',
    gray: '#A0A0A0',
    mustard: '#D69447',
    terracotta: '#C95A3A',
    rust: '#C95A3A',
  };
  for (const [k, v] of Object.entries(map)) {
    if (key.includes(k)) return v;
  }
  return '#D3D3D3';
}
