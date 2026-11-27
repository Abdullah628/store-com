import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  Pencil,
  Trash2,
  Package,
  Plus,
  ChevronRight,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAllCostLots,
  fetchProducts,
  deleteCostLot,
  fetchCurrentStock,
  resolveAssetUrl,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import StatCard from '../components/StatCard.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import LotModal from '../components/LotModal.jsx';
import MultiLotModal from '../components/MultiLotModal.jsx';
import ImageLightbox from '../components/ImageLightbox.jsx';
import StockDetailDrawer from '../components/StockDetailDrawer.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useQueryClient } from '@tanstack/react-query';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { useAuth } from '../hooks/useAuth.jsx';

const SHIPPING_ICON = {
  air: '✈',
  ship: '🚢',
  land: '🚚',
  other: '·',
};

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

export default function Lots() {
  const [query, setQuery] = useState('');
  // 'all' = every product with lot history (in-stock + out)
  // 'in'  = products currently in stock
  // 'low' = velocity-based low stock
  // 'out' = at zero stock
  // 'history' = lifetime lot ledger
  const [view, setView] = useState('all');
  const [shipping, setShipping] = useState('all');
  const [page, setPage] = useState(1);
  // Default to "All time" so the Lifetime History view opens to the
  // full ledger and the Current Stock view reflects every lot ever
  // recorded. Narrowed via the date filter when needed.
  const [range, setRange] = useState({ startDate: '', endDate: '' });
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null); // existing lot when editing
  const [multiOpen, setMultiOpen] = useState(false);
  const toast = useToast();
  const dialog = useDialog();
  const location = useLocation();
  const navigate = useNavigate();

  // ── Server state via TanStack Query (tenant-scoped, cached forever) ──
  // First mount fetches and caches. Subsequent navigations to /lots
  // render from cache instantly. Refresh button (below) explicitly
  // invalidates to bypass the cache and re-hit the backend.
  const lotsQuery = useTenantQuery({
    queryKey: ['cost-lots'],
    queryFn: fetchAllCostLots,
  });
  const productsQuery = useTenantQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
  });
  const currentStockQuery = useTenantQuery({
    queryKey: ['current-stock'],
    queryFn: fetchCurrentStock,
  });

  const lots = lotsQuery.data?.items ?? [];
  const currentStock = currentStockQuery.data?.items ?? [];
  const productsById = useMemo(() => {
    const map = {};
    for (const p of productsQuery.data?.items || []) map[p.id] = p;
    return map;
  }, [productsQuery.data]);

  const loading = lotsQuery.isLoading || productsQuery.isLoading;
  const currentStockLoading = currentStockQuery.isLoading;
  // Explicit refreshing flag covers the manual ?refresh=1 path that
  // bypasses TanStack Query's isFetching tracking. Combined with the
  // query-level isFetching so EITHER triggers the spinning icon.
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const refreshing =
    manualRefreshing ||
    (lotsQuery.isFetching && !lotsQuery.isLoading) ||
    (productsQuery.isFetching && !productsQuery.isLoading) ||
    (currentStockQuery.isFetching && !currentStockQuery.isLoading);
  const error =
    lotsQuery.error?.response?.data?.error ||
    lotsQuery.error?.message ||
    productsQuery.error?.response?.data?.error ||
    productsQuery.error?.message ||
    currentStockQuery.error?.response?.data?.error ||
    currentStockQuery.error?.message ||
    null;

  // Refresh button handler — invalidates ALL three queries so the page
  // re-fetches everything from the backend. Bypasses both frontend
  // cache and (via ?refresh=1) backend cache for products.
  const queryClient = useQueryClient();
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;
  const load = async (isRefresh = false) => {
    if (isRefresh) setManualRefreshing(true);
    try {
      if (isRefresh) {
        // Hard refresh: re-fetch products with ?refresh=1 to bust the
        // backend cache too, then refetch the other queries.
        const fresh = await fetchProducts({ refresh: true });
        queryClient.setQueryData(['products', { tenant: tenantId }], fresh);
        await Promise.all([
          lotsQuery.refetch(),
          currentStockQuery.refetch(),
        ]);
      } else {
        // Plain refetch — used by drawer/modal save callbacks.
        await Promise.all([
          lotsQuery.refetch(),
          productsQuery.refetch(),
          currentStockQuery.refetch(),
        ]);
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setManualRefreshing(false);
    }
  };

  // Open the edit modal when arriving via the command palette
  // (navigate('/lots', { state: { openLotId } })). Resolves once lots load.
  useEffect(() => {
    const openLotId = location.state?.openLotId;
    if (!openLotId || lots.length === 0) return;
    const target = lots.find((l) => String(l.id) === String(openLotId));
    if (target) {
      setEditing(target);
      setModalOpen(true);
      navigate('/lots', { replace: true, state: {} });
    }
  }, [lots, location.state, navigate]);

  // Decorate each lot with its product name + live stock for display.
  // `currentStock` is the WC stock_quantity at fetch time — handy
  // alongside the lot's own quantity so the operator can see "how much
  // is on the shelf right now" without bouncing to the Products page.
  const decoratedLots = useMemo(
    () =>
      lots.map((l) => {
        const p = productsById[l.productId];
        return {
          ...l,
          productName: p?.name || `Product #${l.productId}`,
          productSku: p?.sku || '',
          productImage: p?.images?.[0]?.src || null,
          currentStock:
            typeof p?.stock_quantity === 'number' ? p.stock_quantity : null,
        };
      }),
    [lots, productsById],
  );

  // Lightbox state — { src, alt } when an image is clicked, null otherwise.
  const [lightbox, setLightbox] = useState(null);
  // Drawer state — the Current Stock row that was clicked, null when closed.
  // Shows the movement timeline + inline stock-adjustment form.
  const [stockDetail, setStockDetail] = useState(null);

  // History tab filter — All/Baseline/Manual sub-tabs were removed per
  // operator request, so the lifetime ledger now only narrows by
  // shipping, date range, and search.
  const filtered = useMemo(() => {
    let out = decoratedLots;
    if (shipping !== 'all') {
      out = out.filter((l) =>
        shipping === 'none'
          ? !l.shippingMethod
          : l.shippingMethod === shipping,
      );
    }
    if (range.startDate || range.endDate) {
      const startMs = range.startDate
        ? new Date(range.startDate).getTime()
        : -Infinity;
      const endMs = range.endDate
        ? new Date(range.endDate).getTime() + 86_399_999 // include full end day
        : Infinity;
      out = out.filter((l) => {
        const t = new Date(l.receivedAt).getTime();
        return t >= startMs && t <= endMs;
      });
    }
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (l) =>
          l.productName.toLowerCase().includes(q) ||
          l.productSku.toLowerCase().includes(q) ||
          (l.notes || '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [decoratedLots, shipping, query, range.startDate, range.endDate]);

  // Current-stock-side filters. Four "view" tabs share the same data
  // source — they just narrow it differently:
  //   · 'all'  → every product with any lot history (in-stock + out)
  //   · 'in'   → only products currently on the shelf (currentStock > 0)
  //   · 'low'  → in-stock products whose 30-day sales velocity says
  //             they won't have enough for the next 30 days
  //             (salesVelocity.isLowStock = true, computed backend)
  //   · 'out'  → only products at zero stock right now
  // Search applies on top of whichever view is active.
  const currentStockFiltered = useMemo(() => {
    let out = currentStock;
    if (view === 'in') out = out.filter((s) => s.currentStock > 0);
    else if (view === 'out') out = out.filter((s) => s.currentStock <= 0);
    else if (view === 'low')
      out = out.filter((s) => s.salesVelocity?.isLowStock);
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (s) =>
          s.productName.toLowerCase().includes(q) ||
          (s.productSku || '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [currentStock, view, query]);

  // Per-view counts surfaced as badge numbers on each tab.
  const stockCounts = useMemo(() => {
    let inStock = 0;
    let outOfStock = 0;
    let lowStock = 0;
    for (const s of currentStock) {
      if (s.currentStock > 0) inStock += 1;
      else outOfStock += 1;
      if (s.salesVelocity?.isLowStock) lowStock += 1;
    }
    return {
      all: currentStock.length,
      in: inStock,
      low: lowStock,
      out: outOfStock,
    };
  }, [currentStock]);

  useEffect(() => {
    setPage(1);
  }, [query, view, shipping, range.startDate, range.endDate]);

  // Roll lots up into batches. Records that share a `batchId` are one
  // logical lot (e.g. a multi-product PO receive); records with no
  // batchId stay as their own batch keyed on the raw lot id so the
  // grouping code below has a single uniform shape.
  const batches = useMemo(() => {
    const groups = new Map();
    for (const l of filtered) {
      const key = l.batchId || `solo:${l.id}`;
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          batchId: l.batchId || null,
          sourcePoNumber: l.sourcePoNumber || '',
          receivedAt: l.receivedAt,
          shippingMethod: l.shippingMethod || null,
          isMigrated: !!l.isMigrated,
          notes: l.notes || '',
          rows: [],
        });
      }
      const g = groups.get(key);
      g.rows.push(l);
      // Earliest receivedAt across the batch wins for sorting/display
      // (they should all match for a real batch anyway).
      if (new Date(l.receivedAt) < new Date(g.receivedAt)) {
        g.receivedAt = l.receivedAt;
      }
    }
    // Add aggregates and sort newest first.
    const arr = Array.from(groups.values()).map((g) => {
      const totalQty = g.rows.reduce(
        (s, r) => s + (Number(r.quantity) || 0),
        0,
      );
      const totalValue = g.rows.reduce(
        (s, r) => s + (Number(r.cost) || 0) * (Number(r.quantity) || 0),
        0,
      );
      return { ...g, totalQty, totalValue };
    });
    arr.sort(
      (a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
    );
    return arr;
  }, [filtered]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(batches, page, DEFAULT_PAGE_SIZE),
    [batches, page],
  );

  // Parallel pagination for the Current Stock view.
  const { pageRows: currentStockPageRows, totalPages: currentStockTotalPages } =
    useMemo(
      () => paginate(currentStockFiltered, page, DEFAULT_PAGE_SIZE),
      [currentStockFiltered, page],
    );

  // Expanded multi-row batches. Solo lots are always "expanded" from a UX
  // standpoint — they render as a normal single row.
  const [expanded, setExpanded] = useState(() => new Set());
  const toggleExpanded = (key) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Aggregates for the top cards. "Total Lots" counts logical batches so
  // a multi-product receive shows as 1, not N. Baseline auto-imports
  // continue to count as 1-each since they have no batchId.
  const aggregates = useMemo(() => {
    const seenBatches = new Set();
    let totalLots = 0;
    let baselineLots = 0;
    let totalQty = 0;
    let totalValue = 0;
    for (const l of decoratedLots) {
      const key = l.batchId || `solo:${l.id}`;
      if (!seenBatches.has(key)) {
        seenBatches.add(key);
        totalLots += 1;
      }
      if (l.isMigrated) baselineLots += 1;
      totalQty += Number(l.quantity) || 0;
      totalValue += (Number(l.cost) || 0) * (Number(l.quantity) || 0);
    }
    return { totalLots, baselineLots, totalQty, totalValue };
  }, [decoratedLots]);

  const remove = async (lot) => {
    if (lot.isMigrated) {
      toast.error('Baseline lots cannot be deleted, only edited.');
      return;
    }
    const ok = await dialog.confirm({
      title: 'Delete stock entry?',
      message: `This will remove the lot for "${lot.productName}". Profit for past orders that used this lot will be recalculated.`,
      confirmLabel: 'Delete lot',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCostLot(lot.id);
      toast.success('Stock entry deleted');
      load(true);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Delete failed',
      });
    }
  };

  // Top-level view selector. Four Current-Stock variants ('all' /
  // 'in' / 'low' / 'out') share the same table layout and just filter
  // the rows differently; 'history' is the lot-by-lot ledger.
  const viewTabs = [
    { id: 'all', label: 'All Stock', count: stockCounts.all },
    {
      id: 'in',
      label: 'Current Stock',
      count: stockCounts.in,
      tone: 'emerald',
    },
    {
      id: 'low',
      label: 'Low Stock',
      count: stockCounts.low,
      tone: 'rose',
    },
    {
      id: 'out',
      label: 'Out of Stock',
      count: stockCounts.out,
      tone: 'rose',
    },
    {
      id: 'history',
      label: 'Lifetime Stock History',
      count: lots.length,
    },
  ];

  // Aggregates for the Current Stock view — sum of FIFO-valued remaining
  // inventory across every product that still has stock on hand.
  const currentAggregates = useMemo(() => {
    let productsWithStock = 0;
    let totalUnits = 0;
    let totalValue = 0;
    for (const s of currentStock) {
      if (s.currentStock > 0) {
        productsWithStock += 1;
        totalUnits += s.currentStock;
        totalValue += s.stockValue;
      }
    }
    return { productsWithStock, totalUnits, totalValue };
  }, [currentStock]);

  return (
    <>
      <TopBar
        title="Manage Stocks"
        subtitle={`${aggregates.totalLots} stock entries tracked across ${Object.keys(productsById).length} products`}
        right={
          <>
            {/* Search input — width shrinks at narrower widths so the row stays
                inline. Placeholder also shortens. */}
            <div className="relative shrink-0">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search…"
                className="h-9 w-32 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 sm:w-44 lg:w-56 xl:w-64 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <select
              value={shipping}
              onChange={(e) => setShipping(e.target.value)}
              className="h-9 shrink-0 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-700 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              <option value="all">All shipping</option>
              <option value="air">✈ Air</option>
              <option value="ship">🚢 Sea</option>
              <option value="land">🚚 Land</option>
              <option value="other">Other</option>
              <option value="none">— Unspecified</option>
            </select>
            <DateRangeFilter value={range} onChange={setRange} />
            <RefreshButton onClick={() => load(true)} spinning={refreshing} />
            <button
              onClick={() => setMultiOpen(true)}
              title="New stock entry"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
            >
              <Plus size={14} />
              <span className="hidden lg:inline">New stock</span>
            </button>
          </>
        }
      />

      <ConnectionBanner />

      {view !== 'history' ? (
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard
            label="Products In Stock"
            value={fmt(currentAggregates.productsWithStock)}
            icon={Package}
            accent="indigo"
          />
          <StatCard
            label="Units On Hand"
            value={fmt(currentAggregates.totalUnits)}
            sub="Sum of current stock across products"
            accent="sky"
          />
          <StatCard
            label="Inventory Value"
            value={`৳ ${fmt(currentAggregates.totalValue)}`}
            sub="FIFO — oldest lots depleted first"
            accent="emerald"
          />
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard
            label="Total Stock Entries"
            value={fmt(aggregates.totalLots)}
            icon={Package}
            accent="indigo"
          />
          <StatCard
            label="Tracked Quantity"
            value={fmt(aggregates.totalQty)}
            sub="Sum of qty across all lots"
            accent="sky"
          />
          <StatCard
            label="Lifetime Lot Value"
            value={`৳ ${fmt(aggregates.totalValue)}`}
            sub="Σ (cost × quantity)"
            accent="emerald"
          />
        </div>
      )}

      <StatusTabs tabs={viewTabs} active={view} onChange={setView} />

      {view === 'low' && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-semibold">
              Low stock — based on your recent selling rate
            </div>
            <div className="mt-0.5 text-[12px] opacity-90">
              These products have stock today, but at the rate they've sold
              in the last 30 days they won't last the next 30 days.
              Reorder before they run out.
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {(view !== 'history' && currentStockLoading) || (view === 'history' && loading) ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height="h-14" />
          ))}
        </div>
      ) : view !== 'history' ? (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3 text-right">In stock</th>
                  <th className="px-4 py-3 text-right">Avg cost / unit</th>
                  <th className="px-4 py-3 text-right">Stock value</th>
                  <th className="px-4 py-3">Lot breakdown (FIFO)</th>
                </tr>
              </thead>
              <tbody>
                {currentStockPageRows.map((p) => (
                  <tr
                    key={p.productId}
                    onClick={() => setStockDetail(p)}
                    className="cursor-pointer border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {p.productImage ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightbox({
                                src: resolveAssetUrl(p.productImage),
                                alt: p.productName,
                              });
                            }}
                            title="View image"
                            className="h-10 w-10 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70 dark:hover:ring-emerald-500"
                          >
                            <img
                              src={resolveAssetUrl(p.productImage)}
                              alt={p.productName}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="h-10 w-10 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-slate-900 dark:text-white">
                            {p.productName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {p.productSku || `#${p.productId}`}
                            {p.lifetimeSold > 0 && (
                              <span className="ml-1.5 opacity-70">
                                · {fmt(p.lifetimeSold)} sold from lots
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={clsx(
                          'inline-block rounded-md px-2 py-0.5 text-xs font-semibold',
                          p.currentStock === 0
                            ? 'bg-rose-600 text-white'
                            : // On the Low Stock tab, EVERY row's count
                              // renders in red — the whole table is the
                              // "running low" list, so emerald would
                              // misread as "healthy" and undercut the
                              // alert.
                              view === 'low'
                              ? 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400'
                              : p.currentStock <= 5
                                ? 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400'
                                : 'bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400',
                        )}
                      >
                        {p.currentStock === 0
                          ? 'Out of stock'
                          : fmt(p.currentStock)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                      {p.currentStock > 0
                        ? `৳ ${fmt(p.averageCost)}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
                      ৳ {fmt(p.stockValue)}
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-500">
                      {p.remainingLots.length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div
                          className="flex flex-wrap gap-1"
                          title={p.remainingLots
                            .map(
                              (l) =>
                                `${fmt(l.remaining)} × ৳${fmt(l.cost)} (received ${l.receivedAt?.slice(0, 10)})`,
                            )
                            .join('\n')}
                        >
                          {p.remainingLots.map((l, i) => (
                            <span
                              key={l.lotId}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-1.5 py-0.5 ring-1 ring-slate-500/20"
                            >
                              <span className="font-mono text-[10px] text-slate-500">
                                #{i + 1}
                              </span>
                              <span className="font-semibold text-slate-700 dark:text-slate-300">
                                {fmt(l.remaining)}
                              </span>
                              <span className="text-slate-500">×</span>
                              <span className="text-slate-700 dark:text-slate-300">
                                ৳{fmt(l.cost)}
                              </span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {currentStockPageRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-5 py-12 text-center text-sm text-slate-500"
                    >
                      {query
                        ? `No products match "${query}".`
                        : view === 'in'
                          ? 'No products are currently in stock.'
                          : view === 'low'
                            ? 'No products are running low based on recent sales velocity.'
                            : view === 'out'
                              ? 'No products are out of stock right now.'
                              : 'No products with cost lots yet. Add a stock entry to start tracking.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
         <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Cost / unit</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3 text-right">Lot value</th>
                <th className="px-4 py-3">Shipping</th>
                <th className="px-4 py-3">Effective</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((batch) => {
                const isGroup = batch.rows.length > 1;
                const isOpen = isGroup ? expanded.has(batch.key) : true;

                // Solo lot — render the original single-row layout.
                if (!isGroup) {
                  const l = batch.rows[0];
                  const lotValue =
                    (Number(l.cost) || 0) * (Number(l.quantity) || 0);
                  return (
                    <tr
                      key={l.id}
                      className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {l.productImage ? (
                            <button
                              type="button"
                              onClick={() =>
                                setLightbox({
                                  src: resolveAssetUrl(l.productImage),
                                  alt: l.productName,
                                })
                              }
                              title="View image"
                              className="h-9 w-9 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70 dark:hover:ring-emerald-500"
                            >
                              <img
                                src={resolveAssetUrl(l.productImage)}
                                alt={l.productName}
                                className="h-full w-full object-cover"
                              />
                            </button>
                          ) : (
                            <div className="h-9 w-9 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium text-slate-900 dark:text-white">
                                {l.productName}
                              </span>
                              {/* Live WC stock chip — green if positive,
                                  rose if 0, slate if unknown. Helps the
                                  operator see "how much is on the shelf
                                  right now" without leaving the page. */}
                              {l.currentStock !== null && (
                                <span
                                  className={clsx(
                                    'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1',
                                    l.currentStock > 0
                                      ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                                      : 'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
                                  )}
                                  title="Current WooCommerce stock"
                                >
                                  {fmt(l.currentStock)} in stock
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {l.productSku || `#${l.productId}`}
                              {l.variationId ? ` · variation #${l.variationId}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                        ৳ {fmt(l.cost)}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                        {fmt(l.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                        ৳ {fmt(lotValue)}
                      </td>
                      <td className="px-4 py-3">
                        {l.shippingMethod ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] capitalize">
                            <span>{SHIPPING_ICON[l.shippingMethod] || '·'}</span>
                            {l.shippingMethod}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {l.receivedAt?.slice(0, 10)}
                      </td>
                      <td
                        className="px-4 py-3 text-xs text-slate-500"
                        title={l.notes}
                      >
                        <div className="flex items-center gap-1">
                          {l.isMigrated && (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400">
                              baseline
                            </span>
                          )}
                          <span className="max-w-[200px] truncate">
                            {l.notes || '—'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex gap-1">
                          <button
                            onClick={() => {
                              setEditing(l);
                              setModalOpen(true);
                            }}
                            title="Edit stock entry"
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            <Pencil size={11} /> Edit
                          </button>
                          {!l.isMigrated && (
                            <button
                              onClick={() => remove(l)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 px-2 text-[11px] text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }

                // Grouped batch — header row with aggregates, expandable
                // to per-product detail rows underneath.
                const subtitle =
                  batch.sourcePoNumber
                    ? `From PO ${batch.sourcePoNumber}`
                    : 'Multi-product lot';
                return (
                  <>
                    <tr
                      key={batch.key}
                      onClick={() => toggleExpanded(batch.key)}
                      className="cursor-pointer border-b border-slate-100/60 bg-indigo-50/30 transition hover:bg-indigo-50/60 dark:border-slate-800/40 dark:bg-indigo-950/20 dark:hover:bg-indigo-950/30"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <ChevronRight
                            size={14}
                            className={clsx(
                              'shrink-0 text-slate-500 transition-transform',
                              isOpen && 'rotate-90',
                            )}
                          />
                          <Layers size={14} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-white">
                              {subtitle}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {batch.rows.length} products in this lot
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right text-[11px] text-slate-500">
                        avg ৳{' '}
                        {fmt(
                          batch.totalQty > 0
                            ? batch.totalValue / batch.totalQty
                            : 0,
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                        {fmt(batch.totalQty)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                        ৳ {fmt(batch.totalValue)}
                      </td>
                      <td className="px-4 py-3">
                        {batch.shippingMethod ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] capitalize">
                            <span>
                              {SHIPPING_ICON[batch.shippingMethod] || '·'}
                            </span>
                            {batch.shippingMethod}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {batch.receivedAt?.slice(0, 10)}
                      </td>
                      <td
                        className="px-4 py-3 text-xs text-slate-500"
                        title={batch.notes}
                      >
                        <span className="max-w-[200px] truncate">
                          {batch.notes || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-[11px] text-slate-500">
                        Click to {isOpen ? 'collapse' : 'expand'}
                      </td>
                    </tr>
                    {isOpen &&
                      batch.rows.map((l) => {
                        const lotValue =
                          (Number(l.cost) || 0) * (Number(l.quantity) || 0);
                        return (
                          <tr
                            key={l.id}
                            className="border-b border-slate-100/60 bg-white/40 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:bg-slate-900/20 dark:hover:bg-slate-800/30"
                          >
                            <td className="px-4 py-3 pl-12">
                              <div className="flex items-center gap-3">
                                {l.productImage ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightbox({
                                        src: resolveAssetUrl(l.productImage),
                                        alt: l.productName,
                                      })
                                    }
                                    title="View image"
                                    className="h-8 w-8 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70 dark:hover:ring-emerald-500"
                                  >
                                    <img
                                      src={resolveAssetUrl(l.productImage)}
                                      alt={l.productName}
                                      className="h-full w-full object-cover"
                                    />
                                  </button>
                                ) : (
                                  <div className="h-8 w-8 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-sm text-slate-800 dark:text-slate-200">
                                      {l.productName}
                                    </span>
                                    {l.currentStock !== null && (
                                      <span
                                        className={clsx(
                                          'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1',
                                          l.currentStock > 0
                                            ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                                            : 'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
                                        )}
                                        title="Current WooCommerce stock"
                                      >
                                        {fmt(l.currentStock)} in stock
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {l.productSku || `#${l.productId}`}
                                    {l.variationId
                                      ? ` · variation #${l.variationId}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              ৳ {fmt(l.cost)}
                            </td>
                            <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                              {fmt(l.quantity)}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                              ৳ {fmt(lotValue)}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-400">
                              —
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-400">
                              —
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-500">
                              {l.isMigrated && (
                                <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400">
                                  baseline
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex gap-1">
                                <button
                                  onClick={() => {
                                    setEditing(l);
                                    setModalOpen(true);
                                  }}
                                  title="Edit this product's cost"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                                >
                                  <Pencil size={11} /> Edit
                                </button>
                                {!l.isMigrated && (
                                  <button
                                    onClick={() => remove(l)}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 px-2 text-[11px] text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </>
                );
              })}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    No stock entries match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
         </div>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={view !== 'history' ? currentStockTotalPages : totalPages}
        totalCount={
          view !== 'history' ? currentStockFiltered.length : batches.length
        }
        label={
          view !== 'history'
            ? query
              ? 'matches'
              : 'products'
            : query || shipping !== 'all'
              ? 'matches'
              : 'entries'
        }
        onChange={setPage}
      />

      <LotModal
        key={editing?.id || 'new'}
        open={modalOpen}
        lot={editing}
        productId={editing?.productId || null}
        productType={
          editing ? productsById[editing.productId]?.type : undefined
        }
        previousPerUnit={(() => {
          // Only used for the create flow — find the most recent
          // product-level lot for this product and surface its per-unit.
          // Editing flow uses the lot's own stored cost regardless.
          if (!editing?.productId || editing?.id) return 0;
          const candidates = lots
            .filter(
              (l) =>
                Number(l.productId) === Number(editing.productId) &&
                !l.variationId,
            )
            .sort(
              (a, b) =>
                new Date(b.receivedAt || 0).getTime() -
                new Date(a.receivedAt || 0).getTime(),
            );
          return Number(candidates[0]?.cost) || 0;
        })()}
        sellingPrice={(() => {
          if (!editing?.productId) return 0;
          const p = productsById[editing.productId];
          return Number(p?.sale_price) > 0
            ? Number(p.sale_price)
            : Number(p?.price) || Number(p?.regular_price) || 0;
        })()}
        onClose={() => setModalOpen(false)}
        onSaved={() => load(true)}
        toast={toast}
      />

      <MultiLotModal
        open={multiOpen}
        products={Object.values(productsById).map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          type: p.type,
          images: p.images,
          price: p.price,
          sale_price: p.sale_price,
          regular_price: p.regular_price,
          stock_quantity: p.stock_quantity,
        }))}
        onClose={() => setMultiOpen(false)}
        onSaved={() => load(true)}
        toast={toast}
      />

      {/* Click any product image in the table to open it full-size.
          Closed via Esc / click-outside (handled by the component). */}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          onClose={() => setLightbox(null)}
        />
      )}

      {/* Per-product stock detail drawer — opened by clicking a row in
          the Current Stock view. Shows the unified movement timeline
          (lots received / customer sales / adjustments) and an inline
          form for recording new adjustments. */}
      {stockDetail && (
        <StockDetailDrawer
          product={stockDetail}
          onClose={() => setStockDetail(null)}
          onChanged={() => load(true)}
        />
      )}
    </>
  );
}
