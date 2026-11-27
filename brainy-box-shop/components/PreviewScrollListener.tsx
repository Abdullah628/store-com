'use client';

import { useEffect } from 'react';

/**
 * When the storefront is embedded in the portal's page-editor preview
 * iframe, the editor posts `{ type: 'bb-preview-scroll', section }`
 * whenever the merchant focuses a section's fields. We scroll the
 * matching `[data-bb-section]` element into view so the preview follows
 * what they're editing. No-op outside the editor (no messages arrive).
 */
export default function PreviewScrollListener() {
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      const data = e.data;
      if (!data || data.type !== 'bb-preview-scroll' || !data.section) return;
      const el = document.querySelector<HTMLElement>(
        `[data-bb-section="${String(data.section).replace(/[^a-zA-Z0-9_-]/g, '')}"]`,
      );
      if (!el) return;
      // Scroll so the section sits just below the sticky site header
      // (scrollIntoView alone hides the top under the fixed header,
      // which makes the next section appear to be the target).
      const header = document.querySelector<HTMLElement>('header');
      const offset = (header?.offsetHeight || 72) + 16;
      const top = window.scrollY + el.getBoundingClientRect().top - offset;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return null;
}
