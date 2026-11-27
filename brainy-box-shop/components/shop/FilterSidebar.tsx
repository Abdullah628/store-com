import type { FacetCategory, FacetResponse } from '@/lib/types';
import { uiT } from '@/lib/ui-i18n';
import FilterForm from './FilterForm';
import PriceRangeSlider from './PriceRangeSlider';
import CheckLine from './CheckLine';

/**
 * Data-driven faceted filter sidebar. Every filter is a checkbox or
 * number input inside a single <form> that submits to /shop. The
 * built-in onChange-submits-the-form pattern handles checkbox /
 * radio interactions with no React state — keeping this a server
 * component.
 *
 * Encoding decisions:
 *   · Multi-select facets (category, attribute values) live in one
 *     comma-separated query param so the URL stays tidy.
 *   · `inStock=true|false` toggles whichever bucket the visitor picks.
 *   · Price range is two number inputs; the slider track is decorative
 *     until Phase 2 swaps in a real client slider.
 */

export interface SelectedFilters {
  categories: Set<string>;
  attributes: Record<string, Set<string>>;
  inStock: boolean | null;
  minPrice?: number;
  maxPrice?: number;
}

export default function FilterSidebar({
  facets,
  selected,
  sort,
  view,
  lang = 'en',
}: {
  facets: FacetResponse;
  selected: SelectedFilters;
  sort?: string;
  view?: string;
  lang?: 'en' | 'bn';
}) {
  const t = uiT(lang);
  // Any filter applied? Drives the "Clear all" button visibility so
  // we don't show a useless reset link on a fresh /shop visit.
  const hasActiveFilter =
    selected.categories.size > 0 ||
    selected.inStock !== null ||
    selected.minPrice != null ||
    selected.maxPrice != null ||
    Object.values(selected.attributes).some((s) => s.size > 0);

  // NOTE: the checkboxes below are CONTROLLED (`checked`, not
  // `defaultChecked`) and FilterForm toggles filters against the live URL
  // rather than reading the form's DOM. That combination keeps every
  // input in lockstep with the URL WITHOUT remounting the form on each
  // change. An earlier version keyed the whole <form> on the selection to
  // force a remount — but that destroyed + rebuilt the form on every nav,
  // so a quick second click landed on an unmounting node and was silently
  // dropped (the intermittent "filter sometimes doesn't work" bug). No
  // key here on purpose.

  return (
    <aside className="w-full lg:w-[240px] lg:shrink-0">
      {/*
        Sticky-ish filter header: title + count + clear-all reset.
        Sits at the top so the reset is always visible without
        scrolling the sidebar.
      */}
      <div className="flex items-center justify-between pb-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-ink-900">
          {t('filters')}
        </h2>
        {hasActiveFilter && (
          <a
            href={sort || view ? `/shop?${new URLSearchParams({
              ...(sort ? { sort } : {}),
              ...(view ? { view } : {}),
            }).toString()}` : '/shop'}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-700 hover:text-rose-600"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-3 w-3">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            {t('clearAll')}
          </a>
        )}
      </div>

      <FilterForm action="/shop" id="shop-filters" className="space-y-1">
        {sort && <input type="hidden" name="sort" value={sort} />}
        {view && <input type="hidden" name="view" value={view} />}

        <Group title={t('availability')} open>
          <CheckLine
            name="inStock"
            value="true"
            label={t('inStock')}
            count={facets.inStock}
            checked={selected.inStock === true}
          />
          <CheckLine
            name="inStock"
            value="false"
            label={t('outOfStock')}
            count={facets.outOfStock}
            checked={selected.inStock === false}
          />
        </Group>

        <Group title={t('price')} open>
          <p className="text-[11px] text-ink-500">
            The highest price is {facets.priceMax.toLocaleString()}৳
          </p>
          {/*
            PriceRangeSlider is a client component — it owns the two
            handles + the number boxes underneath, and emits hidden
            <input name="minPrice"> / <input name="maxPrice"> the
            parent FilterForm submits on Apply.
          */}
          <PriceRangeSlider
            min={facets.priceMin}
            max={facets.priceMax}
            initialMin={selected.minPrice}
            initialMax={selected.maxPrice}
          />
          <button
            type="submit"
            className="mt-2 w-full rounded-md bg-ink-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-ink-700"
          >
            {t('apply')}
          </button>
        </Group>

        {facets.categories.length > 0 && (
          <Group title={t('categories')} open>
            <CategoryTree
              categories={facets.categories}
              selected={selected.categories}
              t={t}
            />
          </Group>
        )}

        {facets.attributes.map((attr) => {
          const selSet = selected.attributes[attr.slug] || new Set<string>();
          return (
            <Group key={attr.slug} title={attr.name} open>
              <MoreOptions
                t={t}
                // Keep a chosen value in sight rather than folded away.
                defaultOpen={attr.values
                  .slice(MAX_VISIBLE_OPTIONS)
                  .some((v) => selSet.has(v.slug))}
                items={attr.values.map((v) => (
                  <CheckLine
                    key={v.slug}
                    name={`attr_${attr.slug}`}
                    value={v.slug}
                    label={v.label}
                    count={v.count}
                    checked={selSet.has(v.slug)}
                  />
                ))}
              />
            </Group>
          );
        })}

      </FilterForm>
    </aside>
  );
}

