import clsx from 'clsx';

/**
 * Reusable horizontal tab strip with optional counts.
 * tabs: [{ id, label, count?, tone? }]
 *   tone: 'default' | 'amber' | 'rose' | 'emerald' (colors the count badge)
 */
export default function StatusTabs({ tabs, active, onChange, className }) {
  return (
    <div
      className={clsx(
        'mb-4 flex flex-wrap items-center gap-1.5',
        className,
      )}
    >
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={clsx(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition',
              isActive
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
                : 'border border-slate-200 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900',
            )}
          >
            <span>{t.label}</span>
            {t.count != null && (
              <span
                className={clsx(
                  'rounded px-1.5 py-0.5 text-[10px] font-bold',
                  isActive
                    ? 'bg-white/20 text-white'
                    : t.tone === 'rose'
                      ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : t.tone === 'amber'
                        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        : t.tone === 'emerald'
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                          : 'bg-slate-200/60 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
