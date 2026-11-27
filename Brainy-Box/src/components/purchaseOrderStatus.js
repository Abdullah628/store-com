export const STATUS_TONE = {
  draft:
    'bg-slate-500/15 text-slate-700 ring-slate-500/30 dark:text-slate-300',
  pending:
    'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  approved:
    'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  receiving:
    'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  closed:
    'bg-teal-500/15 text-teal-700 ring-teal-500/30 dark:text-teal-300',
  rejected:
    'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
};

export const STATUS_LABEL = {
  draft: 'Draft',
  pending: 'Pending Approval',
  approved: 'Approved',
  receiving: 'Receiving',
  closed: 'Closed',
  rejected: 'Rejected',
};

// Parcel-tracking stage — separate from the approval status. Mostly
// informational once the PO has been approved + ordered with the vendor.
export const TRACKING_STAGES = [
  'pending',
  'ordered',
  'shipping',
  'on_warehouse',
  'delivered',
];
export const TRACKING_LABEL = {
  pending:      'Pending',
  ordered:      'Ordered',
  shipping:     'Shipping',
  on_warehouse: 'At warehouse',
  delivered:    'Delivered',
};
export const TRACKING_TONE = {
  pending:
    'bg-slate-500/15 text-slate-700 ring-slate-500/30 dark:text-slate-300',
  ordered:
    'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  shipping:
    'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  on_warehouse:
    'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
  delivered:
    'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
};
