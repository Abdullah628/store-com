import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Search,
  Filter,
  FilterX,
  ChevronLeft,
  ChevronRight,
  Eye,
  X,
  Monitor,
  Smartphone,
  Tablet,
  Bot,
  Globe,
  Clock,
  User as UserIcon,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  Download,
  Trash2,
  Lock,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchActivityLog,
  fetchActivityLogEntry,
  fetchActivityLogFilters,
  purgeActivityLog,
  exportActivityLogCsv,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Spinner from '../components/Spinner.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

// Pretty time helper — relative for the last 24h, absolute beyond that.
function timeLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Friendly nouns for the things the operator actually deals with.
// Built from `targetType` (capitalised camelCase from Mongoose) AND
// `path` (lower-case resource segment) so we cover both code paths:
// the diff-writer sets targetType explicitly, while the generic
// middleware infers it from the URL.
const RESOURCE_NAMES = {
  PurchaseOrder: { one: 'purchase order', many: 'purchase orders' },
  CapitalEntry: { one: 'capital entry', many: 'capital entries' },
  EmailTemplate: { one: 'email template', many: 'email templates' },
  Customer: { one: 'customer', many: 'customers' },
  Child: { one: 'child profile', many: 'child profiles' },
  Vendor: { one: 'vendor', many: 'vendors' },
  Expense: { one: 'expense', many: 'expenses' },
  Order: { one: 'order', many: 'orders' },
  Automation: { one: 'automation', many: 'automations' },
  Product: { one: 'product', many: 'products' },
  CostLot: { one: 'stock lot', many: 'stock lots' },
  // Path-derived (lowercase URL segment after `/api/`).
  'purchase-orders': { one: 'purchase order', many: 'purchase orders' },
  'cost-lots': { one: 'stock lot', many: 'stock lots' },
  capital: { one: 'capital entry', many: 'capital entries' },
  email: { one: 'email', many: 'emails' },
  messaging: { one: 'message', many: 'messages' },
  customers: { one: 'customer', many: 'customers' },
  vendors: { one: 'vendor', many: 'vendors' },
  expenses: { one: 'expense', many: 'expenses' },
  orders: { one: 'order', many: 'orders' },
  automations: { one: 'automation', many: 'automations' },
  products: { one: 'product', many: 'products' },
  users: { one: 'team member', many: 'team members' },
  companies: { one: 'company', many: 'companies' },
  notifications: { one: 'notification', many: 'notifications' },
  pathao: { one: 'Pathao consignment', many: 'Pathao consignments' },
  deliveries: { one: 'delivery', many: 'deliveries' },
  'product-packages': { one: 'product package', many: 'product packages' },
  'order-statuses': { one: 'order status', many: 'order statuses' },
  'stock-adjustments': { one: 'stock adjustment', many: 'stock adjustments' },
};

// Look up the friendly noun by best available signal.
function resourceLabel(row, plural = false) {
  const key =
    RESOURCE_NAMES[row.targetType] ||
    RESOURCE_NAMES[(row.path || '').split('/').filter(Boolean)[0]];
  if (!key) return plural ? 'records' : 'record';
  return plural ? key.many : key.one;
}

// The specific record an action touched — its name (preferred) or a
// short #id — so the headline says WHICH thing changed, not just the
// type. Empty when we have neither.
function targetLabel(row) {
  const name =
    row.meta?.name || row.diff?.after?.name || row.diff?.after?.title;
  if (name) return `“${String(name).slice(0, 60)}”`;
  if (row.targetId) {
    const id = String(row.targetId);
    return `#${id.length > 8 ? id.slice(-6) : id}`;
  }
  return '';
}

