import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  Users as UsersIcon,
  RefreshCw,
  Star,
  Phone,
  Mail,
  Baby,
  Info,
  X,
  FilterX,
  Trash2,
  RotateCcw,
  Plus,
  Download,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchCustomers,
  syncCustomersFromOrders,
  fetchCustomerSettings,
  updateCustomerSettings,
  createCustomer as createCustomerApi,
  deleteCustomerApi,
  restoreCustomerApi,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import CustomerDetail from '../components/CustomerDetail.jsx';
import CustomerExportDialog from '../components/CustomerExportDialog.jsx';
import {
  SEGMENT_TONE,
  TAG_TONE,
} from '../components/CustomerChip.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import Spinner from '../components/Spinner.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
    Number(n) || 0,
  );

const SEGMENT_TABS = [
  { id: 'all', label: 'All' },
  { id: 'platinum', label: 'Platinum' },
  { id: 'gold', label: 'Gold' },
  { id: 'silver', label: 'Silver' },
  { id: 'bronze', label: 'Bronze' },
];

// "Customers" = at least one order ever. "Leads" = a contact we know about
// (e.g. from the popup) who hasn't purchased yet — CRM-standard terms so
// this reads clearly next to the segment tabs above.
const ORDERED_TABS = [
  { id: 'all', label: 'All' },
  { id: 'yes', label: 'Customers' },
  { id: 'no', label: 'Leads' },
];

const SORT_OPTIONS = [
  { id: 'recent', label: 'Recent activity' },
  { id: 'spent', label: 'Top spenders' },
  { id: 'orders', label: 'Order count' },
  { id: 'stars', label: 'Star rating' },
];

