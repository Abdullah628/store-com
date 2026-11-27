import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import clsx from 'clsx';

const ACCENTS = {
  indigo: {
    icon: 'text-indigo-500',
    glow: 'from-indigo-500/30 to-indigo-500/0',
    ring: 'ring-indigo-500/20',
  },
  emerald: {
    icon: 'text-emerald-500',
    glow: 'from-emerald-500/30 to-teal-500/0',
    ring: 'ring-emerald-500/20',
  },
  rose: {
    icon: 'text-rose-500',
    glow: 'from-rose-500/30 to-rose-500/0',
    ring: 'ring-rose-500/20',
  },
  amber: {
    icon: 'text-amber-500',
    glow: 'from-amber-500/30 to-orange-500/0',
    ring: 'ring-amber-500/20',
  },
  sky: {
    icon: 'text-sky-500',
    glow: 'from-sky-500/30 to-cyan-500/0',
    ring: 'ring-sky-500/20',
  },
};

// `highlight` upgrades a card from its normal flat appearance to a
// strongly-tinted background + colored border + outer glow shadow.
// Used on the Capital Balance card so the operator can spot a negative
// (red) vs positive (green) balance at a glance without reading the
// value. Keep this an opt-in prop — most cards should stay neutral.
const HIGHLIGHTS = {
  positive: {
    container:
      'bg-gradient-to-br from-emerald-50 via-emerald-50/60 to-white ' +
      'ring-2 ring-emerald-400/50 shadow-emerald-500/30 ' +
      'dark:from-emerald-950/50 dark:via-emerald-950/20 dark:to-slate-950 ' +
      'dark:ring-emerald-400/40',
    valueText: 'text-emerald-700 dark:text-emerald-300',
    pulse: 'shadow-[0_0_24px_rgba(16,185,129,0.35)]',
  },
  negative: {
    container:
      'bg-gradient-to-br from-rose-50 via-rose-50/60 to-white ' +
      'ring-2 ring-rose-400/60 shadow-rose-500/40 ' +
      'dark:from-rose-950/50 dark:via-rose-950/20 dark:to-slate-950 ' +
      'dark:ring-rose-400/50',
    valueText: 'text-rose-700 dark:text-rose-300',
    pulse: 'shadow-[0_0_24px_rgba(244,63,94,0.45)]',
  },
};

export default function StatCard({
  label,
  value,
  sub,
  delta,
  icon: Icon,
  accent = 'indigo',
  compact = false,
  highlight = null,
}) {
  const a = ACCENTS[accent] || ACCENTS.indigo;
  const h = highlight ? HIGHLIGHTS[highlight] : null;
  const trend =
    delta == null
      ? null
      : delta > 0
        ? 'up'
        : delta < 0
          ? 'down'
          : 'flat';

  return (
    <div
      className={clsx(
        'relative overflow-hidden transition hover:shadow-md',
        compact ? 'rounded-xl p-3' : 'rounded-2xl p-5',
        // Highlight wins over the base `glass` look — when a card is
        // emphasised we want the tinted background to read through.
        h ? `${h.container} ${h.pulse}` : 'glass shadow-sm',
      )}
    >
      <div
        className={clsx(
          'pointer-events-none absolute rounded-full bg-gradient-to-br opacity-60 blur-2xl',
          compact ? '-top-8 -right-8 h-20 w-20' : '-top-12 -right-12 h-32 w-32',
          a.glow,
        )}
      />
      <div className="relative flex items-start justify-between gap-2">
        <div
          className={clsx(
            'font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400',
            compact ? 'text-[9px] leading-tight' : 'text-[11px]',
          )}
        >
          {label}
        </div>
        {Icon && (
          <div
            className={clsx(
              'flex items-center justify-center rounded-xl bg-white/70 ring-1 backdrop-blur dark:bg-slate-900/60 shrink-0',
              compact ? 'h-7 w-7' : 'h-9 w-9',
              a.ring,
              a.icon,
            )}
          >
            <Icon size={compact ? 12 : 16} />
          </div>
        )}
      </div>
      <div
        className={clsx(
          'relative font-bold tracking-tight',
          compact ? 'mt-2 text-lg' : 'mt-3 text-2xl',
          h ? h.valueText : 'text-slate-900 dark:text-white',
        )}
      >
        {value}
      </div>
      <div className="relative mt-1 flex items-start gap-2">
        {trend && (
          <span
            className={clsx(
              'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold',
              compact ? 'text-[9px]' : 'text-[11px]',
              trend === 'up' &&
                'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
              trend === 'down' && 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
              trend === 'flat' && 'bg-slate-500/10 text-slate-500',
            )}
          >
            {trend === 'up' && <TrendingUp size={compact ? 9 : 11} />}
            {trend === 'down' && <TrendingDown size={compact ? 9 : 11} />}
            {trend === 'flat' && <Minus size={compact ? 9 : 11} />}
            {Math.abs(delta)}%
          </span>
        )}
        {sub && (
          <span
            className={clsx(
              // No truncate — multi-line breakdowns need to wrap cleanly
              // so the operator sees the full formula. leading-snug
              // keeps the wrapped lines tight without crashing them
              // together.
              'text-slate-500 dark:text-slate-400 leading-snug break-words',
              compact ? 'text-[11px]' : 'text-xs',
            )}
          >
            {sub}
          </span>
        )}
      </div>
    </div>
  );
}
