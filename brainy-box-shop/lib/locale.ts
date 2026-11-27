import { cookies, headers } from 'next/headers';
import { LANG_COOKIE, type Lang } from './lang-constants';

// Re-export so existing server-side importers of './locale' keep working.
export { LANG_COOKIE };
export type { Lang };

/**
 * The active storefront language for this request. Resolution order:
 *   1. ?lang=bn|en in the URL (takes precedence, set by the toggle link)
 *   2. the bb-lang cookie (remembers the visitor's last choice)
 *   3. 'en' default
 *
 * Server-only (reads next/headers). The middle layer reads the URL from
 * the `x-bb-url` / referer header that Next exposes; when unavailable we
 * fall back to the cookie, which the toggle always sets too.
 */
export async function currentLang(): Promise<Lang> {
  // URL query — the toggle links carry ?lang=…
  try {
    const h = await headers();
    const url = h.get('x-url') || h.get('referer') || '';
    const m = url.match(/[?&]lang=(bn|en)\b/i);
    if (m) return m[1].toLowerCase() === 'bn' ? 'bn' : 'en';
  } catch {
    /* ignore */
  }
  // Cookie fallback.
  try {
    const c = await cookies();
    const v = c.get(LANG_COOKIE)?.value;
    if (v === 'bn') return 'bn';
  } catch {
    /* ignore */
  }
  return 'en';
}