export default function Customers() {
  const toast = useToast();
  const dialog = useDialog();
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState('all');
  const [ordered, setOrdered] = useState('all');
  const [sort, setSort] = useState('recent');
  const [tagFilter, setTagFilter] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  // Open the customer detail directly when navigated here from another
  // page (e.g. an Orders row's CustomerChip click).
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const id = location.state?.openCustomerId;
    if (id) {
      setOpenId(id);
      navigate('/customers', { replace: true, state: {} });
    }
  }, [location.state, navigate]);

  // ── Server state via TanStack Query (tenant-scoped, cached) ──────
  const customersQuery = useTenantQuery({
    queryKey: ['customers', segment, sort, tagFilter, showArchived, ordered],
    queryFn: () =>
      fetchCustomers({
        segment: segment !== 'all' ? segment : undefined,
        sort,
        tag: tagFilter || undefined,
        onlyDeleted: showArchived ? 'true' : undefined,
        ordered: ordered !== 'all' ? ordered : undefined,
      }),
  });
  const items = customersQuery.data?.items ?? null;
  const loading = customersQuery.isLoading;
  const refreshing = customersQuery.isFetching && !customersQuery.isLoading;

  const load = async () => {
    try {
      await customersQuery.refetch();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  // Debounced search — filter locally since the API returns up to 500.
  const filtered = useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (c) =>
        c.phone?.includes(q) ||
        c.email?.toLowerCase().includes(q) ||
        c.firstName?.toLowerCase().includes(q) ||
        c.lastName?.toLowerCase().includes(q),
    );
  }, [items, query]);

  useEffect(() => setPage(1), [segment, sort, tagFilter, query, ordered]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(filtered, page, DEFAULT_PAGE_SIZE),
    [filtered, page],
  );

  const onDeleteRow = async (e, customer) => {
    e.stopPropagation();
    const ok = await dialog.confirm({
      title: `Delete ${customer.firstName || customer.phone}?`,
      message:
        "This soft-deletes the customer. Their orders stay in WooCommerce, but the customer record is hidden and won't be auto-recreated when new orders arrive. You can restore from the Archive view.",
      variant: 'danger',
      confirmLabel: 'Delete customer',
    });
    if (!ok) return;
    try {
      await deleteCustomerApi(customer.id);
      toast.success('Customer deleted');
      load({ refresh: true });
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const onRestoreRow = async (e, customer) => {
    e.stopPropagation();
    try {
      await restoreCustomerApi(customer.id);
      toast.success(`${customer.firstName || customer.phone} restored`);
      load({ refresh: true });
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const syncFromOrders = async () => {
    setSyncing(true);
    try {
      const r = await syncCustomersFromOrders();
      toast.success(
        `Synced — ${r.created} new, ${r.updated} updated`,
      );
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <TopBar
        title="Customers"
        subtitle={items ? `${items.length} customer${items.length === 1 ? '' : 's'}` : ''}
        right={
          <>
            <button
              onClick={() => setHelpOpen(true)}
              title="What do these segments and tags mean?"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <Info size={15} />
            </button>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, phone, email…"
                className="h-9 w-40 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 lg:w-56 xl:w-64 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <RefreshButton onClick={() => load({ refresh: true })} spinning={refreshing} />
            <button
              onClick={syncFromOrders}
              disabled={syncing}
              title="Rebuild customers from every WooCommerce order in this company"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-0 xl:px-3 w-9 xl:w-auto text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              {syncing ? <Spinner size={13} /> : <RefreshCw size={13} />}
              <span className="hidden xl:inline">Sync from orders</span>
            </button>
            <button
              onClick={() => setExportOpen(true)}
              title="Export customers to Excel — pick columns, reorder them, filter by join date"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-0 xl:px-3 w-9 xl:w-auto text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <Download size={13} />
              <span className="hidden xl:inline">Export</span>
            </button>
            <button
              onClick={() => setCreateOpen(true)}
              title="Add a customer manually — no order required"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-0 xl:px-3 w-9 xl:w-auto text-xs font-semibold text-white shadow-md shadow-emerald-500/30"
            >
              <Plus size={14} />
              <span className="hidden xl:inline">New customer</span>
            </button>
          </>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {SEGMENT_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setSegment(t.id)}
            className={clsx(
              'rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize transition',
              segment === t.id
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-white/50 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400',
            )}
          >
            {t.label}
          </button>
        ))}
        <div className="ml-2 flex items-center gap-1 rounded-lg border border-slate-200 p-0.5 dark:border-slate-700">
          {ORDERED_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setOrdered(t.id)}
              className={clsx(
                'rounded-md px-2.5 py-1 text-[11px] font-semibold transition',
                ordered === t.id
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="ml-2 flex items-center gap-1 text-[11px] text-slate-500">
          Tag:
          {['', 'fraud', 'vip', 'repeat', 'high_cancel', 'at_risk'].map((t) => (
            <button
              key={t || 'any'}
              onClick={() => setTagFilter(t)}
              className={clsx(
                'rounded px-2 py-0.5 text-[10px] font-semibold transition',
                tagFilter === t
                  ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800',
              )}
            >
              {t || 'any'}
            </button>
          ))}
        </div>
        <button
          onClick={() => setShowArchived((v) => !v)}
          title={
            showArchived
              ? 'Show active customers only'
              : 'Show only soft-deleted customers — click any to restore'
          }
          className={clsx(
            'ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition',
            showArchived
              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              : 'border-slate-200 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300',
          )}
        >
          {showArchived ? 'Showing archived' : 'Show archived'}
        </button>
        {(segment !== 'all' ||
          tagFilter !== '' ||
          sort !== 'recent' ||
          query !== '' ||
          showArchived ||
          ordered !== 'all') && (
          <button
            onClick={() => {
              setSegment('all');
              setTagFilter('');
              setSort('recent');
              setQuery('');
              setShowArchived(false);
              setOrdered('all');
              setPage(1);
            }}
            title="Clear search, segment, purchase history, tag, sort, and archive view"
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
          >
            <FilterX size={11} />
            Reset filters
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-16" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <UsersIcon size={32} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No customers yet
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Click <strong>Sync from orders</strong> to build customer records
            from every WooCommerce order in this company.
          </p>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Segment</th>
                  <th className="px-4 py-3">Stars</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Spent</th>
                  <th className="px-4 py-3 text-right">Cancel</th>
                  <th className="px-4 py-3">Children</th>
                  <th className="px-4 py-3">Tags</th>
                  <th className="px-4 py-3">Last order</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((c) => {
                  const cancelRate = c.stats?.cancelRate || 0;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setOpenId(c.id)}
                      className="cursor-pointer border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {`${c.firstName || ''} ${c.lastName || ''}`.trim() || '—'}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-0.5">
                            <Phone size={9} /> {c.phone}
                          </span>
                          {c.email && (
                            <span className="inline-flex items-center gap-0.5">
                              <Mail size={9} /> {c.email}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={clsx(
                            'inline-block rounded-md px-2 py-0.5 text-[11px] font-bold capitalize ring-1',
                            SEGMENT_TONE[c.segment] || SEGMENT_TONE.bronze,
                          )}
                        >
                          {c.segment}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
                          {c.starRating || 0}
                          <Star size={11} className="fill-current" />
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                        {c.stats?.totalOrders || 0}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 dark:text-white">
                        ৳ {fmt(c.stats?.totalSpent)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={clsx(
                            'inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold',
                            cancelRate >= 0.3
                              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : cancelRate >= 0.1
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                          )}
                        >
                          {Math.round(cancelRate * 100)}%
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {c.children?.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300">
                            <Baby size={11} className="text-sky-500" />
                            {c.children.length}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {(c.tags || []).slice(0, 3).map((t) => (
                            <span
                              key={t}
                              className={clsx(
                                'inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1',
                                TAG_TONE[t] ||
                                  'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
                              )}
                            >
                              {t}
                            </span>
                          ))}
                          {(c.tags || []).length > 3 && (
                            <span className="text-[10px] text-slate-500">
                              +{c.tags.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {c.stats?.lastOrderAt
                          ? new Date(c.stats.lastOrderAt).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {c.isDeleted ? (
                          <button
                            onClick={(e) => onRestoreRow(e, c)}
                            title="Restore this customer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                          >
                            <RotateCcw size={13} />
                          </button>
                        ) : (
                          <button
                            onClick={(e) => onDeleteRow(e, c)}
                            title="Delete this customer (soft-delete — restorable from Archive)"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        totalCount={filtered.length}
        label="customers"
        onChange={setPage}
      />

      {openId && (
        <CustomerDetail
          customerId={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => load({ refresh: true })}
        />
      )}

      {helpOpen && (
        <LegendModal
          onClose={() => setHelpOpen(false)}
          onSettingsChanged={() => load({ refresh: true })}
        />
      )}
      {createOpen && (
        <NewCustomerModal
          onClose={() => setCreateOpen(false)}
          onSaved={(c) => {
            setCreateOpen(false);
            load({ refresh: true });
            if (c?.id) setOpenId(c.id);
          }}
        />
      )}
      {/* The dialog re-applies whatever filters are active on the page, so
          "Export" means "export what I'm looking at" — plus its own join
          date range on top. */}
      <CustomerExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        baseFilters={{
          segment,
          tag: tagFilter || undefined,
          ordered: ordered === 'all' ? undefined : ordered,
          q: query || undefined,
        }}
      />
    </>
  );
}

// ─── Legend modal — explains every segment + tag ──────────────────────────
const SEGMENT_LEGEND = [
  {
    id: 'bronze',
    label: 'Bronze',
    color: '#a16207',
    desc: 'Lifetime spend under ৳5,000. New or low-volume customers.',
  },
  {
    id: 'silver',
    label: 'Silver',
    color: '#64748b',
    desc: 'Lifetime spend ৳5,000–৳19,999. Engaged repeat shoppers.',
  },
  {
    id: 'gold',
    label: 'Gold',
    color: '#d97706',
    desc: 'Lifetime spend ৳20,000–৳49,999. Reliable high-value customers.',
  },
  {
    id: 'platinum',
    label: 'Platinum',
    color: '#7c3aed',
    desc: 'Lifetime spend ৳50,000 and above. Your top tier — treat them well.',
  },
];

const TAG_LEGEND = [
  {
    id: 'any',
    label: 'any',
    tone: 'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
    desc: 'Clears the tag filter — shows every customer regardless of tags.',
  },
  {
    id: 'fraud',
    label: 'fraud',
    tone: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    desc:
      'Manually flagged. Drops the star rating to 1 and shows a red Ban badge on every order this customer places. Apply from the customer drawer → Tags tab.',
  },
  {
    id: 'vip',
    label: 'vip',
    tone: 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
    desc:
      'Auto-applied to anyone in the Platinum segment (lifetime spend ≥ ৳50,000). You can also add it manually for special-treatment customers.',
  },
  {
    id: 'repeat',
    label: 'repeat',
    tone: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    desc:
      'Auto-applied when a customer has placed 2 or more orders. The opposite of the "new" tag.',
  },
  {
    id: 'high_cancel',
    label: 'high_cancel',
    tone: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    desc:
      'Auto-applied when the cancel rate is ≥ 30% across 3 or more orders. Warning sign for fake-order scams or unreliable customers.',
  },
  {
    id: 'at_risk',
    label: 'at_risk',
    tone: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    desc:
      'Auto-applied when a previously-active customer (≥ 2 orders) hasn\'t ordered in 90 days. Good list for win-back campaigns.',
  },
  {
    id: 'new',
    label: 'new',
    tone: 'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
    desc:
      'Auto-applied to customers with exactly 1 order. Drops off as soon as they place a second one (becomes "repeat").',
  },
  {
    id: 'high_value',
    label: 'high_value',
    tone: 'bg-yellow-500/15 text-yellow-700 ring-yellow-500/30 dark:text-yellow-300',
    desc:
      'Reserved for future use — will mark customers with an average order value in the top quartile.',
  },
  {
    id: 'blocked',
    label: 'blocked',
    tone: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    desc:
      'Customer has been blocked via the Tags tab. Flagged loudly on every order so the shipping team knows not to dispatch.',
  },
];

const STAR_LEGEND = [
  { stars: 5, desc: '10+ orders, cancel rate < 10%, Platinum segment.' },
  { stars: 4, desc: '5+ orders, cancel rate < 20%, Gold segment or above.' },
  { stars: 3, desc: '2+ orders. Normal active customer.' },
  { stars: 2, desc: 'Exactly 1 completed order.' },
  { stars: 1, desc: 'Cancel rate ≥ 50% (with 3+ orders), blocked, or tagged fraud.' },
];

function LegendModal({ onClose, onSettingsChanged }) {
  const toast = useToast();
  const [settings, setSettings] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchCustomerSettings()
      .then((r) => setSettings(r.settings))
      .catch(() => setSettings({}));
  }, []);

  if (!settings) {
    return (
      <div className="fixed inset-0 z-[90] flex items-center justify-center px-4">
        <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} />
        <div className="relative rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <Spinner.Block label="Loading settings…" />
        </div>
      </div>
    );
  }

  const setField = (k, v) => setSettings((s) => ({ ...s, [k]: v }));
  const addCustomTag = () =>
    setSettings((s) => ({
      ...s,
      customTags: [...(s.customTags || []), { name: '', description: '', color: 'slate' }],
    }));
  const updateCustomTag = (idx, patch) =>
    setSettings((s) => ({
      ...s,
      customTags: s.customTags.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
    }));
  const removeCustomTag = (idx) =>
    setSettings((s) => ({
      ...s,
      customTags: s.customTags.filter((_, i) => i !== idx),
    }));

  const save = async () => {
    setBusy(true);
    try {
      await updateCustomerSettings(settings);
      toast.success('Settings saved — applies on next sync');
      onSettingsChanged?.();
      onClose?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const COLOR_DOT = {
    slate: 'bg-slate-500',
    rose: 'bg-rose-500',
    amber: 'bg-amber-500',
    emerald: 'bg-emerald-500',
    sky: 'bg-sky-500',
    indigo: 'bg-indigo-500',
    violet: 'bg-violet-500',
    fuchsia: 'bg-fuchsia-500',
    teal: 'bg-teal-500',
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Segments, tags & rules
            </h2>
            <p className="text-xs text-slate-500">
              Each setting includes a description of what it controls. Edit
              the numbers to fit how you classify customers — changes apply
              on the next sync.
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-6 overflow-y-auto px-5 py-4">
          {/* Segments */}
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Segment thresholds (lifetime spend in ৳)
            </h3>
            <p className="mb-3 text-[11px] text-slate-500">
              Anything below the silver minimum stays bronze. Higher tier
              wins when spend crosses multiple thresholds.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <ThresholdField
                label="Silver minimum"
                color="#64748b"
                value={settings.silverMin}
                onChange={(v) => setField('silverMin', v)}
                hint="≥ this amount → Silver"
              />
              <ThresholdField
                label="Gold minimum"
                color="#d97706"
                value={settings.goldMin}
                onChange={(v) => setField('goldMin', v)}
                hint="≥ this amount → Gold"
              />
              <ThresholdField
                label="Platinum minimum"
                color="#7c3aed"
                value={settings.platinumMin}
                onChange={(v) => setField('platinumMin', v)}
                hint="≥ this amount → Platinum + auto vip tag"
              />
            </div>
          </section>

          {/* Auto-tag rules */}
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Auto-tag rules
            </h3>
            <div className="space-y-3">
              <RuleRow
                label="repeat"
                tone="emerald"
                desc="Applied when total orders are at or above this number."
              >
                <NumberInput
                  value={settings.repeatMinOrders}
                  onChange={(v) => setField('repeatMinOrders', v)}
                  suffix="orders"
                />
              </RuleRow>
              <RuleRow
                label="high_cancel"
                tone="rose"
                desc="Applied when both conditions hold: cancel rate ≥ X AND total orders ≥ Y."
              >
                <div className="flex items-center gap-1">
                  <NumberInput
                    value={Math.round((settings.highCancelRate || 0) * 100)}
                    onChange={(v) =>
                      setField('highCancelRate', Math.max(0, Math.min(100, v)) / 100)
                    }
                    suffix="% cancel"
                  />
                  <span className="text-[11px] text-slate-500">and</span>
                  <NumberInput
                    value={settings.highCancelMinOrders}
                    onChange={(v) => setField('highCancelMinOrders', v)}
                    suffix="orders"
                  />
                </div>
              </RuleRow>
              <RuleRow
                label="at_risk"
                tone="amber"
                desc="Applied when last order is older than X days AND total orders ≥ Y. Win-back list."
              >
                <div className="flex items-center gap-1">
                  <NumberInput
                    value={settings.atRiskDays}
                    onChange={(v) => setField('atRiskDays', v)}
                    suffix="days"
                  />
                  <span className="text-[11px] text-slate-500">and</span>
                  <NumberInput
                    value={settings.atRiskMinOrders}
                    onChange={(v) => setField('atRiskMinOrders', v)}
                    suffix="orders"
                  />
                </div>
              </RuleRow>
              <RuleRow
                label="vip"
                tone="violet"
                desc="Automatically applied to anyone in the Platinum segment. Set the Platinum threshold above to control who gets it."
                readOnly
              />
              <RuleRow
                label="new"
                tone="sky"
                desc="Applied to customers with exactly 1 order. Drops off once they place a second one."
                readOnly
              />
              <RuleRow
                label="fraud"
                tone="rose"
                desc="Applied manually only. Drops the star rating to 1 and surfaces a Ban badge on every order this customer places."
                readOnly
              />
              <RuleRow
                label="blocked"
                tone="rose"
                desc="Applied when Block is toggled on in the customer drawer. Stops future orders from auto-shipping."
                readOnly
              />
            </div>
          </section>

          {/* Custom tags */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Custom tags
              </h3>
              <button
                onClick={addCustomTag}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                + Add tag
              </button>
            </div>
            <p className="mb-3 text-[11px] text-slate-500">
              Operator-defined labels with no rule. Once added, they show
              up in the customer drawer's Tags tab as quick-apply chips.
              Apply or remove them per customer.
            </p>
            {(settings.customTags || []).length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
                No custom tags yet. Add one — e.g. "bulk-buyer", "wholesale",
                "needs-callback".
              </div>
            ) : (
              <ul className="space-y-2">
                {(settings.customTags || []).map((t, idx) => (
                  <li
                    key={idx}
                    className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/40 p-2 dark:border-slate-800 dark:bg-slate-900/40"
                  >
                    <div
                      className={clsx(
                        'inline-block h-3 w-3 shrink-0 rounded-full',
                        COLOR_DOT[t.color] || COLOR_DOT.slate,
                      )}
                    />
                    <input
                      value={t.name}
                      onChange={(e) =>
                        updateCustomTag(idx, { name: e.target.value })
                      }
                      placeholder="tag-name"
                      className="h-8 w-32 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <input
                      value={t.description}
                      onChange={(e) =>
                        updateCustomTag(idx, { description: e.target.value })
                      }
                      placeholder="What does this tag mean?"
                      className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <select
                      value={t.color}
                      onChange={(e) =>
                        updateCustomTag(idx, { color: e.target.value })
                      }
                      className="h-8 rounded-md border border-slate-200 bg-white px-1 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {Object.keys(COLOR_DOT).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => removeCustomTag(idx)}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Star rating — editable thresholds */}
          <section>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Star rating thresholds
            </h3>
            <p className="mb-3 text-[11px] text-slate-500">
              Positive tiers (3★/4★/5★) count <strong>completed</strong>{' '}
              orders only — pending and cancelled don't move the needle.
              The 1★ penalty uses cancel-rate over total orders. Spend
              minimums come from the segment thresholds above.
            </p>
            <div className="space-y-2">
              <StarRow stars={5} tone="amber">
                <NumberInput
                  value={settings.fiveStarMinOrders}
                  onChange={(v) => setField('fiveStarMinOrders', v)}
                  suffix="completed"
                />
                <span className="text-[11px] text-slate-500">and cancel rate &lt;</span>
                <NumberInput
                  value={Math.round((settings.fiveStarMaxCancelRate || 0) * 100)}
                  onChange={(v) =>
                    setField('fiveStarMaxCancelRate', Math.max(0, Math.min(100, v)) / 100)
                  }
                  suffix="%"
                />
                <span className="text-[11px] text-slate-500">
                  + Platinum-segment spend
                </span>
              </StarRow>
              <StarRow stars={4} tone="amber">
                <NumberInput
                  value={settings.fourStarMinOrders}
                  onChange={(v) => setField('fourStarMinOrders', v)}
                  suffix="completed"
                />
                <span className="text-[11px] text-slate-500">and cancel rate &lt;</span>
                <NumberInput
                  value={Math.round((settings.fourStarMaxCancelRate || 0) * 100)}
                  onChange={(v) =>
                    setField('fourStarMaxCancelRate', Math.max(0, Math.min(100, v)) / 100)
                  }
                  suffix="%"
                />
                <span className="text-[11px] text-slate-500">
                  + Gold-segment spend
                </span>
              </StarRow>
              <StarRow stars={3} tone="amber">
                <NumberInput
                  value={settings.threeStarMinOrders}
                  onChange={(v) => setField('threeStarMinOrders', v)}
                  suffix="completed"
                />
              </StarRow>
              <StarRow stars={2} tone="slate" readOnly>
                Exactly 1 completed order (fixed)
              </StarRow>
              <StarRow stars={1} tone="rose">
                <span className="text-[11px] text-slate-500">If cancel rate ≥</span>
                <NumberInput
                  value={Math.round((settings.penaltyMinCancelRate || 0) * 100)}
                  onChange={(v) =>
                    setField('penaltyMinCancelRate', Math.max(0, Math.min(100, v)) / 100)
                  }
                  suffix="%"
                />
                <span className="text-[11px] text-slate-500">with</span>
                <NumberInput
                  value={settings.penaltyMinOrders}
                  onChange={(v) => setField('penaltyMinOrders', v)}
                  suffix="orders"
                />
                <span className="text-[11px] text-slate-500">
                  · also dropped to 1★ when blocked or fraud-tagged
                </span>
              </StarRow>
              <StarRow stars={0} tone="slate" readOnly>
                No orders yet (fixed)
              </StarRow>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          <button
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : null}
            Save settings
          </button>
        </div>
      </div>
    </div>
  );
}

function ThresholdField({ label, color, value, onChange, hint }) {
  return (
    <label className="block rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="mb-1 flex items-center gap-2">
        <span
          className="inline-block h-3 w-3 rounded-full"
          style={{ backgroundColor: color }}
        />
        <span className="text-xs font-bold text-slate-900 dark:text-white">
          {label}
        </span>
      </div>
      <input
        type="number"
        min="0"
        value={value || 0}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      />
      <p className="mt-1 text-[10px] text-slate-500">{hint}</p>
    </label>
  );
}

function RuleRow({ label, tone, desc, children, readOnly }) {
  const TONE = {
    emerald: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    rose: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    amber: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    sky: 'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
    violet: 'bg-violet-500/15 text-violet-700 ring-violet-500/30 dark:text-violet-300',
  };
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <span
        className={clsx(
          'inline-block shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
          TONE[tone] || TONE.sky,
        )}
      >
        {label}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-slate-600 dark:text-slate-400">{desc}</div>
        {!readOnly && <div className="mt-2">{children}</div>}
      </div>
    </div>
  );
}

function StarRow({ stars, tone = 'amber', readOnly, children }) {
  const toneCls = {
    amber: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    rose: 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    slate: 'bg-slate-500/15 text-slate-600 ring-slate-500/30 dark:text-slate-400',
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <span
        className={clsx(
          'inline-flex shrink-0 items-center gap-0.5 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
          toneCls[tone] || toneCls.amber,
        )}
      >
        {stars}
        <Star size={11} className="fill-current" />
      </span>
      <span className="text-[11px] text-slate-500">
        {readOnly ? null : stars >= 3 ? 'completed ≥' : null}
      </span>
      <div className="flex flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

function NumberInput({ value, onChange, suffix }) {
  return (
    <div className="inline-flex items-center gap-1">
      <input
        type="number"
        min="0"
        value={value ?? 0}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="h-8 w-20 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      />
      <span className="text-[11px] text-slate-500">{suffix}</span>
    </div>
  );
}

// ─── Manual customer create ───────────────────────────────────────────────
function NewCustomerModal({ onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    phone: '',
    firstName: '',
    lastName: '',
    email: '',
    notes: '',
    billing_address_1: '',
    billing_city: '',
    billing_state: '',
    billing_postcode: '',
  });
  const [children, setChildren] = useState([]);
  const [busy, setBusy] = useState(false);

  const addChild = () =>
    setChildren((arr) => [...arr, { name: '', gender: '', dob: '', notes: '' }]);
  const updateChild = (idx, patch) =>
    setChildren((arr) => arr.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  const removeChild = (idx) =>
    setChildren((arr) => arr.filter((_, i) => i !== idx));

  const save = async (e) => {
    e.preventDefault();
    if (!form.phone.trim()) {
      toast.error('Phone number is required');
      return;
    }
    setBusy(true);
    try {
      const created = await createCustomerApi({
        phone: form.phone.trim(),
        email: form.email.trim(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        notes: form.notes.trim(),
        billingAddress: {
          first_name: form.firstName.trim(),
          last_name: form.lastName.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          address_1: form.billing_address_1,
          city: form.billing_city,
          state: form.billing_state,
          postcode: form.billing_postcode,
          country: 'BD',
        },
        children: children.filter((c) => c.name.trim()),
      });
      toast.success('Customer created');
      onSaved?.(created);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={save}
        className="relative w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">New customer</h2>
            <p className="text-xs text-slate-500">
              Phone is the unique identity key. If an order ever comes in
              with this phone, it'll be merged into this record automatically.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-5 py-4">
          <Section title="Identity">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Phone" required>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="01712345678"
                />
              </Field>
              <Field label="Email">
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </Field>
              <Field label="First name">
                <Input
                  value={form.firstName}
                  onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                />
              </Field>
              <Field label="Last name">
                <Input
                  value={form.lastName}
                  onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                />
              </Field>
            </div>
          </Section>

          <Section title="Address (optional)">
            <Field label="Street address">
              <Input
                value={form.billing_address_1}
                onChange={(e) => setForm((f) => ({ ...f, billing_address_1: e.target.value }))}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="City">
                <Input
                  value={form.billing_city}
                  onChange={(e) => setForm((f) => ({ ...f, billing_city: e.target.value }))}
                />
              </Field>
              <Field label="District code">
                <Input
                  value={form.billing_state}
                  onChange={(e) => setForm((f) => ({ ...f, billing_state: e.target.value }))}
                  placeholder="BD-13"
                />
              </Field>
              <Field label="Postcode">
                <Input
                  value={form.billing_postcode}
                  onChange={(e) => setForm((f) => ({ ...f, billing_postcode: e.target.value }))}
                />
              </Field>
            </div>
          </Section>

          <Section
            title="Children (optional)"
            right={
              <button
                type="button"
                onClick={addChild}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                + Add child
              </button>
            }
          >
            {children.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
                Skip if not needed — you can add children later.
              </div>
            ) : (
              <ul className="space-y-2">
                {children.map((ch, idx) => (
                  <li
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white/40 p-2 dark:border-slate-800 dark:bg-slate-900/40 sm:grid-cols-[2fr_1fr_1fr_auto]"
                  >
                    <Input
                      placeholder="Name"
                      value={ch.name}
                      onChange={(e) => updateChild(idx, { name: e.target.value })}
                    />
                    <select
                      value={ch.gender}
                      onChange={(e) => updateChild(idx, { gender: e.target.value })}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="">—</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                    <Input
                      type="date"
                      value={ch.dob}
                      onChange={(e) => updateChild(idx, { dob: e.target.value })}
                    />
                    <button
                      type="button"
                      onClick={() => removeChild(idx)}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <X size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Notes (optional)">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Internal notes — never shown to the customer."
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : null}
            Create customer
          </button>
        </div>
      </form>
    </div>
  );
}

function Section({ title, right, children }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Field({ label, required, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
    </label>
  );
}

function Input({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      {...rest}
    />
  );
}
