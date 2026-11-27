'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPageView } from '@/lib/tracking';

/**
 * page_view (GA4 + Meta PageView + TikTok page) on every client-side
 * route change. App Router doesn't fire a traditional full-page load on
 * navigation, so GTM's own automatic page_view trigger — and the Meta/
 * TikTok base scripts' own auto-firing PageView — only see the FIRST
 * load; every subsequent client-side nav needs an explicit push.
 * Mounted once in the root layout; `useSearchParams()` requires a
 * Suspense boundary during static rendering, so the caller wraps this
 * in `<Suspense>`.
 */
export default function GtmPageView() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const qs = searchParams.toString();
    trackPageView(qs ? `${pathname}?${qs}` : pathname, document.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams]);

  return null;
}