/* ─────────────── helpers ─────────────── */

/** Options shown in a filter section before the rest fold away. */
const MAX_VISIBLE_OPTIONS = 7;

/**
 * Long filter lists (15 colours, a dozen categories) turn the sidebar into
 * a wall of checkboxes, especially in the phone drawer. Show the first
 * `MAX_VISIBLE_OPTIONS`, and fold the rest behind "Show more (N)".
 *
 * A plain <details> — no client JS, and the folded checkboxes stay in the
 * DOM, so anything already ticked is still submitted with the form (the
 * price "Apply" button reads the whole form).
 */
function MoreOptions({
  items,
  defaultOpen,
  t,
  limit = MAX_VISIBLE_OPTIONS,
}: {
  items: React.ReactNode[];
  defaultOpen?: boolean;
  t: (key: string) => string;
  limit?: number;
}) {
  if (items.length <= limit) return <>{items}</>;
  return (
    <>
      {items.slice(0, limit)}
      <details open={defaultOpen} className="group/more">
        <summary className="flex cursor-pointer list-none items-center gap-1 pt-0.5 text-[11px] font-semibold text-ink-700 hover:text-ink-900">
          <span className="group-open/more:hidden">
            {t('showMore')} ({items.length - limit})
          </span>
          <span className="hidden group-open/more:inline">{t('showLess')}</span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            className="h-3 w-3 transition group-open/more:rotate-180"
          >
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </summary>
        <div className="mt-2.5 space-y-2.5">{items.slice(limit)}</div>
      </details>
    </>
  );
}

/**
 * One filter option, which may stand for several categories.
 *
 * The same shelf can exist twice in the catalogue under one name ("Cloth"
 * and "Cloth-2"), which showed up as two identical-looking checkboxes. To a
 * shopper that is one thing, so same-named categories at the same level
 * become ONE option: its counts add up and ticking it filters on every slug
 * behind it (`categories=cloth,cloth-2` — the backend reads that as "in any
 * of these"). FilterForm toggles them together.
 */
interface MergedCategory {
  name: string;
  slugs: string[];
  count: number;
}

