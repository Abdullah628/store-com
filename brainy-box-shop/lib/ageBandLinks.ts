import type { Category } from './types';

export interface AgeBandLink {
  label?: string;
  categories?: string[];
  href?: string;
}

type Range = [number, number];

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

// An age range in months read from text such as "0-12 months", "1 year
// old+", "1-2 years", "2-years" or Bangla "০-১২ মাস" / "১ বছর+". A single
// year count means that year of age: "1 year old" is 12–24 months.
function ageRange(text?: string | null): Range | null {
  if (!text) return null;
  const s = text.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).toLowerCase();
  const months = s.match(/(\d+)\s*[-–—_]\s*(\d+)\s*[-_]?\s*(?:months?|মাস)/);
  if (months) return [Number(months[1]), Number(months[2])];
  const years = s.match(/(\d+)\s*[-–—_]\s*(\d+)\+?\s*[-_]?\s*(?:years?|yrs?|বছর)/);
  if (years) return [Number(years[1]) * 12, Number(years[2]) * 12];
  const year = s.match(/(\d+)\s*[-_]?\s*(?:years?|yrs?|বছর)/);
  if (year) return [Number(year[1]) * 12, Number(year[1]) * 12 + 12];
  return null;
}

// Old home-page circles linked to `…/categories?age=…`; those (and a bare
// /shop link) get the automatic age filter instead of being used as-is.
function autoLinkable(href: string) {
  if (!href) return true;
  try {
    const url = new URL(href, 'https://x.invalid');
    const path = url.pathname.replace(/\/+$/, '');
    return url.searchParams.has('age') || (path === '/shop' && !url.search);
  } catch {
    return false;
  }
}

function ageParam(href: string) {
  try {
    return new URL(href, 'https://x.invalid').searchParams.get('age');
  } catch {
    return null;
  }
}

/** Where an age circle goes, and how many toys it opens. */
export interface AgeBandTarget {
  href: string;
  /** Toys in the matched age categories; null for a custom link. */
  count: number | null;
}

/**
 * Returns a function resolving an age circle to its link — always into
 * /shop filtered by age categories — and the number of toys there:
 *
 *   1. categories picked for the circle in the portal, else
 *   2. its custom link, when it's a real one (not an old `?age=` link), else
 *   3. the categories matching the age in its label (or old `age=` value),
 *      using each category's month range — "0-03 Months" from its name, a
 *      year category ("1 Year Old") from its month sub-categories — else
 *   4. plain /shop.
 *
 * A category also brings its sub-categories, because /shop matches slugs
 * exactly and some products only carry the month one.
 */
export function ageBandResolver(all: Category[]) {
  const bySlug = new Map(all.map((c) => [c.slug, c]));
  const children = new Map<number, Category[]>();
  for (const c of all) {
    if (c.parent) children.set(c.parent, [...(children.get(c.parent) || []), c]);
  }

  const ranges = new Map<number, Range | null>();
  const rangeOf = (c: Category, depth = 0): Range | null => {
    if (ranges.has(c.id)) return ranges.get(c.id)!;
    const kids = depth < 4 ? (children.get(c.id) || []).map((k) => rangeOf(k, depth + 1)) : [];
    const known = kids.filter((r): r is Range => Boolean(r));
    const own = /months?/i.test(c.name) ? ageRange(c.name) : null;
    const range: Range | null = known.length
      ? [Math.min(...known.map((r) => r[0])), Math.max(...known.map((r) => r[1]))]
      : own;
    ranges.set(c.id, range);
    return range;
  };

  // Categories whose month range sits inside the circle's range (a month
  // of slack, since stores write both "12-24" and "13-24").
  const matching = ([lo, hi]: Range) =>
    all
      .filter((c) => {
        const r = rangeOf(c);
        return r && r[0] >= lo - 1 && r[1] <= hi + 1;
      })
      .map((c) => c.slug);

  const shopLink = (picked: string[]) => {
    const slugs = new Set<string>();
    const add = (slug: string) => {
      if (slugs.has(slug)) return;
      slugs.add(slug);
      const cat = bySlug.get(slug);
      for (const child of (cat && children.get(cat.id)) || []) add(child.slug);
    };
    picked.forEach(add);
    return `/shop?categories=${[...slugs].map(encodeURIComponent).join(',')}`;
  };

  // Toys behind a set of categories: a parent's count already covers the
  // month sub-categories under it, so only the top-most ones are summed.
  const countOf = (picked: string[]) => {
    const cats = picked.map((slug) => bySlug.get(slug)).filter((c): c is Category => Boolean(c));
    const ids = new Set(cats.map((c) => c.id));
    return cats
      .filter((c) => !c.parent || !ids.has(c.parent))
      .reduce((sum, c) => sum + (Number(c.count) || 0), 0);
  };

  return (band: AgeBandLink): AgeBandTarget => {
    const picked = (band.categories || []).filter(Boolean);
    if (picked.length) return { href: shopLink(picked), count: countOf(picked) };
    const href = (band.href || '').trim();
    if (!autoLinkable(href)) return { href, count: null };
    const range = ageRange(band.label) || ageRange(ageParam(href));
    const slugs = range ? matching(range) : [];
    return slugs.length
      ? { href: shopLink(slugs), count: countOf(slugs) }
      : { href: '/shop', count: null };
  };
}

/** The link only — see ageBandResolver for the toy count as well. */
export function ageBandLinker(all: Category[]) {
  const resolve = ageBandResolver(all);
  return (band: AgeBandLink) => resolve(band).href;
}
