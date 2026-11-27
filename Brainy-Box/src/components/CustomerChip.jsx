import clsx from 'clsx';
import { Star, ShieldAlert, Crown, Sparkles, Ban } from 'lucide-react';

export const SEGMENT_TONE = {
  bronze: 'bg-amber-700/10 text-amber-700 ring-amber-700/20 dark:text-amber-300',
  silver: 'bg-slate-400/15 text-slate-700 ring-slate-400/30 dark:text-slate-300',
  gold: 'bg-yellow-500/15 text-yellow-700 ring-yellow-500/30 dark:text-yellow-300',
  platinum: 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
};

export const TAG_TONE = {
  fraud: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  blocked: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  vip: 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
  repeat: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  new: 'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  high_value: 'bg-yellow-500/15 text-yellow-700 ring-yellow-500/30 dark:text-yellow-300',
  high_cancel: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  at_risk: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  wholesale: 'bg-indigo-500/15 text-indigo-700 ring-indigo-500/30 dark:text-indigo-300',
};

const TAG_LABEL = {
  high_value: 'High value',
  high_cancel: 'High cancel',
  at_risk: 'At risk',
};
const labelFor = (t) => TAG_LABEL[t] || t.charAt(0).toUpperCase() + t.slice(1);

// Compact chip for the Orders list — segment dot, star count, fraud flag.
export function CustomerChip({ customer, compact = true, onClick }) {
  if (!customer) {
    return (
      <span className="text-[10px] text-slate-400">new customer</span>
    );
  }
  const isFraud = customer.isBlocked || (customer.tags || []).includes('fraud');
  const isHighCancel = (customer.tags || []).includes('high_cancel');
  const segmentDot =
    customer.segment === 'platinum'
      ? '#7c3aed'
      : customer.segment === 'gold'
        ? '#d97706'
        : customer.segment === 'silver'
          ? '#64748b'
          : '#a16207';
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${customer.totalOrders || 0} orders · ৳ ${Math.round(customer.totalSpent || 0).toLocaleString()} · ${customer.segment}`}
      className={clsx(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 transition',
        isFraud
          ? 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300'
          : isHighCancel
            ? 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300'
            : 'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
        onClick && 'cursor-pointer hover:opacity-80',
      )}
    >
      <span
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: segmentDot }}
      />
      {customer.starRating > 0 && (
        <span className="inline-flex items-center">
          {customer.starRating}
          <Star size={9} className="ml-0.5 fill-current" />
        </span>
      )}
      {isFraud && <Ban size={9} />}
      {!compact && (
        <span className="ml-0.5 capitalize">{customer.segment}</span>
      )}
    </button>
  );
}

// Full vertical pill for the customer detail header — star row + segment +
// total spent + visible tags.
export function CustomerHeader({ customer }) {
  if (!customer) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span
        className={clsx(
          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold capitalize ring-1',
          SEGMENT_TONE[customer.segment] || SEGMENT_TONE.bronze,
        )}
      >
        {customer.segment === 'platinum' && <Crown size={11} />}
        {customer.segment === 'gold' && <Sparkles size={11} />}
        {customer.segment}
      </span>
      <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
        {customer.starRating || 0}
        <Star size={11} className="fill-current" />
      </span>
      {customer.isBlocked && (
        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300">
          <ShieldAlert size={11} /> Blocked
        </span>
      )}
      {(customer.tags || [])
        .filter((t) => t !== 'fraud' && t !== 'blocked')
        .map((t) => (
          <span
            key={t}
            className={clsx(
              'inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1',
              TAG_TONE[t] ||
                'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
            )}
          >
            {labelFor(t)}
          </span>
        ))}
      {customer.manualTags?.includes('fraud') && (
        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300">
          <Ban size={11} /> Fraud
        </span>
      )}
    </div>
  );
}