// Turn an action slug into a plain-English sentence + matching icon
// and colour. Returns:
//   { Icon, tone, headline, subline }
// `headline` is a complete sentence with no jargon. `subline` is the
// raw action slug for power-users who want to filter by it but is
// rendered in muted text so it doesn't dominate the row.
function describeAction(row) {
  const action = row.action || '';
  const noun = resourceLabel(row);
  const target = targetLabel(row);
  const withTarget = (verbPhrase) =>
    target ? `${verbPhrase} ${target}` : verbPhrase;

  // Auth events
  if (action === 'auth.login') {
    return {
      Icon: CheckCircle2,
      tone: 'emerald',
      headline: 'Logged in',
      subline: 'Successful sign-in',
    };
  }
  if (action === 'auth.logout') {
    return {
      Icon: ArrowRight,
      tone: 'slate',
      headline: 'Logged out',
      subline: 'Session ended',
    };
  }
  if (action === 'auth.login_failed') {
    return {
      Icon: XCircle,
      tone: 'rose',
      headline: 'Failed sign-in attempt',
      subline: 'Wrong password or unknown email',
    };
  }
  if (action === 'auth.impersonate_start') {
    return {
      Icon: UserIcon,
      tone: 'amber',
      headline: 'Started impersonating another user',
      subline: 'Admin tool',
    };
  }
  if (action === 'auth.impersonate_stop') {
    return {
      Icon: ArrowRight,
      tone: 'slate',
      headline: 'Stopped impersonating',
      subline: 'Returned to own account',
    };
  }

  // Resource verbs
  if (action.endsWith('.create')) {
    return {
      Icon: CheckCircle2,
      tone: 'emerald',
      headline: withTarget(`Added ${noun}`),
      subline: action,
    };
  }
  if (action.endsWith('.update')) {
    const summary = row.diff?.summary || '';
    return {
      Icon: AlertTriangle,
      tone: 'amber',
      headline: withTarget(`Updated ${noun}`),
      subline: summary || action,
    };
  }
  if (action.endsWith('.delete')) {
    return {
      Icon: XCircle,
      tone: 'rose',
      headline: withTarget(`Deleted ${noun}`),
      subline: action,
    };
  }

  // Catch-all: humanise the slug as best we can.
  return {
    Icon: Activity,
    tone: 'sky',
    headline: action.replace(/[._-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()),
    subline: action,
  };
}

// Field-name → human label for the diff view. Falls back to the
// camelCase split for anything not in the map so adding a new
// audited field doesn't crash the page — it just reads a little
// nerdier for that field until someone adds it here.
const FIELD_LABELS = {
  poNumber: 'PO number',
  vendorName: 'Vendor',
  shippingCost: 'Shipping cost',
  discountAmount: 'Discount',
  paymentStatus: 'Payment status',
  partialPaidAmount: 'Partial payment',
  orderDate: 'Order date',
  expectedArrivalDate: 'Expected arrival',
  trackingStage: 'Tracking stage',
  starRating: 'Stars',
  isBlocked: 'Blocked',
  isDeleted: 'Deleted',
  firstName: 'First name',
  lastName: 'Last name',
  effectiveAt: 'Effective date',
  isActive: 'Active',
  autoTrigger: 'Auto-trigger',
  manualTags: 'Tags',
};
function fieldLabel(field) {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  return field
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase());
}

// Best-effort human format for a diff value. Numbers keep their
// natural type so the diff still reads as "1500 → 2000"; arrays
// collapse to a count; objects render as JSON in a smaller font (only
// shown when expanded).
// Friendly label for the filter dropdown — calls describeAction with
// a minimal row so we can reuse the same noun map. Falls back to the
// raw slug for actions outside our catalog.
function friendlyActionName(action) {
  const fakeRow = { action, path: '', targetType: '' };
  const { headline } = describeAction(fakeRow);
  if (action === headline || headline.startsWith('Created a new record')) {
    return action;
  }
  return `${headline} (${action})`;
}

