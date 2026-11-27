'use client';

import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { useTransition } from 'react';
import { useUiT } from '@/lib/useLang';

/**
 * Toolbar between the breadcrumb and the product grid.
 *   left  = product count
 *   right = Sort dropdown + view-as toggle
 *
 * Client component so sort / view changes soft-navigate via
 * router.replace — same pattern as FilterSidebar. Resetting
 * page=1 on every change avoids stranded pagination state.
 */
export default function ShopToolbar({
  total,
  sort = 'best-selling',
  view = 'grid-4',
}: {
  total: number;
  sort?: string;
  view?: 'grid-4' | 'grid-3' | 'list';
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const t = useUiT();

  function setParam(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (value == null || value === '') params.delete(key);
    else params.set(key, value);
    params.delete('page');
    const qs = params.toString();
    startTransition(() => {
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 pb-4 lg:flex-nowrap"
      data-pending={isPending ? '' : undefined}
    >
      {/* No Filters button here: the real one (which opens the drawer) sits
          right above this toolbar on phones — see MobileFilterDrawer. A
          second, dead one used to render here. */}
      <div className="flex items-center gap-4">
        <span className="text-sm text-ink-500">
          <span className="font-semibold text-ink-900">{total}</span>{' '}
          {t('products')}
        </span>
      </div>

      <div className="flex items-center gap-4" aria-label="Sort and view options">
        <label className="flex items-center gap-2 text-xs text-ink-500">
          {t('sortBy')}
          <select
            value={sort}
            onChange={(e) => setParam('sort', e.target.value)}
            className="h-9 rounded-md border border-ink-200 bg-white px-2 text-xs text-ink-700 focus:border-ink-400 focus:outline-none"
          >
            <option value="best-selling">{t('sortBestSelling')}</option>
            <option value="name-asc">{t('sortNameAsc')}</option>
            <option value="price-asc">{t('sortPriceAsc')}</option>
            <option value="price-desc">{t('sortPriceDesc')}</option>
            <option value="rating-desc">{t('sortTopRated')}</option>
          </select>
        </label>

        <div
          role="group"
          aria-label="View as"
          className="flex items-center gap-1 text-xs text-ink-500"
        >
          View as
          {/*
            Order matches the design: smaller / denser grid on the
            left (3 cols), default standard grid in the middle (4
            cols), list view on the right. Middle is the page
            default — visitors don't have to switch on first load.
          */}
          <ViewButton
            mode="grid-3"
            current={view}
            icon="grid-3"
            onPick={() => setParam('view', 'grid-3')}
          />
          <ViewButton
            mode="grid-4"
            current={view}
            icon="grid-4"
            onPick={() => setParam('view', 'grid-4')}
          />
          <ViewButton
            mode="list"
            current={view}
            icon="list"
            onPick={() => setParam('view', 'list')}
          />
        </div>
      </div>
    </div>
  );
}

function ViewButton({
  mode,
  current,
  icon,
  onPick,
}: {
  mode: string;
  current?: string;
  icon: 'grid-4' | 'grid-3' | 'list';
  onPick: () => void;
}) {
  const active = mode === current;
  return (
    <button
      type="button"
      onClick={onPick}
      aria-label={mode}
      className={`flex h-7 w-7 items-center justify-center rounded transition ${
        active
          ? 'bg-ink-900 text-white'
          : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900'
      }`}
    >
      <Icon kind={icon} />
    </button>
  );
}

function Icon({ kind }: { kind: 'grid-4' | 'grid-3' | 'list' }) {
  if (kind === 'list') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
        <rect x="4" y="6" width="16" height="2.5" fill="currentColor" />
        <rect x="4" y="11" width="16" height="2.5" fill="currentColor" />
        <rect x="4" y="16" width="16" height="2.5" fill="currentColor" />
      </svg>
    );
  }
  // grid-3 (3 cols) → looser layout, fewer/bigger tiles in the icon
  if (kind === 'grid-3') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
        <rect x="4" y="4" width="7" height="7" fill="currentColor" />
        <rect x="13" y="4" width="7" height="7" fill="currentColor" />
        <rect x="4" y="13" width="7" height="7" fill="currentColor" />
        <rect x="13" y="13" width="7" height="7" fill="currentColor" />
      </svg>
    );
  }
  // grid-4 (4 cols, default) → denser layout, more/smaller tiles
  return (
    <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
      <rect x="4" y="4" width="5" height="5" fill="currentColor" />
      <rect x="10" y="4" width="5" height="5" fill="currentColor" />
      <rect x="16" y="4" width="5" height="5" fill="currentColor" />
      <rect x="4" y="10" width="5" height="5" fill="currentColor" />
      <rect x="10" y="10" width="5" height="5" fill="currentColor" />
      <rect x="16" y="10" width="5" height="5" fill="currentColor" />
    </svg>
  );
}
