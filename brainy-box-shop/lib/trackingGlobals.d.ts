// Shared ambient types for the tracking modules (ga4.ts, consent.ts,
// pixels.ts). `dataLayer` is populated by the GTM bootstrap script in
// app/layout.tsx; `fbq`/`ttq` by the Meta/TikTok pixel base scripts.
export {};

declare global {
  interface Window {
    dataLayer: unknown[];
    fbq?: (...args: unknown[]) => void;
    ttq?: {
      track: (...args: unknown[]) => void;
      load: (...args: unknown[]) => void;
      page: (...args: unknown[]) => void;
    };
  }
}
