'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, ReactNode, useEffect, useRef, useTransition } from 'react';

/**
 * Client-side wrapper that turns child checkbox / radio inputs into
 * soft navigations.
 *
 * Two interaction paths:
 *
 *   1. Checkbox / radio `change` → an INCREMENTAL toggle. We read the
 *      one input that changed and add/remove just its value from the
 *      LIVE URL (`useSearchParams`), rather than rebuilding the whole
 *      query from the form's DOM. This is what fixes the "sticky /
 *      does-nothing-until-reload" bug: on a fast second click the form
 *      hasn't remounted with the new URL yet, so its DOM checkboxes are
 *      stale — rebuilding from that stale DOM would revert the previous
 *      change. Toggling against the live URL is order-independent, so
 *      rapid clicks compose correctly instead of clobbering each other.
 *
 *   2. `submit` (the Apply button, price range) → a full FormData read,
 *      because those inputs (min/max price) are only meaningful as a
 *      complete pair the visitor has finished editing.
 *
 * In BOTH cases we start from the current `searchParams` and only
 * mutate the keys the interaction touched, so unrelated params
 * (sort, view, page) survive without needing hidden mirror inputs.
 *
 * The form stays a real <form> with method+action, so pre-hydration
 * submits still work via full navigation; JS upgrades to soft nav.
 */
export default function FilterForm({
  action,
  children,
  className,
  id,
}: {
  action: string;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  // Debounce navigations so a burst of rapid checkbox clicks collapses into a
  // SINGLE navigation to the final filter state — instead of firing several
  // overlapping router.replace() calls that race, supersede each other, and
  // can leave the page stuck in a pending (dimmed) state until a reload.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingHref = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    [],
  );

  // Once the filtered results land, put them back in front of the shopper.
  // On a phone the filters are a full-screen drawer and the list underneath
  // is usually far above the current scroll position — worse, the new list
  // is often much shorter, so without this they are left staring at the
  // footer with no products in sight. Desktop keeps its place: the sidebar
  // sits beside the grid, so the results never left the screen.
  const scrollWanted = useRef(false);
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !isPending && scrollWanted.current) {
      scrollWanted.current = false;
      scrollToResults();
    }
    wasPending.current = isPending;
  }, [isPending]);

  function scrollToResults() {
    if (typeof window === 'undefined') return;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    // `#results` is the product list itself, so the first match lands at
    // the top of the screen — not the filter/sort bar with the products
    // still below the fold. Falls back to the whole section.
    const results =
      document.getElementById('results') || document.getElementById('products');
    // Clear the sticky header, so the first row isn't tucked underneath it.
    const header = document.querySelector('header');
    const offset = (header?.getBoundingClientRect().height || 0) + 8;
    const top = results
      ? results.getBoundingClientRect().top + window.scrollY - offset
      : 0;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    });
  }

  function navigate(params: URLSearchParams) {
    // Filter changes always reset pagination — page 3 of the old filter
    // rarely exists under the new one.
    params.delete('page');
    const qs = params.toString();
    const href = qs ? `${action}?${qs}` : action;
    // Remember the latest desired URL and (re)start the debounce timer. Only
    // the last href within the window actually navigates.
    pendingHref.current = href;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const target = pendingHref.current;
      pendingHref.current = null;
      debounceRef.current = null;
      if (target == null) return;
      scrollWanted.current = true;
      startTransition(() => {
        router.replace(target, { scroll: false });
      });
    }, 220);
  }

  // Add/remove a single value within a comma-separated, multi-select key
  // (categories, attr_*). Keeps values de-duped and order-stable.
  function toggleCsv(params: URLSearchParams, key: string, value: string, on: boolean) {
    const set = new Set(
      (params.get(key) || '').split(',').map((s) => s.trim()).filter(Boolean),
    );
    if (on) set.add(value);
    else set.delete(value);
    if (set.size) params.set(key, [...set].join(','));
    else params.delete(key);
  }

  function onChange(e: FormEvent<HTMLFormElement>) {
    const input = e.target as HTMLInputElement | null;
    if (!input || (input.type !== 'checkbox' && input.type !== 'radio')) return;

    // Start from the PENDING target if a debounced nav is queued (so multiple
    // clicks within the window accumulate), otherwise from the live URL.
    // Reading from the live URL for every click would lose earlier clicks
    // still waiting in the debounce window.
    const base = pendingHref.current
      ? pendingHref.current.split('?')[1] || ''
      : searchParams.toString();
    const params = new URLSearchParams(base);
    const { name, value } = input;

    // IMPORTANT: derive the toggle direction from the CURRENT URL, not from
    // `input.checked`. The checkbox is a controlled input (its `checked` is
    // pinned to the URL-derived prop), so React can revert the DOM box back
    // to its old state before/while this bubbled event runs — making
    // `input.checked` unreliable, which is exactly why UNSELECTING appeared
    // to do nothing (it read `true` and re-added the value). Reading "is
    // this value currently in the URL?" is race-proof.
    if (input.type === 'radio') {
      // Radios (single-choice group): the clicked one is always the new
      // selection.
      params.set(name, value);
    } else if (name === 'inStock') {
      // inStock is a single value (true|false). Clicking the value already
      // active clears it; otherwise it becomes the active bucket.
      if (params.get(name) === value) params.delete(name);
      else params.set(name, value);
    } else {
      // Multi-select CSV list (categories, attr_*): flip membership based on
      // whether the value is already present in the URL.
      //
      // One checkbox can carry SEVERAL values ("cloth,cloth-2") — that's how
      // categories that share a name are offered as a single option (see
      // FilterSidebar). They toggle together: on if none of them is in the
      // URL yet, off if any is.
      const current = new Set(
        (params.get(name) || '').split(',').map((s) => s.trim()).filter(Boolean),
      );
      const values = value.split(',').map((v) => v.trim()).filter(Boolean);
      const on = !values.some((v) => current.has(v));
      for (const v of values) toggleCsv(params, name, v, on);
    }

    navigate(params);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Apply button / price range: merge the full form snapshot over the
    // pending target (or live URL) so text/number inputs (min/max price) are
    // captured while sort/view/page and any queued checkbox changes survive.
    const base = pendingHref.current
      ? pendingHref.current.split('?')[1] || ''
      : searchParams.toString();
    const params = new URLSearchParams(base);
    const form = e.currentTarget;
    const data = new FormData(form);

    // Reset the keys this form owns, then re-populate from the form so
    // cleared fields (e.g. an emptied price box) actually drop out.
    const owned = new Set<string>();
    for (const el of Array.from(form.elements)) {
      const name = (el as HTMLInputElement).name;
      if (name) owned.add(name);
    }
    // ALWAYS treat the price keys as owned, even when the slider hides its
    // hidden inputs at the min/max bounds. Otherwise a previously-set
    // minPrice/maxPrice would never be deleted when the visitor drags back to
    // the full range → the price filter appears "stuck" on the old value.
    owned.add('minPrice');
    owned.add('maxPrice');
    for (const key of owned) params.delete(key);

    for (const [key, raw] of data.entries()) {
      const v = String(raw).trim();
      if (!v) continue;
      const existing = params.get(key);
      params.set(key, existing ? `${existing},${v}` : v);
    }

    navigate(params);
  }

  return (
    <form
      id={id}
      action={action}
      method="get"
      onChange={onChange}
      onSubmit={onSubmit}
      data-pending={isPending ? '' : undefined}
      className={className}
    >
      {children}
    </form>
  );
}
