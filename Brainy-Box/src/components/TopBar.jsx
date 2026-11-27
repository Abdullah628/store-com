import { useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import ThemeToggle from './ThemeToggle.jsx';
import DemoBadge from './DemoBadge.jsx';
import NotificationsBell from './NotificationsBell.jsx';
import CompanySwitcher from './CompanySwitcher.jsx';
import UserMenu from './UserMenu.jsx';
import { useCommandPalette } from '../hooks/useCommandPalette.jsx';

export default function TopBar({ title, subtitle, right }) {
  const { setOpen } = useCommandPalette();
  const isMac =
    typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  // On mobile, page actions (search, filters, "New X" buttons passed via
  // `right`) live behind a single toggle so the header stays compact.
  // Desktop always shows them inline.
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  return (
    <div
      className="theme-topbar sticky top-0 z-20 -mx-3 -mt-3 mb-4 border-b px-3 py-2.5 backdrop-blur-xl sm:-mx-4 sm:-mt-4 sm:px-4 lg:-mx-6 lg:-mt-6 lg:px-6"
      style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))' }}
    >
      {/* Mobile (<lg): three stacked rows for breathing room.
          Row 1: system controls only, right-aligned (bell / theme / user).
          Row 2: title + subtitle.
          Row 3: source pills (WOO/PATHAO live badges).
          Desktop (lg+): everything collapses back into a single row with
          title left and controls right. */}
      <div className="flex items-center justify-end gap-2 lg:hidden">
        {/* Actions toggle — only renders when the page provided actions.
            Tapping flips a small panel below the header that holds the
            search input, filter chips, and CTAs that used to fight for
            space inline. */}
        {right && (
          <button
            type="button"
            onClick={() => setMobileActionsOpen((v) => !v)}
            aria-label={mobileActionsOpen ? 'Hide actions' : 'Show actions'}
            aria-expanded={mobileActionsOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
          >
            {mobileActionsOpen ? (
              <X size={16} />
            ) : (
              <SlidersHorizontal size={16} />
            )}
          </button>
        )}
        <NotificationsBell />
        <ThemeToggle />
        <CompanySwitcher />
        <div className="border-l border-slate-200 pl-2 dark:border-slate-700">
          <UserMenu />
        </div>
      </div>

      <div className="mt-1.5 flex min-w-0 items-start gap-3 lg:mt-0 lg:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold leading-tight sm:text-lg">
              {title}
            </h1>
            {/* DemoBadge stays inline with the title on desktop, but moves
                to its own row below on mobile (rendered separately). */}
            <span className="hidden lg:inline-flex">
              <DemoBadge />
            </span>
          </div>
          {subtitle && (
            <p className="mt-0.5 truncate text-[11px] leading-tight opacity-70">
              {subtitle}
            </p>
          )}
        </div>

        {/* Desktop system controls — hidden on mobile (rendered above). */}
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <button
            onClick={() => setOpen(true)}
            title="Open command palette"
            className="hidden md:inline-flex h-9 w-9 xl:w-56 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white/70 px-0 xl:px-3 text-sm text-slate-500 backdrop-blur transition hover:bg-white hover:text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-slate-200"
          >
            <Search size={14} className="shrink-0" />
            <span className="hidden xl:inline flex-1 text-left">
              Quick search…
            </span>
            <kbd className="hidden xl:inline-flex shrink-0 items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              {isMac ? '⌘K' : 'Ctrl K'}
            </kbd>
          </button>
          <CompanySwitcher />
          <NotificationsBell />
          <ThemeToggle />
          <div className="border-l border-slate-200 pl-2 dark:border-slate-700">
            <UserMenu />
          </div>
        </div>
      </div>

      {/* Mobile source pills — own row so they don't truncate or collide. */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 lg:hidden">
        <DemoBadge />
      </div>

      {/* Page actions.
          Desktop (lg+): always inline, right-aligned, single row.
          Mobile (<lg): hidden by default; the SlidersHorizontal toggle
          above flips a styled panel into view. The wrapper gets a fixed
          slide animation so the reveal feels intentional, not jumpy. */}
      {right && (
        <div
          className={
            'topbar-actions ' +
            'lg:mt-2.5 lg:flex lg:flex-wrap lg:items-center lg:justify-end lg:gap-2 lg:border-t lg:border-slate-200/50 lg:pt-2 lg:pb-0 dark:lg:border-slate-800/40 ' +
            (mobileActionsOpen
              ? 'topbar-actions-open mt-2.5 flex flex-col gap-2 rounded-2xl border border-slate-200/60 bg-slate-50/70 p-2.5 dark:border-slate-800/60 dark:bg-slate-900/50 lg:flex-row lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0'
              : 'hidden lg:flex')
          }
        >
          {right}
        </div>
      )}
    </div>
  );
}
