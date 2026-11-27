import { useState } from 'react';
import {
  ShoppingBag,
  Clock,
  Wallet,
  DollarSign,
  Truck,
  Package,
  MapPin,
  Send,
  AlertCircle,
  Calendar,
  CheckCircle,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import StatCard from './StatCard.jsx';
import Skeleton from './Skeleton.jsx';

const LABELS = {
  total_orders: 'Total Orders',
  total_pending_orders: 'Pending Orders',
  total_collectable_amount: 'Collectable',
  total_orders_amount: 'Total Amount',
  total_pathao_fee: 'Pathao Fees',
  total_delivery_fee: 'Delivery Fees',
  total_cod_fee: 'COD Fees',
  total_discount: 'Discounts',
  // Merchant order-summary roll-up buckets.
  processing: 'Processing',
  paid_return: 'Paid Return',
  pending: 'Pending',
  pickup_requested: 'Pickup Requested',
  pickup_on_hold: 'Pickup On Hold',
  at_sorting: 'At Sorting',
  in_transit: 'In Transit',
  at_delivery_hub: 'At Delivery Hub',
  assigned_for_delivery: 'Out for Delivery',
  delivery_on_hold: 'On Hold',
  sorted_order_for_today: 'Sorted Today',
  delivered: 'Delivered',
  partial_delivery: 'Partial Delivery',
  exchange: 'Exchange',
  cancelled: 'Cancelled',
  returned: 'Returned',
  return_at_sorting: 'Return at Sorting',
  return_in_transit: 'Return in Transit',
  return_to_merchant: 'Returned to Merchant',
  reattempt_requested: 'Reattempt Requested',
  return_requested: 'Return Requested',
  first_mile_hub: 'First Mile Hub',
  at_inventory: 'At Inventory',
  returned_to_inventory: 'Returned to Inventory',
  assigned_for_return: 'Assigned for Return',
  unknown_status: 'Other / Unknown',
};

// Keys that represent money (not status counts) — used by `hideAmounts`
// to strip Collectable / Pathao Fees / Delivery Fees / COD Fees /
// Discounts out of the grid.
const MONEY_KEYS = new Set([
  'total_collectable_amount',
  'total_orders_amount',
  'total_pathao_fee',
  'total_delivery_fee',
  'total_cod_fee',
  'total_discount',
]);

const ICONS = {
  total_orders: ShoppingBag,
  total_pending_orders: Clock,
  total_collectable_amount: Wallet,
  total_orders_amount: DollarSign,
  // Merchant order-summary roll-up icons.
  processing: Clock,
  returned: RotateCcw,
  paid_return: DollarSign,
  pickup_requested: Truck,
  at_sorting: Package,
  in_transit: Truck,
  at_delivery_hub: MapPin,
  assigned_for_delivery: Send,
  delivery_on_hold: AlertCircle,
  sorted_order_for_today: Calendar,
  delivered: CheckCircle,
  partial_delivery: CheckCircle,
  return_at_sorting: RotateCcw,
  return_in_transit: RotateCcw,
  return_to_merchant: RotateCcw,
};

const ACCENTS = {
  total_orders: 'indigo',
  total_pending_orders: 'amber',
  total_collectable_amount: 'emerald',
  total_orders_amount: 'sky',
  delivered: 'emerald',
  processing: 'amber',
  returned: 'rose',
  paid_return: 'rose',
  delivery_on_hold: 'rose',
  return_to_merchant: 'rose',
};

const HEADLINE = [
  'total_orders',
  'total_pending_orders',
  'total_collectable_amount',
];

// Top-of-fold priority order for the default (no-keys) path. These are
// the cards the operator sees first; everything else is hidden behind
// "See more" so the dashboard isn't dominated by 25 lifecycle buckets
// at once. Order matters — first item is leftmost in the grid.
const PRIORITY_KEYS = [
  'total_orders',
  'delivered',
  'cancelled',
  'pending',
  'pickup_requested',
  'pickup_on_hold',
  'return_to_merchant',
  'in_transit',
];

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

const titleCase = (s) =>
  s
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

const formatValue = (key, value) => {
  if (key.endsWith('_amount') || key === 'total_collectable_amount') {
    return `৳ ${fmt(value)}`;
  }
  return fmt(value);
};

export default function OrderStatsCards({
  stats,
  loading,
  columns = 4,
  keys, // optional whitelist + ordering
  compact = false,
  // Strip every money-valued card (fees, discount, collectable, total
  // amount). Useful for a pure status-breakdown view where the operator
  // only wants to see "how many orders are in each lifecycle bucket".
  hideAmounts = false,
}) {
  const [expanded, setExpanded] = useState(false);
  // Compact mode packs more cards per row (up to 8 on wide screens) and
  // tightens the inter-card gap so all of Pathao's ~25 status buckets
  // can be shown on the dashboard without dominating the page.
  const colClass = compact
    ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8'
    : columns === 3
      ? 'sm:grid-cols-2 lg:grid-cols-3'
      : columns === 5
        ? 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
        : 'sm:grid-cols-2 lg:grid-cols-4';
  const gapClass = compact ? 'gap-2.5' : 'gap-4';
  const skeletonHeight = compact ? 'h-20' : 'h-28';

  if (loading) {
    return (
      <div className={`mb-4 grid grid-cols-1 ${gapClass} ${colClass}`}>
        {Array.from({ length: keys?.length || (compact ? 12 : 4) }).map(
          (_, i) => (
            <Skeleton key={i} height={skeletonHeight} />
          ),
        )}
      </div>
    );
  }
  if (!stats) return null;

  let ordered;
  if (keys && keys.length) {
    ordered = keys.filter((k) => stats[k] != null);
    if (hideAmounts) ordered = ordered.filter((k) => !MONEY_KEYS.has(k));
  } else {
    // Build ordered list: headline cards first, then stage cards.
    const baseKeys = Object.entries(stats)
      .filter(([k, v]) => {
        if (typeof v !== 'number') return false;
        if (k.endsWith('_amount') || k.endsWith('_percentage')) return false;
        if (hideAmounts && MONEY_KEYS.has(k)) return false;
        // Fees/discount don't end with _amount so they would otherwise
        // slip through as if they were status counts. Drop them only
        // when hideAmounts is on.
        if (
          hideAmounts &&
          (k.endsWith('_fee') || k === 'total_discount')
        ) {
          return false;
        }
        return true;
      })
      .map(([k]) => k);

    ordered = [
      ...HEADLINE.filter((k) => baseKeys.includes(k)),
      ...(hideAmounts ? [] : ['total_collectable_amount']),
      ...baseKeys.filter((k) => !HEADLINE.includes(k)),
    ].filter((k) => stats[k] != null);
  }

  // Cleanup pass:
  //  · Drop the "Pending Orders" aggregate when any of its component
  //    buckets is already visible — otherwise the same orders are
  //    double-counted to the eye (the aggregate equals the sum of
  //    those buckets).
  //  · Drop any status bucket whose count is 0. The operator only
  //    wants to see lifecycle stages with actual orders in them —
  //    rendering "0 Pending · 0 In Transit · 0 Cancelled · …" across
  //    20 cards is pure noise. Money cards (Collectable etc.) keep
  //    their own rules and are unaffected here.
  const PENDING_COMPONENTS = ['pending', 'pickup_requested', 'pickup_on_hold'];
  if (PENDING_COMPONENTS.some((k) => ordered.includes(k))) {
    ordered = ordered.filter((k) => k !== 'total_pending_orders');
  }
  ordered = ordered.filter((k) => {
    // Keep money / collectable cards regardless of value — that path
    // is gated by hideAmounts above. Only status-count buckets get
    // the zero filter.
    if (MONEY_KEYS.has(k)) return true;
    // Always keep the headline Total Orders card, even at 0. When
    // there are no orders in the range we still want the operator to
    // see a clean "Total Orders: 0" tile rather than an empty section
    // that looks like a load failure.
    if (k === 'total_orders') return true;
    return Number(stats[k] ?? 0) !== 0;
  });

  if (!ordered.length) return null;

  // Priority / collapse pass — only in the default (no-keys) path. When
  // `keys` was explicitly passed the caller curated the list, so we
  // render it as-is.
  //
  // Behavior the operator asked for:
  //   · Show every non-zero card up to a row's worth (8 on wide screens).
  //   · If there are MORE than 8 non-zero cards, tuck the overflow
  //     behind a "See N more" toggle.
  //   · If there are 8 or fewer, render them all — no toggle, no
  //     dangling button that does nothing.
  // PRIORITY_KEYS still controls the *order* (so Total Orders /
  // Delivered / Cancelled lead) — it just no longer controls
  // visibility.
  const VISIBLE_LIMIT = 8;
  let visible = ordered;
  let extras = [];
  if (!(keys && keys.length)) {
    const priorityFirst = [
      ...PRIORITY_KEYS.filter((k) => ordered.includes(k)),
      ...ordered.filter((k) => !PRIORITY_KEYS.includes(k)),
    ];
    if (priorityFirst.length > VISIBLE_LIMIT) {
      extras = priorityFirst.slice(VISIBLE_LIMIT);
      visible = expanded ? priorityFirst : priorityFirst.slice(0, VISIBLE_LIMIT);
    } else {
      visible = priorityFirst;
    }
  }
  const useCollapse = extras.length > 0;

  return (
    <div className="mb-4">
    <div className={`grid grid-cols-1 ${gapClass} ${colClass}`}>
      {visible.map((key) => {
        const value = stats[key];
        const amount = stats[`${key}_amount`];
        const percentage = stats[`${key}_percentage`];
        const Icon = ICONS[key] || ShoppingBag;
        const accent = ACCENTS[key] || 'indigo';
        const sub = [
          percentage != null && Number(percentage) > 0
            ? `${fmt(percentage)}%`
            : null,
          amount > 0 && key !== 'total_collectable_amount'
            ? `৳ ${fmt(amount)}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <StatCard
            key={key}
            label={LABELS[key] || titleCase(key)}
            value={formatValue(key, value)}
            sub={sub || undefined}
            icon={Icon}
            accent={accent}
            compact={compact}
          />
        );
      })}
    </div>
      {useCollapse && extras.length > 0 && (
        <div className="mt-2.5 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white/60 px-3 py-1 text-[11px] font-semibold text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
          >
            {expanded ? (
              <>
                <ChevronUp size={12} />
                Show less
              </>
            ) : (
              <>
                <ChevronDown size={12} />
                See {extras.length} more
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
