import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  TrendingUp,
  TrendingDown,
  Wallet,
  X,
  Save,
  HandCoins,
  Banknote,
  ScrollText,
  AlertTriangle,
  Boxes,
  Truck,
  Gem,
  Upload,
  Paperclip,
  FileText,
  Image as ImageIcon,
  Eye,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchCapitalEntries,
  fetchCapitalBalance,
  fetchBusinessValue,
  createCapitalEntry,
  updateCapitalEntry,
  deleteCapitalEntry,
  uploadCapitalEntryDoc,
  deleteCapitalEntryDoc,
  capitalEntryDocBlob,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import StatCard from '../components/StatCard.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth.jsx';

// Match the dashboard's money formatting exactly so the same number
// (e.g. Net Profit) reads identically across both pages — no decimal
// drift, no Indian-lakh grouping diverging from the rest of the app.
const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);

const TYPE_LABEL = {
  paid_up_capital: 'Paid-up Capital',
  investment: 'Investment',
  purchase: 'Purchase',
  refund: 'Refund',
  adjustment: 'Adjustment',
  withdraw: 'Withdraw',
  direct_sale: 'Direct Sale',
};

const TYPE_TONE = {
  paid_up_capital:
    'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  investment:
    'bg-teal-500/10 text-teal-700 ring-teal-500/30 dark:text-teal-300',
  purchase:
    'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  refund:
    'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  adjustment:
    'bg-slate-500/10 text-slate-700 ring-slate-500/30 dark:text-slate-300',
  // Withdraw uses the rose palette like purchase — both are outflows
  // that reduce the capital balance.
  withdraw:
    'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
  // Direct sale is a cash inflow — sky palette to read as "money in"
  // but distinct from investment/paid-up.
  direct_sale:
    'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300',
};

