// Shared number/date formatting for the dashboard charts. Dates follow the
// app-wide dd/mm/yyyy convention (see utils/datetime.js) and are read straight
// off the 'YYYY-MM-DD' / 'YYYY-MM' bucket keys the backend sends — never via
// `new Date()`, so a bucket can't shift by a day with the browser's timezone.

/** 12,345 */
export const fmtInt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(Number(n) || 0);

/** 1,234.57 (fixed decimals) */
export const fmtDec = (n, dp = 2) =>
  new Intl.NumberFormat(undefined, {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  }).format(Number(n) || 0);

/** 1.2k / 3.4M — for cramped axis ticks. */
export function fmtCompact(n) {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(Math.round(v));
}

/** Axis tick: 'YYYY-MM-DD' → 'dd/mm', 'YYYY-MM' → 'mm/yy'. */
export function axisLabel(period) {
  const p = String(period || '');
  if (p.length >= 10) return `${p.slice(8, 10)}/${p.slice(5, 7)}`;
  if (p.length >= 7) return `${p.slice(5, 7)}/${p.slice(2, 4)}`;
  return p;
}

/** Tooltip / caption: 'YYYY-MM-DD' → 'dd/mm/yyyy', 'YYYY-MM' → 'mm/yyyy'. */
export function fullLabel(period) {
  const p = String(period || '');
  if (p.length >= 10) return `${p.slice(8, 10)}/${p.slice(5, 7)}/${p.slice(0, 4)}`;
  if (p.length >= 7) return `${p.slice(5, 7)}/${p.slice(0, 4)}`;
  return p;
}

/** Chart tooltip chrome shared by every dashboard chart (light + dark). */
export const tooltipShell = (isDark) => ({
  background: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
  borderColor: isDark ? 'rgba(51,65,85,0.6)' : 'rgba(226,232,240,0.8)',
  color: isDark ? '#e2e8f0' : '#0f172a',
});