function mergeByName(list: FacetCategory[]): MergedCategory[] {
  const byName = new Map<string, MergedCategory>();
  for (const c of list) {
    const key = c.name.trim().toLowerCase();
    const found = byName.get(key);
    if (found) {
      found.slugs.push(c.slug);
      // `groupCount` already counts the whole group (a product filed under
      // both halves counts once); only fall back to adding up when an older
      // backend doesn't send it.
      if (c.groupCount == null) found.count += c.count;
    } else {
      byName.set(key, {
        name: c.name.trim(),
        slugs: [c.slug],
        count: c.groupCount ?? c.count,
      });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function Group({
  title,
  open,
  children,
}: {
  title: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={open} className="group border-b border-ink-100 py-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-ink-900">
        {title}
        <span className="text-ink-500 transition group-open:rotate-180">
          <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
            <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </span>
      </summary>
      <div className="mt-3 space-y-2.5">{children}</div>
    </details>
  );
}

/**
 * Renders the category list as a parent → children tree.
 *
 * Top-level categories that have no children render as a plain
 * checkbox; ones that DO have children render as a parent checkbox
 * with the kids indented underneath. Each child is its own
 * checkbox with the SAME name="categories" so the form submits
 * one combined list — picking either parent or child filters
 * correctly via the backend's `categories=` query param.
 *
 * Groups stay collapsed by default to keep the sidebar short on
 * tenants with many age buckets, EXCEPT when a child of that
 * group is already selected — in which case we render the
 * group open so the visitor sees their current selection without
 * having to expand the group manually.
 *
 * Categories that share a name are one option (see mergeByName), and each
 * level shows at most MAX_VISIBLE_OPTIONS before folding (see MoreOptions).
 */
function CategoryTree({
  categories,
  selected,
  t,
}: {
  categories: FacetCategory[];
  selected: Set<string>;
  t: (key: string) => string;
}) {
  const roots = mergeByName(categories.filter((c) => !c.parent));
  const childrenByParent = new Map<string, FacetCategory[]>();
  for (const c of categories) {
    if (!c.parent) continue;
    const list = childrenByParent.get(c.parent) || [];
    list.push(c);
    childrenByParent.set(c.parent, list);
  }
  const isOn = (slugs: string[]) => slugs.some((slug) => selected.has(slug));

  const rows = roots.map((root) => {
    // A merged parent gathers the children of every slug behind it, then
    // merges those by name too.
    const kids = mergeByName(root.slugs.flatMap((slug) => childrenByParent.get(slug) || []));
    if (kids.length === 0) {
      // Leaf — just a normal checkbox row.
      return (
        <CheckLine
          key={root.slugs.join(',')}
          name="categories"
          value={root.slugs.join(',')}
          label={root.name}
          count={root.count}
          checked={isOn(root.slugs)}
        />
      );
    }
    const openByDefault = isOn(root.slugs) || kids.some((k) => isOn(k.slugs));
    // The parent checkbox sits in its own row above a separate
    // <details> for the children list. This keeps the checkbox
    // entirely independent of the disclosure widget — no event
    // conflicts, no client handlers needed.
    return (
      <div key={root.slugs.join(',')}>
        <CheckLine
          name="categories"
          value={root.slugs.join(',')}
          label={root.name}
          count={root.count}
          checked={isOn(root.slugs)}
        />
        <details open={openByDefault} className="group ml-6 mt-1">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-ink-500 hover:text-ink-700">
            <span>{openByDefault ? 'Hide' : 'Show'} ages</span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-3 w-3 transition group-open:rotate-180"
            >
              <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </summary>
          <div className="mt-2 space-y-1.5 border-l border-ink-100 pl-3">
            <MoreOptions
              t={t}
              defaultOpen={kids.slice(MAX_VISIBLE_OPTIONS).some((k) => isOn(k.slugs))}
              items={kids.map((kid) => (
                <CheckLine
                  key={kid.slugs.join(',')}
                  name="categories"
                  value={kid.slugs.join(',')}
                  label={kid.name}
                  count={kid.count}
                  checked={isOn(kid.slugs)}
                />
              ))}
            />
          </div>
        </details>
      </div>
    );
  });

  return (
    <div className="space-y-2">
      <MoreOptions
        t={t}
        defaultOpen={roots.slice(MAX_VISIBLE_OPTIONS).some((r) => isOn(r.slugs))}
        items={rows}
      />
    </div>
  );
}
