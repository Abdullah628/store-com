/**
 * Bangladeshi mobile numbers: 11 digits, "01" followed by an operator
 * code (3-9) — e.g. 01712345678. Also accepts the number written with
 * its country code (+880 / 880) or with spaces/dashes — both are
 * stripped before matching, so "+880 1712-345678" and "01712345678"
 * validate the same way.
 */
const BD_LOCAL_RE = /^01[3-9]\d{8}$/;

export function normalizeBdPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.startsWith('880') ? `0${digits.slice(3)}` : digits;
}

export function isValidBdPhone(raw: string): boolean {
  return BD_LOCAL_RE.test(normalizeBdPhone(raw));
}
