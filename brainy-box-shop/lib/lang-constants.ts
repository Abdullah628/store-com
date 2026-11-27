/**
 * Server-free language constants + type. Kept separate from locale.ts
 * (which imports next/headers and is server-only) so client components,
 * the edge middleware, and the UI-string dictionary can import these
 * without dragging next/headers into their bundle.
 */
export type Lang = 'en' | 'bn';
export const LANG_COOKIE = 'bb-lang';