export default function Finance() {
  const { user } = useAuth();
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);
  // Finance page defaults to "All time" so the Total Business Value
  // headline reflects the entire history of the business at first
  // glance. Other pages still default to "This month" via thisMonth().
  const [range, setRange] = useState({ startDate: '', endDate: '' });
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  // null = create mode; an entry object = edit that entry.
  const [editingEntry, setEditingEntry] = useState(null);
  const toast = useToast();
  const dialog = useDialog();

  // ── Server state via TanStack Query (tenant-scoped, cached) ──────
  const entriesQuery = useTenantQuery({
    queryKey: [
      'capital-entries',
      range.startDate || 'all',
      range.endDate || 'all',
      typeFilter,
    ],
    queryFn: () =>
      fetchCapitalEntries({
        fromDate: range.startDate || undefined,
        toDate: range.endDate || undefined,
        type: typeFilter !== 'all' ? typeFilter : undefined,
      }),
  });
  const balanceQuery = useTenantQuery({
    queryKey: ['capital-balance'],
    queryFn: fetchCapitalBalance,
  });
  const businessValueQuery = useTenantQuery({
    queryKey: [
      'business-value',
      range.startDate || 'all',
      range.endDate || 'all',
    ],
    queryFn: () =>
      fetchBusinessValue({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
      }).catch(() => null),
  });

  const items = entriesQuery.data?.items ?? [];
  const balance = balanceQuery.data;
  const businessValue = businessValueQuery.data;
  const loading = entriesQuery.isLoading || balanceQuery.isLoading;
  const refreshing =
    (entriesQuery.isFetching && !entriesQuery.isLoading) ||
    (balanceQuery.isFetching && !balanceQuery.isLoading);

  // Invalidate every cached variant of these queries (any date range,
  // any type filter) so that switching filters after a save / edit /
  // delete always shows fresh data, not a stale pre-mutation cache.
  // Active queries refetch immediately; inactive ones refetch on next
  // mount.
  const queryClient = useQueryClient();
  const load = async () => {
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['capital-entries'] }),
        queryClient.invalidateQueries({ queryKey: ['capital-balance'] }),
        queryClient.invalidateQueries({ queryKey: ['business-value'] }),
      ]);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  // Maps a CapitalEntry.type → the key used inside
  // businessValue.components.ledgerTotals on the backend response.
  const LEDGER_KEY = {
    paid_up_capital: 'paidUp',
    investment: 'investments',
    purchase: 'purchases',
    refund: 'refunds',
    adjustment: 'adjustments',
    withdraw: 'withdraws',
    direct_sale: 'directSales',
  };
  // Types that roll up into the "Total Investment" card. Withdraw,
  // purchase, refund are excluded by design — the operator only counts
  // money explicitly put in as investment.
  const INVESTMENT_TYPES = new Set(['paid_up_capital', 'investment', 'adjustment']);

  // Optimistic UI update — patch every cached query the moment a save
  // resolves, so the new row + recomputed totals appear instantly. The
  // background refetch (load()) then reconciles against the server. If
  // anything drifts (a derived field we didn't compute here), refetch
  // overwrites it within ~1s without flicker.
  const applyEntryDelta = (saved, { isEdit, previous } = {}) => {
    const delta = isEdit
      ? Number(saved.amount) - Number(previous?.amount || 0)
      : Number(saved.amount);

    // 1) Entries table — insert (or replace) the row across every
    //    cached date-range / type-filter variant. We don't try to
    //    respect each variant's filter exactly; the refetch fixes any
    //    row that shouldn't actually be in a given view.
    queryClient.setQueriesData(
      { queryKey: ['capital-entries'] },
      (old) => {
        if (!old?.items) return old;
        const items = isEdit
          ? old.items.map((it) => (it.id === saved.id ? { ...it, ...saved } : it))
          : [saved, ...old.items];
        return { ...old, items, count: items.length };
      },
    );

    // 2) Capital balance header card.
    queryClient.setQueriesData(
      { queryKey: ['capital-balance'] },
      (old) => {
        if (!old || typeof old.balance !== 'number') return old;
        return { ...old, balance: old.balance + delta };
      },
    );

    // 3) Business value cards — patch the affected breakdown fields.
    queryClient.setQueriesData(
      { queryKey: ['business-value'] },
      (old) => {
        if (!old?.breakdown || !old?.components?.ledgerTotals) return old;
        const ledgerTotals = { ...old.components.ledgerTotals };
        const k = LEDGER_KEY[saved.type];
        if (k) ledgerTotals[k] = Number(ledgerTotals[k] || 0) + delta;
        const capitalBalance = Number(old.breakdown.capitalBalance || 0) + delta;
        const totalInvestment = INVESTMENT_TYPES.has(saved.type)
          ? Number(old.breakdown.totalInvestment || 0) + delta
          : Number(old.breakdown.totalInvestment || 0);
        return {
          ...old,
          totalBusinessValue: Number(old.totalBusinessValue || 0) + delta,
          breakdown: {
            ...old.breakdown,
            capitalBalance,
            totalInvestment,
          },
          components: {
            ...old.components,
            capitalLedgerBalance:
              Number(old.components.capitalLedgerBalance || 0) + delta,
            ledgerTotals,
          },
        };
      },
    );
  };

  // Mirror of applyEntryDelta for the delete path — strip the row from
  // every cache variant and back the totals out by -entry.amount.
  const applyEntryRemove = (entry) => {
    const delta = -Number(entry.amount || 0);
    queryClient.setQueriesData(
      { queryKey: ['capital-entries'] },
      (old) => {
        if (!old?.items) return old;
        const items = old.items.filter((it) => it.id !== entry.id);
        return { ...old, items, count: items.length };
      },
    );
    queryClient.setQueriesData(
      { queryKey: ['capital-balance'] },
      (old) => {
        if (!old || typeof old.balance !== 'number') return old;
        return { ...old, balance: old.balance + delta };
      },
    );
    queryClient.setQueriesData(
      { queryKey: ['business-value'] },
      (old) => {
        if (!old?.breakdown || !old?.components?.ledgerTotals) return old;
        const ledgerTotals = { ...old.components.ledgerTotals };
        const k = LEDGER_KEY[entry.type];
        if (k) ledgerTotals[k] = Number(ledgerTotals[k] || 0) + delta;
        const capitalBalance = Number(old.breakdown.capitalBalance || 0) + delta;
        const totalInvestment = INVESTMENT_TYPES.has(entry.type)
          ? Number(old.breakdown.totalInvestment || 0) + delta
          : Number(old.breakdown.totalInvestment || 0);
        return {
          ...old,
          totalBusinessValue: Number(old.totalBusinessValue || 0) + delta,
          breakdown: {
            ...old.breakdown,
            capitalBalance,
            totalInvestment,
          },
          components: {
            ...old.components,
            capitalLedgerBalance:
              Number(old.components.capitalLedgerBalance || 0) + delta,
            ledgerTotals,
          },
        };
      },
    );
  };

  useEffect(() => setPage(1), [typeFilter, range.startDate, range.endDate]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(items, page, DEFAULT_PAGE_SIZE),
    [items, page],
  );

  const onDelete = async (entry) => {
    const ok = await dialog.confirm({
      title: `Delete ${TYPE_LABEL[entry.type]}?`,
      message: `This removes ৳${fmt(entry.amount)} from the ledger and recalculates balance.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCapitalEntry(entry.id);
      toast.success('Entry removed');
      // Strip immediately so the row vanishes the instant the dialog
      // closes; refetch backfills any derived field we missed.
      applyEntryRemove(entry);
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  return (
    <>
      <TopBar
        title="Finance"
        subtitle={
          balance
            ? `Capital balance: ৳ ${fmt(balance.balance)}`
            : 'Loading…'
        }
        right={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            <RefreshButton
              onClick={() => load({ refresh: true })}
              spinning={refreshing}
            />
            {isOwner && (
              <button
                onClick={() => setModalOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/30"
              >
                <Plus size={13} />
                New entry
              </button>
            )}
          </>
        }
      />

      {/* ── Total Business Value breakdown ─────────────────────────── */}
      {/* What the company is worth right now: cash + inventory at cost
          (FIFO) + in-transit stock (approved POs not yet received).
          Net profit is intentionally NOT summed — cash already absorbs
          every realised inflow/outflow, so adding profit would double-
          count. Profit lives on the dashboard as a flow metric. */}
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500">
        Total Business Value
      </div>
      {/* Sum row: Total Value = Capital Balance + Inventory + In-transit.
          Capital Balance now means "available bank cash" — it already
          absorbs Net Profit and subtracts Inventory + In-transit, so we
          don't add Net Profit to the sum separately. Total Investment
          is shown alongside as a reference headline — what the operator
          has put INTO the business (excluding PO outflows). */}
      {!businessValue ? (
        // Skeletons while the business-value endpoint resolves. Matches
        // the height + corners of a compact StatCard so the page
        // doesn't jump when real data lands.
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4 xl:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} height="h-[88px]" className="!rounded-xl" />
          ))}
        </div>
      ) : (
      <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard
          compact
          label="Total Value"
          value={
            businessValue ? `৳ ${fmt(businessValue.totalBusinessValue)}` : '—'
          }
          icon={Gem}
          accent="emerald"
          sub={
            businessValue
              ? `Bank ৳${fmt(businessValue.breakdown.capitalBalance)} + Inventory ৳${fmt(businessValue.breakdown.inventoryAtCost)} + In-transit ৳${fmt(businessValue.breakdown.inTransitStock)}`
              : 'Bank + Inventory + In-transit'
          }
        />
        <StatCard
          compact
          label="Capital Balance (Current cash balance)"
          value={
            businessValue
              ? `৳ ${fmt(businessValue.breakdown.capitalBalance)}`
              : balance
                ? `৳ ${fmt(balance.balance)}`
                : '—'
          }
          icon={Wallet}
          accent={
            businessValue && businessValue.breakdown.capitalBalance < 0
              ? 'rose'
              : 'emerald'
          }
          // Strong tint + outer glow so the operator can spot a
          // negative balance at a glance. Falls back to the neutral
          // glass look when businessValue hasn't loaded yet.
          highlight={
            businessValue
              ? businessValue.breakdown.capitalBalance < 0
                ? 'negative'
                : 'positive'
              : null
          }
          sub={
            businessValue?.components
              ? `Ledger ৳${fmt(businessValue.components.capitalLedgerBalance)} + Total Received ৳${fmt(businessValue.components.pathaoTotalReceived)} − Lifetime Stock ৳${fmt(businessValue.components.lifetimeStockValue)} − In-transit ৳${fmt(businessValue.breakdown.inTransitStock)} − Expenses ৳${fmt(businessValue.components.manualExpenseTotal || 0)}`
              : 'Available bank balance'
          }
        />
        <StatCard
          compact
          label="Inventory at Cost"
          value={
            businessValue
              ? `৳ ${fmt(businessValue.breakdown.inventoryAtCost)}`
              : '—'
          }
          icon={Boxes}
          accent="sky"
          sub={
            businessValue
              ? `FIFO snapshot across ${businessValue.details.productsWithStock} in-stock product${businessValue.details.productsWithStock === 1 ? '' : 's'} · Σ (remaining × cost)`
              : 'FIFO valuation'
          }
        />
        <StatCard
          compact
          label="In-transit Stock"
          value={
            businessValue
              ? `৳ ${fmt(businessValue.breakdown.inTransitStock)}`
              : '—'
          }
          icon={Truck}
          accent="amber"
          sub={
            businessValue?.details
              ? `Approved ৳${fmt(businessValue.details.inTransitApproved || 0)} (${businessValue.details.inTransitApprovedCount || 0} PO${businessValue.details.inTransitApprovedCount === 1 ? '' : 's'}) + Receiving ৳${fmt(businessValue.details.inTransitReceiving || 0)} (${businessValue.details.inTransitReceivingCount || 0} PO${businessValue.details.inTransitReceivingCount === 1 ? '' : 's'})`
              : 'Approved POs not yet received'
          }
        />
        <StatCard
          compact
          label="Total Investment"
          value={
            businessValue
              ? `৳ ${fmt(businessValue.breakdown.totalInvestment)}`
              : '—'
          }
          icon={HandCoins}
          accent="teal"
          sub={
            businessValue?.components?.ledgerTotals
              ? `Paid-up ৳${fmt(businessValue.components.ledgerTotals.paidUp)} + Investments ৳${fmt(businessValue.components.ledgerTotals.investments)} + Adjustments ৳${fmt(businessValue.components.ledgerTotals.adjustments)}`
              : 'Paid-up + Investments + Adjustments'
          }
        />
        <StatCard
          compact
          label="Total Withdraws"
          value={
            businessValue?.components?.ledgerTotals
              ? `৳ ${fmt(Math.abs(businessValue.components.ledgerTotals.withdraws || 0))}`
              : '—'
          }
          icon={TrendingDown}
          accent="rose"
          sub={
            businessValue?.components?.ledgerTotals
              ? `Cash taken out of the business — already subtracted from Capital Balance`
              : 'Cash withdrawn (owner draw / dividend)'
          }
        />
        <StatCard
          compact
          label="Total Refunds"
          value={
            businessValue?.components?.ledgerTotals
              ? `৳ ${fmt(businessValue.components.ledgerTotals.refunds || 0)}`
              : '—'
          }
          icon={TrendingUp}
          accent="amber"
          sub={
            businessValue?.components?.ledgerTotals
              ? `Cash received back — already added to Capital Balance`
              : 'Refunds (vendor returns, PO reversals, COD chargebacks)'
          }
        />
      </div>
      )}

      {balance && balance.balance < 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            Capital balance is negative. Add paid-up capital or an investment
            entry, or review approved POs that have not yet been received.
          </span>
        </div>
      )}

      <div className="mb-3 flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: 'all', label: 'All' },
          { id: 'paid_up_capital', label: 'Paid-up' },
          { id: 'investment', label: 'Investments' },
          { id: 'direct_sale', label: 'Direct Sales' },
          { id: 'refund', label: 'Refunds' },
          { id: 'withdraw', label: 'Withdraws' },
          { id: 'adjustment', label: 'Adjustments' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTypeFilter(t.id)}
            className={clsx(
              'rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition',
              typeFilter === t.id
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-white/50 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-12" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <ScrollText
            size={32}
            className="mx-auto mb-2 text-slate-400"
          />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No capital entries yet
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {isOwner
              ? 'Click "New entry" to record paid-up capital or an investment.'
              : 'The owner has not recorded any capital yet.'}
          </p>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">By</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((e) => {
                  const isInflow = e.amount > 0;
                  return (
                    <tr
                      key={e.id}
                      className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        {new Date(e.effectiveAt).toLocaleDateString(
                          undefined,
                          {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          },
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                            TYPE_TONE[e.type] || TYPE_TONE.adjustment,
                          )}
                        >
                          {TYPE_LABEL[e.type] || e.type}
                          {e.isSystem && (
                            <span className="opacity-60">· auto</span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {e.description || (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {e.createdBy?.name || e.createdBy?.email || '—'}
                      </td>
                      <td
                        className={clsx(
                          'px-4 py-3 text-right font-mono font-semibold tabular-nums',
                          isInflow
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400',
                        )}
                      >
                        {isInflow ? '+' : '−'} ৳ {fmt(Math.abs(e.amount))}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isOwner && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => {
                                setEditingEntry(e);
                                setModalOpen(true);
                              }}
                              title={
                                e.isSystem
                                  ? 'Edit auto-generated entry'
                                  : 'Edit entry'
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil size={13} />
                            </button>
                            {!e.isSystem && (
                              <button
                                onClick={() => onDelete(e)}
                                title="Delete"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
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
        totalCount={items.length}
        label="entries"
        onChange={setPage}
      />

      {modalOpen && (
        <CapitalEntryModal
          entry={editingEntry}
          onClose={() => {
            setModalOpen(false);
            setEditingEntry(null);
          }}
          onSaved={(saved, meta) => {
            const previousEntry = editingEntry;
            setModalOpen(false);
            setEditingEntry(null);
            // Inject the new/updated row into every cached query NOW so
            // the table + cards reflect the change before the network
            // refetch comes back. load() then reconciles in the
            // background — if the server-computed totals differ from
            // our local delta, the cards quietly snap to truth.
            applyEntryDelta(saved, {
              isEdit: meta?.isEdit,
              previous: meta?.isEdit ? previousEntry : null,
            });
            load({ refresh: true });
          }}
        />
      )}
    </>
  );
}

function CapitalEntryModal({ entry, onClose, onSaved }) {
  const isEdit = !!entry?.id;
  const isSystem = isEdit && entry.isSystem;

  const [form, setForm] = useState(() => ({
    type: entry?.type || 'investment',
    // Show absolute value in the input; sign is re-applied on save based
    // on type so the operator never has to remember "purchases need a
    // minus sign".
    amount:
      entry?.amount != null ? String(Math.abs(Number(entry.amount))) : '',
    description: entry?.description || '',
    notes: entry?.notes || '',
    effectiveAt: entry?.effectiveAt
      ? new Date(entry.effectiveAt).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
  }));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  // Attached documents — already-saved server-side. New entries start
  // empty; edits inherit the existing list. The `pendingFiles` array
  // buffers files dropped/picked BEFORE the entry is created (a brand-
  // new entry has no id to attach to yet); on save we create the
  // entry first, then flush pending uploads against the returned id.
  const [documents, setDocuments] = useState(entry?.documents || []);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewMeta, setPreviewMeta] = useState(null);

  const save = async (e) => {
    e.preventDefault();
    if (!form.amount || Number(form.amount) === 0) {
      toast.error('Amount is required');
      return;
    }
    setBusy(true);
    try {
      // Hold onto the server response so the parent can splice it into
      // the cached queries — that's what makes the new row + updated
      // totals appear instantly instead of after the refetch round-trip.
      let saved;
      if (isEdit) {
        // Type and source-link fields are NOT editable — only amount /
        // description / notes / effectiveAt. The backend re-applies the
        // sign based on the existing entry's type.
        saved = await updateCapitalEntry(entry.id, {
          amount: Number(form.amount),
          description: form.description.trim(),
          notes: form.notes.trim(),
          effectiveAt: form.effectiveAt,
        });
        toast.success('Entry updated');
      } else {
        saved = await createCapitalEntry({
          type: form.type,
          amount: Number(form.amount),
          description: form.description.trim(),
          notes: form.notes.trim(),
          effectiveAt: form.effectiveAt,
        });
        // Flush any files the operator queued before save (we couldn't
        // upload them until the entry had an id). Upload errors are
        // surfaced individually but the entry itself stays — the
        // operator can re-try the failed file by reopening the modal.
        if (pendingFiles.length > 0) {
          let last = saved;
          for (const f of pendingFiles) {
            try {
              last = await uploadCapitalEntryDoc(saved.id, f);
            } catch (fErr) {
              toast.error(
                `Couldn't attach "${f.name}": ${fErr.response?.data?.error || fErr.message}`,
              );
            }
          }
          saved = last;
          setPendingFiles([]);
        }
        toast.success(
          pendingFiles.length > 0
            ? `Entry added with ${pendingFiles.length} attachment${pendingFiles.length === 1 ? '' : 's'}`
            : 'Entry added',
        );
      }
      onSaved?.(saved, { isEdit });
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  // For an existing entry, upload immediately. For a brand-new entry
  // (no id yet) queue the file and flush on save — same UX as PO
  // attachments. File-type guard mirrors the backend allow-list so
  // the operator gets instant feedback instead of a 400 after the
  // round-trip.
  const ALLOWED = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
  ];
  const attachFiles = async (files) => {
    const arr = Array.from(files || []).filter(Boolean);
    if (arr.length === 0) return;
    const accepted = arr.filter((f) => ALLOWED.includes(f.type));
    const rejected = arr.length - accepted.length;
    if (rejected > 0) {
      toast.error(
        `${rejected} file${rejected === 1 ? '' : 's'} skipped — only images and PDFs are supported`,
      );
    }
    if (accepted.length === 0) return;
    if (!isEdit) {
      setPendingFiles((prev) => [...prev, ...accepted]);
      return;
    }
    setUploading(true);
    try {
      let last;
      for (const f of accepted) {
        last = await uploadCapitalEntryDoc(entry.id, f);
      }
      if (last?.documents) setDocuments(last.documents);
      toast.success(
        `${accepted.length} file${accepted.length === 1 ? '' : 's'} attached`,
      );
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setUploading(false);
    }
  };

  const removeSavedDoc = async (docId) => {
    try {
      const updated = await deleteCapitalEntryDoc(entry.id, docId);
      setDocuments(updated.documents || []);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const openPreview = async (docId, meta) => {
    try {
      const blob = await capitalEntryDocBlob(entry.id, docId);
      setPreviewUrl(URL.createObjectURL(blob));
      setPreviewMeta(meta);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewMeta(null);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <form
        onSubmit={save}
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isEdit ? `Edit ${TYPE_LABEL[form.type] || form.type} entry` : 'New capital entry'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          {isSystem && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                This entry was auto-generated from a{' '}
                {form.type === 'purchase'
                  ? 'Purchase Order approval'
                  : 'Purchase Order refund'}{' '}
                and is still linked to its source document. Editing only
                changes the ledger numbers — the source PO stays as-is.
              </span>
            </div>
          )}

          <Field label="Type">
            {isEdit ? (
              // Type is locked in edit mode — changing it would re-attribute
              // the row and invalidate the source PO link.
              <input
                value={TYPE_LABEL[form.type] || form.type}
                readOnly
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
              />
            ) : (
              <select
                value={form.type}
                onChange={(e) =>
                  setForm((f) => ({ ...f, type: e.target.value }))
                }
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="paid_up_capital">Paid-up Capital</option>
                <option value="investment">Investment</option>
                <option value="direct_sale">Direct Sale (paid us directly)</option>
                <option value="refund">Refund (cash received back)</option>
                <option value="withdraw">Withdraw (cash taken out)</option>
                <option value="adjustment">Adjustment (signed)</option>
              </select>
            )}
            <Hint>
              {isEdit
                ? 'Type can\'t be changed — create a new entry if you need a different type.'
                : form.type === 'adjustment'
                  ? 'Adjustments can be negative — use a minus sign to reduce capital.'
                  : form.type === 'withdraw'
                    ? 'Enter the amount as a positive number — the entry is stored as an outflow that reduces your capital balance.'
                    : form.type === 'refund'
                      ? 'Enter the amount as a positive number — refunds are inflows that increase your capital balance (vendor return, PO cancellation, customer reversal).'
                      : form.type === 'direct_sale'
                        ? 'Money a customer paid you directly for a product you handed over (outside the normal order flow). Stored as a positive inflow. Does not change WooCommerce stock or create an order.'
                        : 'Inflow only — value is stored as positive.'}
            </Hint>
          </Field>

          <Field label="Amount (৳)">
            <input
              type="number"
              step="0.01"
              value={form.amount}
              onChange={(e) =>
                setForm((f) => ({ ...f, amount: e.target.value }))
              }
              placeholder="50000"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>

          <Field label="Description">
            <input
              value={form.description}
              onChange={(e) =>
                setForm((f) => ({ ...f, description: e.target.value }))
              }
              placeholder="e.g. Initial founder capital"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>

          <Field label="Effective date">
            <input
              type="date"
              value={form.effectiveAt}
              onChange={(e) =>
                setForm((f) => ({ ...f, effectiveAt: e.target.value }))
              }
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>

          <Field label="Notes (optional)">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) =>
                setForm((f) => ({ ...f, notes: e.target.value }))
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>

          {/* Attachments — receipts, deposit slips, signed adjustment
              notes. Drag-and-drop OR click to browse. For a brand-new
              entry the files are buffered locally and uploaded once
              the entry is created on save. */}
          <Field label="Attachments (optional)">
            <div
              onDragEnter={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                attachFiles(e.dataTransfer?.files);
              }}
              className={clsx(
                'flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-5 text-center transition',
                dragOver
                  ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-500/60 dark:bg-emerald-950/30'
                  : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900/40',
              )}
            >
              {uploading ? (
                <Spinner size={18} />
              ) : (
                <Upload
                  size={18}
                  className={
                    dragOver
                      ? 'text-emerald-500'
                      : 'text-slate-400'
                  }
                />
              )}
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Drop files here, or{' '}
                <label className="cursor-pointer font-semibold text-emerald-600 hover:underline dark:text-emerald-400">
                  browse
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      attachFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </p>
              <p className="text-[10px] text-slate-400">
                JPG · PNG · WEBP · GIF · PDF · up to 15 MB each
              </p>
            </div>

            {(documents.length > 0 || pendingFiles.length > 0) && (
              <ul className="mt-2 space-y-1.5">
                {documents.map((d) => (
                  <li
                    key={d._id || d.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                  >
                    <DocIcon mime={d.mime} />
                    <span className="flex-1 truncate text-slate-700 dark:text-slate-200">
                      {d.originalName || d.filename}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {prettyBytes(d.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openPreview(d._id || d.id, {
                          name: d.originalName || d.filename,
                          mime: d.mime,
                        })
                      }
                      title="Preview"
                      className="rounded-md p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Eye size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSavedDoc(d._id || d.id)}
                      title="Remove"
                      className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
                {pendingFiles.map((f, i) => (
                  <li
                    key={`pending-${i}`}
                    className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1.5 text-xs dark:border-amber-700/60 dark:bg-amber-950/20"
                  >
                    <DocIcon mime={f.type} />
                    <span className="flex-1 truncate text-slate-700 dark:text-slate-200">
                      {f.name}
                    </span>
                    <span className="text-[10px] text-amber-600 dark:text-amber-400">
                      uploads on save
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {prettyBytes(f.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingFiles((prev) =>
                          prev.filter((_, idx) => idx !== i),
                        )
                      }
                      title="Discard"
                      className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Field>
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
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Save size={14} />}
            {isEdit ? 'Save changes' : 'Save entry'}
          </button>
        </div>
      </form>

      {previewUrl && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onClick={closePreview}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h4 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {previewMeta?.name || 'Attachment'}
              </h4>
              <button
                type="button"
                onClick={closePreview}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-50 p-3 dark:bg-slate-950">
              {previewMeta?.mime?.startsWith('image/') ? (
                <img
                  src={previewUrl}
                  alt={previewMeta?.name || 'attachment'}
                  className="mx-auto max-h-[70vh] object-contain"
                />
              ) : (
                <iframe
                  title={previewMeta?.name || 'attachment'}
                  src={previewUrl}
                  className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Pretty bytes — small footprint, no extra dep. Used only inside the
// attachment list so a couple-of-decimals approximation is fine.
function prettyBytes(n) {
  const x = Number(n) || 0;
  if (x < 1024) return `${x} B`;
  if (x < 1024 * 1024) return `${(x / 1024).toFixed(1)} KB`;
  return `${(x / (1024 * 1024)).toFixed(1)} MB`;
}

// File-type icon — keeps the attachment list scannable without
// reading filenames. Image vs. PDF is the only distinction that
// matters; everything else falls back to a generic paperclip.
function DocIcon({ mime }) {
  if (mime?.startsWith('image/')) {
    return <ImageIcon size={14} className="shrink-0 text-sky-500" />;
  }
  if (mime === 'application/pdf') {
    return <FileText size={14} className="shrink-0 text-rose-500" />;
  }
  return <Paperclip size={14} className="shrink-0 text-slate-400" />;
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Hint({ children }) {
  return (
    <span className="mt-0.5 block text-[10px] font-normal text-slate-500 dark:text-slate-400">
      {children}
    </span>
  );
}
