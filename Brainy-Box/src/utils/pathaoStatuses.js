// Canonical list of Pathao order statuses (mirrors the merchant panel).
export const PATHAO_STATUSES = [
  'Pending',
  'Pickup Requested',
  'Pickup On Hold',
  'Pickup Cancel',
  'Picked',
  'At Sorting',
  'At Sorting Hub',
  'In Transit',
  'At Delivery Hub',
  'Assigned for Delivery',
  'Out For Delivery',
  'On Hold',
  'Return Requested',
  'Reattempt Requested',
  'Delivered',
  'Delivery',
  'Partial Delivery',
  'Exchange',
  'Returned',
  'Paid Return',
  'Returned To Inventory',
  'Return In Transit',
  'Return At Sorting',
  'Assigned for return',
  'First Mile Hub',
  'Return To Merchant',
  'Returned To Merchant',
  'At Inventory',
];

const TERMINAL = new Set([
  'Delivered',
  'Delivery',
  'Partial Delivery',
  'Returned',
  'Paid Return',
  'Returned To Inventory',
  'Returned To Merchant',
  'Return To Merchant',
  'Pickup Cancel',
  'Exchange',
  'At Inventory',
]);

const RETURN_LIKE = new Set([
  'Returned',
  'Paid Return',
  'Returned To Inventory',
  'Returned To Merchant',
  'Return To Merchant',
  'Return In Transit',
  'Return At Sorting',
  'Return Requested',
  'Assigned for return',
]);

export function isTerminalStatus(s) {
  return TERMINAL.has(s);
}

export function isReturnLikeStatus(s) {
  return RETURN_LIKE.has(s);
}

// Map a Pathao status → a category bucket for our stats.
export function statusToBucket(status) {
  if (status === 'Delivered' || status === 'Delivery') return 'delivered';
  if (status === 'Partial Delivery') return 'partial_delivery';
  if (RETURN_LIKE.has(status)) return 'returned';
  if (status === 'Exchange') return 'exchange';
  if (status === 'On Hold') return 'on_hold';
  if (status === 'Pending' || status === 'Pickup Requested' || status === 'Pickup On Hold')
    return 'pending';
  if (status === 'At Sorting' || status === 'At Sorting Hub') return 'at_sorting';
  if (status === 'In Transit') return 'in_transit';
  if (status === 'At Delivery Hub') return 'at_delivery_hub';
  if (status === 'Assigned for Delivery' || status === 'Out For Delivery')
    return 'assigned_for_delivery';
  return 'other';
}

// Tailwind classes for each canonical status pill.
export const STATUS_STYLES = {
  Pending: 'bg-slate-500/10 text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-400',
  'Pickup Requested':
    'bg-slate-500/10 text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-400',
  'Pickup On Hold':
    'bg-sky-500/10 text-sky-700 ring-1 ring-sky-500/20 dark:text-sky-400',
  'Pickup Cancel':
    'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
  Picked: 'bg-cyan-500/10 text-cyan-700 ring-1 ring-cyan-500/20 dark:text-cyan-400',
  'At Sorting':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  'At Sorting Hub':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  'In Transit':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  'At Delivery Hub':
    'bg-blue-500/10 text-blue-700 ring-1 ring-blue-500/20 dark:text-blue-400',
  'Assigned for Delivery':
    'bg-cyan-500/10 text-cyan-700 ring-1 ring-cyan-500/20 dark:text-cyan-400',
  'Out For Delivery':
    'bg-cyan-500/10 text-cyan-700 ring-1 ring-cyan-500/20 dark:text-cyan-400',
  'On Hold':
    'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
  'Return Requested':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Reattempt Requested':
    'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
  Delivered:
    'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  Delivery:
    'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  'Partial Delivery':
    'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  Exchange:
    'bg-fuchsia-500/10 text-fuchsia-700 ring-1 ring-fuchsia-500/20 dark:text-fuchsia-400',
  Returned:
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Paid Return':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Returned To Inventory':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Return In Transit':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Return At Sorting':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Assigned for return':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'First Mile Hub':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  'Return To Merchant':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Returned To Merchant':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'At Inventory':
    'bg-slate-500/10 text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-400',
};

export function styleForStatus(status) {
  return (
    STATUS_STYLES[status] ||
    'bg-slate-500/10 text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-400'
  );
}
