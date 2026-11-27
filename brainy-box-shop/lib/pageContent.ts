import type { PageContent } from './types';
import { getPageContent } from './api';
import { currentLang } from './locale';
import { mergeSection } from './pageContentMerge';

/**
 * Server-side helper to fetch a page's content and return a typed
 * accessor pair. Callers pass a slug + a default sections object;
 * we fetch the merchant overrides (if any) and return:
 *
 *   · sections — fully merged (override wins over default)
 *   · page     — the raw doc (so callers can read seo, blocks, etc.)
 *
 * Pattern:
 *
 *   const { sections, page } = await loadPageContent('home', {
 *     hero: {
 *       title: 'Play with Purpose',
 *       subtitle: 'Learn with Joy',
 *       ...
 *     },
 *   });
 *   <Hero title={sections.hero.title} ... />
 *
 * No throws — backend errors just fall through to defaults so the
 * page always renders.
 */
export async function loadPageContent<T extends Record<string, Record<string, unknown>>>(
  slug: string,
  defaults: T,
): Promise<{ sections: T; page: PageContent | null }> {
  const [page, lang] = await Promise.all([
    getPageContent(slug).catch(() => null),
    currentLang(),
  ]);

  const out: Record<string, Record<string, unknown>> = {};
  for (const sectionId of Object.keys(defaults)) {
    const def = defaults[sectionId] || {};
    const en = (page?.sections?.[sectionId] as Record<string, unknown>) || {};
    const bn =
      lang === 'bn' ? (page?.sectionsBn?.[sectionId] as Record<string, unknown>) || {} : null;
    out[sectionId] = mergeSection(def, en, bn);
  }

  return { sections: out as T, page };
}
