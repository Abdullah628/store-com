import clsx from 'clsx';

// Friendly labels for the keys Pathao returns. Keys not in this map are
// rendered using a Title-Cased version of the snake_case key.
const LABELS = {
  total_orders: 'Total Orders',
  total_pending_orders: 'Pending',
  total_collectable_amount: 'Collectable',
  total_orders_amount: 'Total Amount',
  pickup_requested: 'Pickup Requested',
  at_sorting: 'At Sorting',
  in_transit: 'In Transit',
  at_delivery_hub: 'At Delivery Hub',
  assigned_for_delivery: 'Out for Delivery',
  delivery_on_hold: 'On Hold',
  sorted_order_for_today: 'Sorted Today',
  delivered: 'Delivered',
  partial_delivery: 'Partial Delivery',
  return_at_sorting: 'Return at Sorting',
  return_in_transit: 'Return in Transit',
  return_to_merchant: 'Returned to Merchant',
  paid_return: 'Paid Return',
};

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

const titleCase = (s) =>
  s
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/**
 * Render Pathao's per-tab stats blob as a chip strip.
 * The response shape varies by `?type=`, so we walk the keys generically:
 * for each `{name}` numeric field, look for matching `{name}_amount` and
 * `{name}_percentage` siblings to render as subtitle metadata.
 */
export default function OrderStatsBar({ stats, loading }) {
  if (loading) {
    return (
      <div className="mb-4 flex flex-wrap gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-14 w-32 animate-pulse rounded-xl bg-slate-200/60 dark:bg-slate-800/60"
          />
        ))}
      </div>
    );
  }
  if (!stats) return null;

  const entries = Object.entries(stats);
  const baseKeys = entries
    .filter(([k, v]) => typeof v === 'number' && !k.endsWith('_amount') && !k.endsWith('_percentage'))
    .map(([k]) => k);

  // Show "headline" totals first if present, then stages.
  const HEADLINE = ['total_orders', 'total_pending_orders', 'total_collectable_amount'];
  const ordered = [
    ...HEADLINE.filter((k) => baseKeys.includes(k)),
    ...baseKeys.filter((k) => !HEADLINE.includes(k)),
  ];

  if (!ordered.length) return null;

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {ordered.map((key) => {
        const value = stats[key];
        const amount = stats[`${key}_amount`];
        const percentage = stats[`${key}_percentage`];
        const isHeadline = HEADLINE.includes(key);
        const label = LABELS[key] || titleCase(key);
        return (
          <div
            key={key}
            className={clsx(
              'glass min-w-[120px] rounded-xl px-3 py-2 shadow-sm',
              isHeadline && 'ring-1 ring-emerald-500/20',
            )}
          >
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              {label}
            </div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span
                className={clsx(
                  'text-base font-bold',
                  isHeadline
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-white',
                )}
              >
                {key.endsWith('_amount') || key === 'total_collectable_amount'
                  ? `৳ ${fmt(value)}`
                  : value}
              </span>
              {percentage && (
                <span className="text-[10px] font-semibold text-slate-500">
                  {percentage}
                </span>
              )}
            </div>
            {amount > 0 && (
              <div className="text-[10px] text-slate-500">৳ {fmt(amount)}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
