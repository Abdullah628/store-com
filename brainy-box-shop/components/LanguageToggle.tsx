'use client';

import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import { useCallback } from 'react';

/**
 * EN / বাংলা language switch. Sets ?lang= on the current URL (the
 * middleware also writes a cookie so the choice sticks). Server
 * Components read the language and render English or Bangla content
 * accordingly, falling back to English per-field where Bangla is blank.
 */
export default function LanguageToggle({ current }: { current: 'en' | 'bn' }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();

  const switchTo = useCallback(
    (lang: 'en' | 'bn') => {
      if (lang === current) return;
      const qs = new URLSearchParams(params.toString());
      qs.set('lang', lang);
      router.push(`${pathname}?${qs.toString()}`);
      router.refresh();
    },
    [current, params, pathname, router],
  );

  return (
    <div
      className="inline-flex shrink-0 overflow-hidden rounded-full border border-ink-200 text-[11px] font-semibold sm:text-xs"
      role="group"
      aria-label="Language"
    >
      <button
        type="button"
        onClick={() => switchTo('en')}
        aria-pressed={current === 'en'}
        className={`px-2 py-1 transition sm:px-2.5 ${
          current === 'en'
            ? 'bg-ink-900 text-white'
            : 'bg-white text-ink-600 hover:bg-ink-100'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => switchTo('bn')}
        aria-pressed={current === 'bn'}
        className={`px-2 py-1 transition sm:px-2.5 ${
          current === 'bn'
            ? 'bg-ink-900 text-white'
            : 'bg-white text-ink-600 hover:bg-ink-100'
        }`}
      >
        বাংলা
      </button>
    </div>
  );
}
