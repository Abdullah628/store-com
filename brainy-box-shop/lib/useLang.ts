'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { LANG_COOKIE, type Lang } from './lang-constants';
import { uiT } from './ui-i18n';

/**
 * Client-side active language. Reads ?lang= from the URL first (the
 * toggle sets it), then the bb-lang cookie the middleware persists.
 * Lets 'use client' components translate their static UI without
 * threading the language through props from the server.
 *
 * SSR-safe: starts at 'en' on the server / first paint, then syncs to
 * the real value after mount. Static UI strings only, so a one-frame
 * English flash before hydration is harmless.
 */
export function useLang(): Lang {
  const params = useSearchParams();
  const [lang, setLang] = useState<Lang>('en');

  useEffect(() => {
    const fromUrl = params.get('lang');
    if (fromUrl === 'bn' || fromUrl === 'en') {
      setLang(fromUrl);
      return;
    }
    try {
      const m = document.cookie.match(
        new RegExp(`(?:^|; )${LANG_COOKIE}=(bn|en)`),
      );
      if (m) setLang(m[1] === 'bn' ? 'bn' : 'en');
    } catch {
      /* ignore */
    }
  }, [params]);

  return lang;
}

// Convenience: the translator bound to the current client language.
export function useUiT() {
  return uiT(useLang());
}