// Rewrite the backend's diff summary so field names read as proper
// English. Backend gives us e.g. "amount: 100 → 150; description: ..."
// We split on `;`, prefix each chunk with its friendly label, and
// rejoin with bullets. Anything weird falls through unchanged.
function humaniseDiffSummary(summary) {
  if (!summary) return '';
  return summary
    .split(';')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const match = chunk.match(/^(\w+):\s*(.*)$/);
      if (!match) return chunk;
      const [, field, rest] = match;
      return `${fieldLabel(field)}: ${rest}`;
    })
    .join(' · ');
}

// What actually changed, in plain English. Prefers a curated before→after
// diff; otherwise lists the fields the user submitted (so even an
// un-audited resource reads as "Price: 120 · Stock: 50"). Returns '' when
// there's nothing meaningful to show.
function changeSummary(row) {
  if (row.diff?.summary) return humaniseDiffSummary(row.diff.summary);
  const fields = row.meta?.fields;
  if (Array.isArray(fields) && fields.length) {
    return fields
      .slice(0, 6)
      .map((f) => `${fieldLabel(f.field)}: ${formatFieldValueShort(f.value)}`)
      .join(' · ');
  }
  return '';
}

// Compact value formatter for the inline change list.
function formatFieldValueShort(v) {
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  if (typeof v === 'number') return v.toLocaleString();
  const s = String(v ?? '');
  return s.length > 40 ? `${s.slice(0, 40)}…` : s || '—';
}

