/**
 * Format a price string from WooCommerce as a BDT amount.
 * WC returns strings ("1234.50") to avoid floating-point loss; we
 * preserve the precision and just localise the comma grouping.
 */
/**
 * Whole-number counts (likes, views) with a FIXED locale.
 *
 * Bare `n.toLocaleString()` formats in the *runtime's* locale: the server
 * renders "1,234", but a phone set to Bengali renders "১,২৩৪". In a
 * Client Component that difference is a hydration mismatch (React #418),
 * and React answers it by throwing away the server HTML and re-rendering
 * the page in the browser. en-IN matches the grouping fmtPrice uses.
 */
const countFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export function fmtCount(value: number | null | undefined): string {
  return countFormat.format(Number(value) || 0);
}

export function fmtPrice(value: string | number | null | undefined): string {
  if (value == null || value === '') return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return `৳ ${new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
  }).format(num)}`;
}

/**
 * Format a "YYYY-MM-DD" calendar-date string (what <input type="date">
 * stores/returns) as "dd/mm/yyyy" — Bangladesh's date convention. Parses
 * the string directly (no `new Date()`) so there's no timezone drift.
 * Purely a DISPLAY helper — never changes what's stored or submitted.
 */
export function calendarDateToDMY(value: string | undefined | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/**
 * Compute the percentage off when both regular and sale prices are
 * present. Returns null when no meaningful discount exists.
 */
export function discountPct(
  regular: string | undefined,
  sale: string | undefined,
): number | null {
  if (!regular || !sale) return null;
  const r = Number(regular);
  const s = Number(sale);
  if (!Number.isFinite(r) || !Number.isFinite(s) || r <= 0 || s >= r) return null;
  return Math.round(((r - s) / r) * 100);
}

/**
 * Truncate HTML to a plain-text excerpt of N characters. We do this
 * server-side so SSR ships a clean fallback if JS is disabled.
 */
export function htmlExcerpt(html: string, max = 160): string {
  if (!html) return '';
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * Strip content-less elements from merchant rich-text HTML (short/long
 * product descriptions). WooCommerce / pasted content sometimes leaves an
 * EMPTY styled element behind — e.g. `<a></a>`, `<span> </span>`, an empty
 * `<button>` or `<p>&nbsp;</p>` — which renders as a stray bordered "pill"
 * on the product page. This removes any element whose only content is
 * whitespace / &nbsp;, while KEEPING elements that carry real content or
 * self-contained media (img / svg / iframe / br / hr / input). Runs a few
 * passes so nested empties collapse too.
 */
export function cleanRichHtml(html: string | undefined | null): string {
  let s = String(html || '');
  if (!s.trim()) return '';
  // Elements that are meaningful even when "empty".
  const KEEP = /^(img|svg|iframe|video|audio|source|br|hr|input|picture|canvas)$/i;
  // "Empty" = only whitespace, &nbsp;, zero-width chars, or <br>.
  const emptyEl =
    /<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>(?:\s|&nbsp;|&#160;|&#xA0;|​|﻿|<br\s*\/?>)*<\/\1>/g;
  for (let i = 0; i < 4; i += 1) {
    const next = s.replace(emptyEl, (match, tag) =>
      KEEP.test(tag) ? match : '',
    );
    if (next === s) break;
    s = next;
  }
  return s.trim();
}

/**
 * Hex colour → "R G B" string for our CSS custom properties. Returns
 * null when the value isn't a valid hex code so the layout can fall
 * through to the default palette without an empty `--brand-primary-rgb`.
 */
export function hexToRgbString(hex: string | undefined): string | null {
  if (!hex) return null;
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean) && !/^[0-9a-fA-F]{3}$/.test(clean))
    return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}
