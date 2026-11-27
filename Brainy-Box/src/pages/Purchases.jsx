import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  ClipboardList,
  Building2,
  AlertTriangle,
  ChevronDown,
  PackageCheck,
  Pencil,
  CheckCircle2,
  Clock,
  Truck,
  Wallet,
  Trash2,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchPurchaseOrders,
  fetchPurchaseOrder,
  fetchCapitalBalance,
  fetchBusinessValue,
  updatePurchaseOrderTracking,
  deletePurchaseOrder,
} from '../api/client.js';
import { useDialog } from '../components/Dialog.jsx';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import StatCard from '../components/StatCard.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import PurchaseOrderForm from '../components/PurchaseOrderForm.jsx';
import PurchaseOrderDetail from '../components/PurchaseOrderDetail.jsx';
import ReceivePOAsLotsModal from '../components/ReceivePOAsLotsModal.jsx';
import {
  STATUS_TONE,
  STATUS_LABEL,
  TRACKING_TONE,
  TRACKING_LABEL,
  TRACKING_STAGES,
} from '../components/purchaseOrderStatus.js';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTenantQuery } from '../api/useTenantQuery.js';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );

export default function Purchases() {
  const { user } = useAuth();
  const isManager = ['master', 'owner', 'manager'].includes(user?.role);
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);
  // Delete is reserved for the proper owner / master role — managers
  // can edit drafts but shouldn't be able to wipe an approved or
  // received PO (which would reverse stock + drop CostLots).
  const canDeletePos = ['master', 'owner'].includes(user?.role);
  const toast = useToast();
  const dialog = useDialog();
  const [deletingId, setDeletingId] = useState(null);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  // Default to "All time" on the Purchase Orders page so the operator
  // immediately sees the full status breakdown across every PO ever
  // recorded. Other pages still default to thisMonth().
  const [range, setRange] = useState({ startDate: '', endDate: '' });
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPo, setEditingPo] = useState(null);
  const [prefill, setPrefill] = useState(null); // { items, horizon, title }
  const [openDetailId, setOpenDetailId] = useState(null);

  // ── Server state via TanStack Query (tenant-scoped, cached) ──────
  const purchaseOrdersQuery = useTenantQuery({
    queryKey: ['purchase-orders'],
    queryFn: () => fetchPurchaseOrders({}),
  });
  const balanceQuery = useTenantQuery({
    queryKey: ['capital-balance'],
    queryFn: () =>
      isOwner ? fetchCapitalBalance() : Promise.resolve(null),
    enabled: isOwner,
  });
  // Business value (Finance page formula) — gives us the operator-
  // defined Capital Balance = Ledger + Profit − Lifetime Stock − In-transit,
  // which is what the operator wants surfaced as "cash on bank" on
  // the pending-approval warning banner (not the raw capital ledger
  // balance, which doesn't reflect inventory / in-transit commitments).
  const businessValueQuery = useTenantQuery({
    queryKey: ['business-value', 'all', 'all'],
    queryFn: () => fetchBusinessValue().catch(() => null),
    enabled: isOwner,
  });
  const items = purchaseOrdersQuery.data?.items ?? [];
  const balance = balanceQuery.data ?? null;
  const businessValue = businessValueQuery.data ?? null;
  const loading = purchaseOrdersQuery.isLoading;
  const refreshing =
    purchaseOrdersQuery.isFetching && !purchaseOrdersQuery.isLoading;
  // "Add to stock" can be triggered straight from a row — we lazy-load the
  // full PO (with item _ids) before opening the receive modal.
  const [receivePo, setReceivePo] = useState(null);
  const [receiveLoading, setReceiveLoading] = useState(null);

  const openReceive = async (poRow) => {
    setReceiveLoading(poRow.id);
    try {
      // The list response already includes items, but fetching the full
      // record makes sure we get the canonical _ids + quantityReceived
      // values even after a partial-receive.
      const full = await fetchPurchaseOrder(poRow.id);
      setReceivePo(full);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setReceiveLoading(null);
    }
  };

  // Hard-delete a PO from the list. The backend cleans up linked
  // CostLots and reverses the WC stock bumps that came from receiving
  // — see deletePO in the controller. Confirmation is destructive-
  // variant since this is irreversible; the message names the PO and
  // its current status so the operator can't mistake which one will
  // go (a row click could open the wrong drawer, the dialog can't).
  const onDeletePo = async (poRow) => {
    const ok = await dialog.confirm({
      title: `Delete ${poRow.poNumber}?`,
      message: `This permanently removes the purchase order (status: ${
        STATUS_LABEL[poRow.status] || poRow.status
      })${
        ['receiving', 'closed'].includes(poRow.status)
          ? ', the stock lots it created, AND reverses the WooCommerce stock bump'
          : ''
      }, plus every attached document. This cannot be undone.`,
      confirmLabel: 'Delete permanently',
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingId(poRow.id);
    try {
      const r = await deletePurchaseOrder(poRow.id);
      // Surface what cleanup ran so the operator sees the side-effects
      // (e.g. "3 lots removed · stock reversed on 2 products").
      const parts = [`${poRow.poNumber} deleted`];
      if (r?.cleanup?.lotsRemoved) {
        parts.push(`${r.cleanup.lotsRemoved} lot(s) removed`);
      }
      if (r?.cleanup?.stockReversals?.length) {
        parts.push(
          `stock reversed on ${r.cleanup.stockReversals.length} product(s)`,
        );
      }
      toast.success(parts.join(' · '));
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setDeletingId(null);
    }
  };

  // If we landed here from the Stock Forecast "Restock as PO" action, the
  // prefill payload arrives via router state. Pop the form open immediately
  // and clear the state so a manual reload doesn't keep re-opening it.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (location.state?.prefillItems?.length) {
      setPrefill({
        items: location.state.prefillItems,
        horizon: location.state.prefillHorizon,
        title: location.state.prefillTitle,
      });
      setEditingPo(null);
      setFormOpen(true);
      navigate('/purchases', { replace: true, state: {} });
    }
  }, [location.state, navigate]);

  // Refresh button — invalidates the cached lists so they re-hit the
  // backend. Modal/drawer "onChanged" callbacks call this too.
  const load = async () => {
    try {
      await Promise.all([
        purchaseOrdersQuery.refetch(),
        isOwner ? balanceQuery.refetch() : Promise.resolve(null),
      ]);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  useEffect(() => setPage(1), [statusFilter, query, range.startDate, range.endDate]);

  // Date-range filter — applied client-side on createdAt so the stat
  // cards + status breakdown reflect only POs within the selected
  // window. Empty range = no filter (All time).
  const dateFilteredItems = useMemo(() => {
    if (!range.startDate && !range.endDate) return items;
    const startMs = range.startDate
      ? new Date(range.startDate).getTime()
      : -Infinity;
    const endMs = range.endDate
      ? new Date(range.endDate).getTime() + 86_399_999
      : Infinity;
    return items.filter((p) => {
      const t = new Date(p.createdAt || 0).getTime();
      return t >= startMs && t <= endMs;
    });
  }, [items, range.startDate, range.endDate]);

  const counts = useMemo(() => {
    const c = {
      all: dateFilteredItems.length,
      draft: 0,
      pending: 0,
      approved: 0,
      receiving: 0,
      closed: 0,
      rejected: 0,
    };
    for (const p of dateFilteredItems) c[p.status] = (c[p.status] || 0) + 1;
    return c;
  }, [dateFilteredItems]);

  // Money totals per status bucket, plus a few headline aggregates used
  // by the stat-card row. Drafts and rejected POs are excluded from
  // "Lifetime Spend" because they were never committed.
  const totals = useMemo(() => {
    const byStatus = {
      draft: 0,
      pending: 0,
      approved: 0,
      receiving: 0,
      closed: 0,
      rejected: 0,
    };
    const t = {
      all: 0,
      pending: 0,
      inTransit: 0,
      closed: 0,
      committed: 0,
      byStatus,
    };
    for (const p of dateFilteredItems) {
      const v = Number(p.total) || 0;
      t.all += v;
      byStatus[p.status] = (byStatus[p.status] || 0) + v;
      if (p.status === 'pending') t.pending += v;
      if (p.status === 'approved' || p.status === 'receiving')
        t.inTransit += v;
      if (p.status === 'closed') t.closed += v;
      if (
        p.status === 'approved' ||
        p.status === 'receiving' ||
        p.status === 'closed'
      ) {
        t.committed += v;
      }
    }
    return t;
  }, [dateFilteredItems]);

  const tabs = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'draft', label: 'Drafts', count: counts.draft },
    { id: 'pending', label: 'Pending', count: counts.pending, tone: 'amber' },
    { id: 'approved', label: 'Approved', count: counts.approved, tone: 'emerald' },
    { id: 'receiving', label: 'Receiving', count: counts.receiving },
    { id: 'closed', label: 'Closed', count: counts.closed },
    { id: 'rejected', label: 'Rejected', count: counts.rejected, tone: 'rose' },
  ];

  // Visible-in-table list: dateFilteredItems narrowed further by the
  // active status tab and the search query. Stats above use
  // dateFilteredItems (status-agnostic) so the breakdown always sums
  // across every status bucket regardless of which tab is active.
  const visibleItems = useMemo(() => {
    let out = dateFilteredItems;
    if (statusFilter !== 'all') {
      out = out.filter((p) => p.status === statusFilter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (p) =>
          (p.poNumber || '').toLowerCase().includes(q) ||
          (p.vendorName || '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [dateFilteredItems, statusFilter, query]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(visibleItems, page, DEFAULT_PAGE_SIZE),
    [visibleItems, page],
  );

  const pendingCount = counts.pending;

  return (
    <>
      <TopBar
        title="Product Purchases"
        subtitle={`${visibleItems.length} ${visibleItems.length === 1 ? 'order' : 'orders'} in view`}
        right={
          <>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search PO# or vendor…"
                className="h-9 w-64 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
            <RefreshButton onClick={() => load({ refresh: true })} spinning={refreshing} />
            {isManager && (
              <button
                onClick={() => {
                  setEditingPo(null);
                  setFormOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/30"
              >
                <Plus size={13} />
                New purchase request
              </button>
            )}
          </>
        }
      />

      {/* ── Stats row ────────────────────────────────────────────────
          Money headlines roll up across every status bucket so the
          operator sees both the count and the value at a glance:
            · Total POs    — everything visible on this page
            · Pending      — awaiting approval; sub shows the count
            · In-transit   — approved + receiving (committed, not on shelf yet)
            · Lifetime     — approved + receiving + closed (real spend) */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard
          compact
          label="Total POs"
          value={String(counts.all)}
          icon={ClipboardList}
          accent="indigo"
          sub={
            dateFilteredItems.length > 0
              ? `৳ ${fmt(totals.all)} total value`
              : 'No POs in this range'
          }
        />
        <StatCard
          compact
          label="Pending"
          value={`৳ ${fmt(totals.pending)}`}
          icon={Clock}
          accent={counts.pending > 0 ? 'amber' : 'sky'}
          sub={
            counts.pending > 0
              ? `${counts.pending} awaiting approval`
              : 'None pending'
          }
        />
        <StatCard
          compact
          label="In-transit"
          value={`৳ ${fmt(totals.inTransit)}`}
          icon={Truck}
          accent="sky"
          sub={`${counts.approved + counts.receiving} PO${counts.approved + counts.receiving === 1 ? '' : 's'} en route`}
        />
        <StatCard
          compact
          label="Lifetime Spend"
          value={`৳ ${fmt(totals.committed)}`}
          icon={Wallet}
          accent="emerald"
          sub={`${counts.closed} closed · approved + receiving + closed`}
        />
      </div>

      {/* ── Status breakdown row ─────────────────────────────────────
          One compact pill per PO status. Click to filter the table to
          that status; click again to clear. Active pill gets a colored
          ring. Smaller / thinner variant per operator request — fits
          all 6 statuses in a tight row without dominating the layout. */}
      {dateFilteredItems.length > 0 && (
        <div className="glass mb-4 rounded-xl px-3 py-2 shadow-sm">
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
            Status Breakdown
          </div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {[
              { id: 'draft', label: 'Draft', tone: 'slate' },
              { id: 'pending', label: 'Pending', tone: 'amber' },
              { id: 'approved', label: 'Approved', tone: 'emerald' },
              { id: 'receiving', label: 'Receiving', tone: 'sky' },
              { id: 'closed', label: 'Closed', tone: 'indigo' },
              { id: 'rejected', label: 'Rejected', tone: 'rose' },
            ].map((s) => {
              const count = counts[s.id] || 0;
              const value = totals.byStatus[s.id] || 0;
              const toneRing =
                s.tone === 'amber'
                  ? 'ring-amber-500/40'
                  : s.tone === 'emerald'
                    ? 'ring-emerald-500/40'
                    : s.tone === 'sky'
                      ? 'ring-sky-500/40'
                      : s.tone === 'indigo'
                        ? 'ring-indigo-500/40'
                        : s.tone === 'rose'
                          ? 'ring-rose-500/40'
                          : 'ring-slate-500/40';
              const toneText =
                s.tone === 'amber'
                  ? 'text-amber-700 dark:text-amber-300'
                  : s.tone === 'emerald'
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : s.tone === 'sky'
                      ? 'text-sky-700 dark:text-sky-300'
                      : s.tone === 'indigo'
                        ? 'text-indigo-700 dark:text-indigo-300'
                        : s.tone === 'rose'
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-slate-700 dark:text-slate-300';
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    setStatusFilter(statusFilter === s.id ? 'all' : s.id)
                  }
                  className={clsx(
                    'rounded-lg border border-slate-200 bg-white/70 px-2 py-1.5 text-left transition hover:shadow-sm dark:border-slate-700 dark:bg-slate-900/40',
                    statusFilter === s.id && 'ring-2',
                    statusFilter === s.id && toneRing,
                  )}
                  title={`Click to filter the table to ${s.label.toLowerCase()} POs`}
                >
                  <div
                    className={clsx(
                      'text-[9px] font-bold uppercase tracking-wider leading-tight',
                      toneText,
                    )}
                  >
                    {s.label}
                  </div>
                  <div className="mt-0.5 text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                    {count}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-700 dark:text-slate-300 leading-tight">
                    ৳ {fmt(value)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {isOwner && pendingCount > 0 && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>
            <strong>{pendingCount}</strong> purchase {pendingCount === 1 ? 'request awaits' : 'requests await'} your approval.
            {businessValue?.breakdown ? (
              <span className="ml-1 opacity-80">
                Cash on bank: ৳ {fmt(businessValue.breakdown.capitalBalance)}.
              </span>
            ) : balance ? (
              <span className="ml-1 opacity-80">
                Cash on bank: ৳ {fmt(balance.balance)}.
              </span>
            ) : null}
          </span>
        </div>
      )}

      <StatusTabs tabs={tabs} active={statusFilter} onChange={setStatusFilter} />

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-16" />
          ))}
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <ClipboardList size={32} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {items.length === 0
              ? 'No purchase orders yet'
              : 'No POs match the current filters'}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {isManager
              ? 'Click "New purchase request" to record a vendor order.'
              : 'Managers will create purchase requests here.'}
          </p>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">PO #</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Tracking</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((p) => {
                  const canReceive =
                    isManager && ['approved', 'receiving'].includes(p.status);
                  const canEditRow =
                    isOwner ||
                    (isManager && ['draft', 'rejected'].includes(p.status));
                  const canApprove = isOwner && p.status === 'pending';
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setOpenDetailId(p.id)}
                      className="cursor-pointer border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {p.poNumber}
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-700 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <Building2 size={11} className="text-slate-400" />
                          {p.vendorName || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {p.items.length} item{p.items.length === 1 ? '' : 's'}
                        {p.documents?.length > 0 && ` · ${p.documents.length} file${p.documents.length === 1 ? '' : 's'}`}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                            STATUS_TONE[p.status] || STATUS_TONE.draft,
                          )}
                        >
                          {STATUS_LABEL[p.status] || p.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <TrackingChip
                          po={p}
                          editable={
                            isManager &&
                            ['approved', 'receiving', 'closed'].includes(p.status)
                          }
                          onUpdated={(updated) => {
                            setItems((items) =>
                              items.map((row) =>
                                row.id === updated.id
                                  ? { ...row, ...updated }
                                  : row,
                              ),
                            );
                          }}
                          onError={(msg) => toast.error(msg)}
                        />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {new Date(p.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                        <div className="text-[10px] opacity-70">
                          {p.createdBy?.name || p.createdBy?.email || ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                        ৳ {fmt(p.total)}
                      </td>
                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {canApprove && (
                            <button
                              onClick={() => setOpenDetailId(p.id)}
                              title="Review and approve this purchase order"
                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-2 py-1 text-[11px] font-semibold text-white shadow-sm shadow-emerald-500/30 hover:from-emerald-600 hover:to-teal-700"
                            >
                              <CheckCircle2 size={11} />
                              <span>Approve</span>
                            </button>
                          )}
                          {canReceive && (
                            <button
                              onClick={() => openReceive(p)}
                              disabled={receiveLoading === p.id}
                              title="Add to stock (receive into stock)"
                              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-2 py-1 text-[11px] font-semibold text-white shadow-sm shadow-emerald-500/30 hover:from-emerald-600 hover:to-teal-700 disabled:opacity-60"
                            >
                              <PackageCheck size={11} />
                              <span>Add to stock</span>
                            </button>
                          )}
                          {canEditRow && (
                            <button
                              onClick={() => {
                                setEditingPo(p);
                                setFormOpen(true);
                              }}
                              title="Edit purchase order"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Pencil size={11} />
                              <span>Edit</span>
                            </button>
                          )}
                          {canDeletePos && (
                            <button
                              onClick={() => onDeletePo(p)}
                              disabled={deletingId === p.id}
                              title="Delete purchase order (owner only)"
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              {deletingId === p.id ? (
                                <Spinner size={11} />
                              ) : (
                                <Trash2 size={11} />
                              )}
                              <span>Delete</span>
                            </button>
                          )}
                          {!canApprove &&
                            !canReceive &&
                            !canEditRow &&
                            !canDeletePos && (
                              <span className="text-[10px] text-slate-400">—</span>
                            )}
                        </div>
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
        totalCount={visibleItems.length}
        label="orders"
        onChange={setPage}
      />

      {formOpen && (
        <PurchaseOrderForm
          po={editingPo}
          prefillItems={prefill?.items}
          prefillTitle={prefill?.title}
          onClose={() => {
            setFormOpen(false);
            setEditingPo(null);
            setPrefill(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditingPo(null);
            setPrefill(null);
            load({ refresh: true });
          }}
        />
      )}

      {openDetailId && (
        <PurchaseOrderDetail
          poId={openDetailId}
          onClose={() => setOpenDetailId(null)}
          onChanged={() => load({ refresh: true })}
          onEdit={(po) => {
            setOpenDetailId(null);
            setEditingPo(po);
            setFormOpen(true);
          }}
        />
      )}

      <ReceivePOAsLotsModal
        open={!!receivePo}
        po={receivePo}
        onClose={() => setReceivePo(null)}
        onReceived={() => {
          setReceivePo(null);
          load({ refresh: true });
        }}
      />
    </>
  );
}

/**
 * Tracking stage chip with an inline dropdown for editing. Clicking the
 * chip opens a small popover with the 5 stages. The dropdown is rendered
 * via a portal with fixed positioning so the table's `overflow-x-auto`
 * wrapper can't clip it. Coordinates are computed from the button's
 * bounding rect and flip to render above the button when there isn't
 * room below in the viewport.
 */
function TrackingChip({ po, editable, onUpdated, onError }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [coords, setCoords] = useState(null);
  const btnRef = useRef(null);
  const stage = po.trackingStage || 'pending';

  // Recompute position whenever the popover opens or on viewport
  // scroll/resize while open. Flips above the button when there's not
  // enough room below.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const el = btnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const menuHeight = 220;
      const menuWidth = 192; // matches w-48 below
      const spaceBelow = window.innerHeight - rect.bottom;
      const flipUp = spaceBelow < menuHeight + 16;
      const top = flipUp
        ? Math.max(8, rect.top - menuHeight - 6)
        : rect.bottom + 6;
      // Right-align if the menu would overflow the right edge.
      let left = rect.left;
      if (left + menuWidth > window.innerWidth - 8) {
        left = window.innerWidth - menuWidth - 8;
      }
      setCoords({ top, left });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // Read-only mode — hide the chip entirely when the stage is the
  // default 'pending' so we don't clutter draft/pending POs.
  if (!editable) {
    if (stage === 'pending') {
      return <span className="text-[10px] text-slate-400">—</span>;
    }
    return (
      <span
        className={clsx(
          'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1',
          TRACKING_TONE[stage] || TRACKING_TONE.pending,
        )}
        title="Parcel tracking stage"
      >
        {TRACKING_LABEL[stage] || stage}
      </span>
    );
  }

  const pick = async (next) => {
    setOpen(false);
    if (next === stage) return;
    setSaving(true);
    try {
      const updated = await updatePurchaseOrderTracking(po.id, {
        trackingStage: next,
      });
      onUpdated?.(updated);
    } catch (e) {
      onError?.(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="inline-block" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={saving}
        className={clsx(
          'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ring-1 transition hover:brightness-110 disabled:opacity-60',
          TRACKING_TONE[stage] || TRACKING_TONE.pending,
        )}
        title="Click to change tracking stage"
      >
        {TRACKING_LABEL[stage] || stage}
        <ChevronDown size={10} className="opacity-70" />
      </button>
      {open &&
        coords &&
        createPortal(
          <>
            {/* Click-away backdrop. Catches outside clicks without
                visually dimming the page. */}
            <div
              className="fixed inset-0"
              style={{ zIndex: 2147483646 }}
              onClick={() => setOpen(false)}
            />
            <div
              className="fixed w-48 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
              style={{
                top: coords.top,
                left: coords.left,
                zIndex: 2147483647,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="border-b border-slate-100 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Tracking stage
              </div>
              {TRACKING_STAGES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => pick(s)}
                  className={clsx(
                    'flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800',
                    s === stage &&
                      'bg-emerald-50 font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300',
                  )}
                >
                  <span
                    className={clsx(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1',
                      TRACKING_TONE[s] || TRACKING_TONE.pending,
                    )}
                  >
                    {TRACKING_LABEL[s] || s}
                  </span>
                  {s === stage && <span className="text-[10px]">✓</span>}
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