function formatFieldValue(v) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return v.toLocaleString();
  if (Array.isArray(v)) {
    if (v.length === 0) return '(empty)';
    if (v.every((x) => typeof x === 'string')) return v.join(', ');
    return `${v.length} item${v.length === 1 ? '' : 's'}`;
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function deviceIcon(kind) {
  if (kind === 'mobile') return Smartphone;
  if (kind === 'tablet') return Tablet;
  if (kind === 'bot') return Bot;
  return Monitor;
}

const TONE_CLASSES = {
  emerald: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  rose: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  amber: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  sky: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  slate: 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

export default function ActivityLog() {
  const { user } = useAuth();
  const toast = useToast();
  // Only owners (and master) can purge / export. The buttons stay
  // hidden for everyone else; the backend also enforces the same
  // gate as a defense-in-depth.
  const canManage = ['owner', 'master'].includes(user?.role);

  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [actorId, setActorId] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [targetType, setTargetType] = useState('');
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [viewing, setViewing] = useState(null);
  // null when closed; an object { mode: 'export' | 'purge' } when one
  // of the owner actions is being configured. Sharing a single state
  // keeps only one modal open at a time.
  const [manageModal, setManageModal] = useState(null);

  const filtersQuery = useTenantQuery({
    queryKey: ['activity-log-filters'],
    queryFn: fetchActivityLogFilters,
  });
  const actors = filtersQuery.data?.actors || [];
  const actions = filtersQuery.data?.actions || [];
  const targetTypes = filtersQuery.data?.targetTypes || [];

  const params = useMemo(() => {
    const p = { page, pageSize };
    if (query.trim()) p.q = query.trim();
    if (actorId) p.actorId = actorId;
    if (actionFilter) p.action = actionFilter;
    if (targetType) p.targetType = targetType;
    if (method) p.method = method;
    if (from) p.from = from;
    if (to) p.to = to;
    return p;
  }, [query, page, pageSize, actorId, actionFilter, targetType, method, from, to]);

  const logQuery = useTenantQuery({
    queryKey: ['activity-log', params],
    queryFn: () => fetchActivityLog(params),
  });
  const items = logQuery.data?.items || [];
  const pagination = logQuery.data?.pagination || {
    page: 1,
    pageSize,
    total: 0,
    totalPages: 1,
  };

  const hasActiveFilters =
    !!query.trim() ||
    !!actorId ||
    !!actionFilter ||
    !!targetType ||
    !!method ||
    !!from ||
    !!to;

  const clearFilters = () => {
    setQuery('');
    setActorId('');
    setActionFilter('');
    setTargetType('');
    setMethod('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  // Reset to page 1 whenever a filter changes — otherwise the operator
  // can end up looking at "page 4 of 1".
  useEffect(() => {
    setPage(1);
  }, [query, actorId, actionFilter, targetType, method, from, to]);

  return (
    <>
      <TopBar
        title="Activity log"
        subtitle={
          pagination.total
            ? `${pagination.total.toLocaleString()} entries across the tenant`
            : 'Who did what, when, from where'
        }
        right={
          <>
            {canManage && (
              <>
                <button
                  onClick={() => setManageModal({ mode: 'export' })}
                  title="Download a CSV of activity in a date range"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-700/60 dark:bg-sky-950/30 dark:text-sky-300 dark:hover:bg-sky-950/50"
                >
                  <Download size={13} />
                  Export CSV
                </button>
                <button
                  onClick={() => setManageModal({ mode: 'purge' })}
                  title="Delete activity entries in a date range (passcode required)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-700/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
                >
                  <Trash2 size={13} />
                  Delete
                </button>
              </>
            )}
            <RefreshButton
              onClick={() => logQuery.refetch()}
              spinning={logQuery.isFetching}
            />
          </>
        }
      />

      {/* Filter bar */}
      <div className="glass mb-3 rounded-2xl p-3 shadow-sm">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search
              size={12}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search action, path, email, city, IP…"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <select
            value={actorId}
            onChange={(e) => setActorId(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Any actor</option>
            {actors.map((a) => (
              <option key={a._id} value={a._id}>
                {a.name || a.email}
              </option>
            ))}
          </select>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Any action</option>
            {actions.map((a) => (
              <option key={a} value={a}>
                {friendlyActionName(a)}
              </option>
            ))}
          </select>
          <select
            value={targetType}
            onChange={(e) => setTargetType(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Any target</option>
            {targetTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="">Any method</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
            <option value="DELETE">DELETE</option>
          </select>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
          <label className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </label>
          {hasActiveFilters && (
            <button
              onClick={clearFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <FilterX size={11} /> Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="glass overflow-hidden rounded-2xl shadow-sm">
        {logQuery.isLoading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
            <div className="rounded-full bg-sky-500/10 p-3 text-sky-500">
              <Filter size={28} />
            </div>
            <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No entries match your filters
            </div>
            <div className="text-xs text-slate-500">
              {hasActiveFilters
                ? 'Try clearing filters or broadening the date range.'
                : 'Activity will appear here as your team uses the system.'}
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((row) => {
              const { Icon, tone, headline, subline } = describeAction(row);
              const DeviceIcon = deviceIcon(row.device?.kind);
              const isFailed = row.statusCode >= 400;
              const whoName = row.actorEmail
                ? row.actorEmail.split('@')[0]
                : 'Someone';
              const whereParts = [
                row.geo?.city,
                row.geo?.region,
                row.geo?.country,
              ]
                .filter(Boolean)
                .join(', ');
              return (
                <li
                  key={row._id}
                  className="cursor-pointer px-4 py-3 transition hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  onClick={() => setViewing(row._id)}
                >
                  <div className="flex items-start gap-3">
                    {/* Avatar-style action icon */}
                    <span
                      className={clsx(
                        'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                        TONE_CLASSES[tone],
                        isFailed && 'ring-2 ring-rose-500/40',
                      )}
                    >
                      <Icon size={15} />
                    </span>

                    {/* Headline + details */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {whoName}
                        </span>
                        <span className="text-sm text-slate-700 dark:text-slate-200">
                          {headline.replace(/^./, (c) => c.toLowerCase())}
                        </span>
                        {row.actorRole && (
                          <span className="rounded-full bg-slate-200 px-1.5 py-0 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                            {row.actorRole}
                          </span>
                        )}
                        {isFailed && (
                          <span className="rounded-full bg-rose-500/15 px-1.5 py-0 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                            failed
                          </span>
                        )}
                      </div>
                      {/* What changed — curated diff, else the fields
                          the user touched, else a meaningful subline. */}
                      {(() => {
                        const detail =
                          changeSummary(row) ||
                          (subline && subline !== row.action ? subline : '');
                        return detail ? (
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                            {detail}
                          </div>
                        ) : null;
                      })()}
                      {/* Footer meta */}
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span
                          className="inline-flex items-center gap-1"
                          title={new Date(row.createdAt).toLocaleString()}
                        >
                          <Clock size={10} />
                          {timeLabel(row.createdAt)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Globe size={10} />
                          {whereParts || (row.ip ? 'IP unknown city' : 'local')}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <DeviceIcon size={10} />
                          {row.device?.browser
                            ? `${row.device.browser} on ${row.device.os}`
                            : 'Unknown device'}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setViewing(row._id);
                      }}
                      title="View details"
                      className="ml-2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      <Eye size={13} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {/* Pagination */}
        {pagination.total > 0 && (
          <div className="flex items-center justify-between gap-2 border-t border-slate-200/60 px-3 py-2 text-xs dark:border-slate-800/40">
            <div className="flex items-center gap-2 text-slate-500">
              <span>
                Page {pagination.page} of {pagination.totalPages} ·{' '}
                {pagination.total.toLocaleString()} entries
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-7 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {[20, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    {n}/page
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={pagination.page <= 1}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronLeft size={12} />
              </button>
              <button
                onClick={() =>
                  setPage((p) => Math.min(pagination.totalPages, p + 1))
                }
                disabled={pagination.page >= pagination.totalPages}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ChevronRight size={12} />
              </button>
            </div>
          </div>
        )}
      </div>

      {viewing && (
        <DetailModal id={viewing} onClose={() => setViewing(null)} />
      )}

      {manageModal && (
        <ManageModal
          mode={manageModal.mode}
          onClose={() => setManageModal(null)}
          onPurged={() => {
            logQuery.refetch();
            filtersQuery.refetch();
            setManageModal(null);
          }}
        />
      )}
    </>
  );
}

// ─── Manage modal (export / purge) ────────────────────────────────
// Shared shell so both date-range workflows feel consistent. Mode
// flips between the two — export needs only the range; purge also
// asks for the passcode.
function ManageModal({ mode, onClose, onPurged }) {
  const toast = useToast();
  // Default the range to the last 30 days for export and the last
  // 7 days for purge — destructive defaults should be narrow.
  const today = new Date();
  const ymd = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ago = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return ymd(d);
  };
  const [from, setFrom] = useState(mode === 'purge' ? ago(7) : ago(30));
  const [to, setTo] = useState(ymd(today));
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);

  const isPurge = mode === 'purge';
  const valid =
    from &&
    to &&
    from <= to &&
    (!isPurge || passcode.trim().length > 0);

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      if (isPurge) {
        const out = await purgeActivityLog({
          from,
          to,
          passcode: passcode.trim(),
        });
        toast.success(
          `Deleted ${out.deletedCount.toLocaleString()} activity entr${out.deletedCount === 1 ? 'y' : 'ies'}`,
        );
        onPurged?.();
      } else {
        const blob = await exportActivityLogCsv({ from, to });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `activity-log-${from}-to-${to}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        toast.success('CSV download started');
        onClose();
      }
    } catch (err) {
      const msg =
        err.response?.data?.error || err.message || 'Action failed';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div
              className={clsx(
                'rounded-full p-2',
                isPurge
                  ? 'bg-rose-500/10 text-rose-500'
                  : 'bg-sky-500/10 text-sky-500',
              )}
            >
              {isPurge ? <Trash2 size={16} /> : <Download size={16} />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {isPurge ? 'Delete activity entries' : 'Export activity to CSV'}
              </h3>
              <p className="text-xs text-slate-500">
                {isPurge
                  ? 'Permanently removes entries dated within the range.'
                  : 'Downloads entries in the range as a CSV file.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              From
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                max={to}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              To
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                min={from}
                max={ymd(today)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          {isPurge && (
            <>
              <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-2 text-[11px] text-rose-700 dark:border-rose-700/60 dark:bg-rose-950/30 dark:text-rose-200">
                <strong>This cannot be undone.</strong> A marker entry is
                written outside the deleted range so the audit trail still
                records that the deletion happened.
              </div>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <Lock size={11} /> Passcode
                </span>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  autoComplete="off"
                  autoFocus
                  placeholder="Enter the delete passcode"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <span className="text-[10px] font-normal italic text-slate-500">
                  Required to authorise the delete. Shared only with users
                  permitted to purge history.
                </span>
              </label>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!valid || busy}
            className={clsx(
              'inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-50',
              isPurge
                ? 'bg-gradient-to-r from-rose-500 to-rose-600'
                : 'bg-gradient-to-r from-sky-500 to-sky-600',
            )}
          >
            {busy ? (
              <Spinner size={12} />
            ) : isPurge ? (
              <Trash2 size={12} />
            ) : (
              <Download size={12} />
            )}
            {isPurge ? 'Delete' : 'Download'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Detail modal ──────────────────────────────────────────────────
function DetailModal({ id, onClose }) {
  const entryQuery = useTenantQuery({
    queryKey: ['activity-log-entry', id],
    queryFn: () => fetchActivityLogEntry(id),
  });
  const entry = entryQuery.data;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Activity size={14} className="text-sky-500" />
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Activity entry
              </h3>
            </div>
            {entry && (
              <p className="mt-1 truncate text-[11px] text-slate-500">
                {new Date(entry.createdAt).toLocaleString()}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
        {entryQuery.isLoading || !entry ? (
          <div className="flex-1 space-y-2 p-5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5">
            <Story entry={entry} />
            {entry.diff?.changedFields?.length > 0 && (
              <FriendlyDiff diff={entry.diff} />
            )}
            {!entry.diff?.changedFields?.length &&
              Array.isArray(entry.meta?.fields) &&
              entry.meta.fields.length > 0 && (
                <SubmittedFields fields={entry.meta.fields} />
              )}
            <details className="mt-4 rounded-lg border border-slate-200 dark:border-slate-700">
              <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-slate-500">
                Technical details
              </summary>
              <div className="space-y-1 border-t border-slate-200 p-3 text-[11px] dark:border-slate-700">
                <TechRow label="Action code" value={entry.action} mono />
                <TechRow label="Method" value={entry.method || '—'} mono />
                <TechRow label="Path" value={entry.path || '—'} mono />
                <TechRow label="Target ID" value={entry.targetId || '—'} mono />
                <TechRow label="HTTP status" value={String(entry.statusCode || 200)} />
                <TechRow label="IP address" value={entry.ip || '—'} mono />
                <TechRow label="User-Agent" value={entry.userAgent || '—'} mono small />
              </div>
            </details>
            {entry.meta && (
              <details className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700">
                <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-semibold text-slate-500">
                  Extra metadata
                </summary>
                <pre className="overflow-x-auto rounded-b-lg bg-slate-50 p-2 text-[11px] dark:bg-slate-950">
                  {JSON.stringify(entry.meta, null, 2)}
                </pre>
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Plain-English story panel — opens the modal with WHO did WHAT
// WHERE, in prose. Same data as the techy grid we had before, but
// reorganised so a non-developer reads it left-to-right.
function Story({ entry }) {
  const { Icon, tone, headline, subline } = describeAction(entry);
  const actorName = entry.actor?.name || entry.actorEmail?.split('@')[0] || 'Someone';
  const when = new Date(entry.createdAt);
  const whenAbs = when.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const where = [entry.geo?.city, entry.geo?.region, entry.geo?.country]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-700 dark:bg-slate-900/40">
        <span
          className={clsx(
            'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
            TONE_CLASSES[tone],
          )}
        >
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold text-slate-900 dark:text-white">
            {actorName} {headline.replace(/^./, (c) => c.toLowerCase())}
          </div>
          {(entry.diff?.summary || subline) && (
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {entry.diff?.summary
                ? humaniseDiffSummary(entry.diff.summary)
                : subline}
            </div>
          )}
        </div>
      </div>

      {/* Quick facts */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <FactCard icon={Clock} label="When" value={whenAbs} />
        <FactCard
          icon={Globe}
          label="From"
          value={where || (entry.ip ? `IP ${entry.ip}` : 'Office / local network')}
          subtitle={where && entry.ip ? entry.ip : ''}
        />
        <FactCard
          icon={deviceIcon(entry.device?.kind)}
          label="Device"
          value={
            entry.device?.browser
              ? `${entry.device.browser} on ${entry.device.os}`
              : 'Unknown'
          }
          subtitle={entry.device?.kind || ''}
        />
        <FactCard
          icon={UserIcon}
          label="Who"
          value={actorName}
          subtitle={entry.actorEmail || ''}
        />
        {entry.actorRole && (
          <FactCard icon={UserIcon} label="Role" value={entry.actorRole} />
        )}
        {entry.targetType && (
          <FactCard
            icon={Activity}
            label="Affected"
            value={resourceLabel(entry).replace(/^./, (c) => c.toUpperCase())}
            subtitle={entry.targetId ? `#${entry.targetId.slice(-8)}` : ''}
          />
        )}
      </div>
    </div>
  );
}

function FactCard({ icon: Icon, label, value, subtitle }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
        <Icon size={11} />
        {label}
      </div>
      <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
        {value || '—'}
      </div>
      {subtitle && (
        <div className="mt-0.5 truncate text-[10px] text-slate-500">
          {subtitle}
        </div>
      )}
    </div>
  );
}

function TechRow({ label, value, mono, small }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="font-semibold text-slate-500">{label}</span>
      <span
        className={clsx(
          'min-w-0 flex-1 break-all text-right text-slate-700 dark:text-slate-200',
          mono && 'font-mono',
          small && 'text-[10px]',
        )}
      >
        {value}
      </span>
    </div>
  );
}

// Friendly diff — uses fieldLabel() and formatFieldValue() so the
// operator sees "Stars: 3 → 4" not "starRating: 3 → 4".
function FriendlyDiff({ diff }) {
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-700/60 dark:bg-amber-950/20">
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-300">
        <AlertTriangle size={12} />
        What changed
      </h4>
      <ul className="divide-y divide-amber-200/60 dark:divide-amber-700/40">
        {diff.changedFields.map((field) => {
          const before = diff.before?.[field];
          const after = diff.after?.[field];
          return (
            <li
              key={field}
              className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[120px_1fr] sm:items-center sm:gap-3"
            >
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                {fieldLabel(field)}
              </span>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] text-rose-700 line-through dark:bg-rose-950/40 dark:text-rose-300">
                  {formatFieldValue(before)}
                </span>
                <ArrowRight size={11} className="text-slate-400" />
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {formatFieldValue(after)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// The fields a user submitted on a create/update for resources that
// don't carry a curated before→after diff. Reads as a plain table:
// "Price → 120, Stock → 50".
function SubmittedFields({ fields }) {
  return (
    <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/40 p-3 dark:border-sky-700/60 dark:bg-sky-950/20">
      <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
        <Activity size={12} />
        Details submitted
      </h4>
      <ul className="divide-y divide-sky-200/60 dark:divide-sky-700/40">
        {fields.map((f) => (
          <li
            key={f.field}
            className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[140px_1fr] sm:items-center sm:gap-3"
          >
            <span className="text-[11px] font-semibold text-sky-800 dark:text-sky-200">
              {fieldLabel(f.field)}
            </span>
            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {formatFieldValue(f.value)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
