import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  useTenantQuery,
  useTenantMutation,
} from '../api/useTenantQuery.js';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  Search,
  Plus,
  RefreshCw,
  Pencil,
  Download,
  Package,
  Boxes,
  X,
  Link2,
  Image as ImageIcon,
} from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import {
  fetchProducts,
  migrateCostLots,
  fetchProductPackages,
  resolveAssetUrl,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import ProductDrawer from '../components/ProductDrawer.jsx';
import DataTable from '../components/DataTable.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';

export default function Products() {
  const [query, setQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerKind, setDrawerKind] = useState('single');
  const [kindPickerOpen, setKindPickerOpen] = useState(false);
  const [active, setActive] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [outOfStockOnly, setOutOfStockOnly] = useState(false);
  const toast = useToast();
  const dialog = useDialog();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;

  // ── Server state via TanStack Query (tenant-scoped) ──────────────
  // Cached across navigation: visit /products → leave → come back
  // within 5 min → renders instantly from cache, refetches in the
  // background if past the 30s stale window.
  const productsQuery = useTenantQuery({
    queryKey: ['products'],
    queryFn: () => fetchProducts(),
  });
  const packagesQuery = useTenantQuery({
    queryKey: ['product-packages'],
    queryFn: () => fetchProductPackages().catch(() => ({ items: [] })),
  });

  const items = productsQuery.data?.items ?? [];
  const loading = productsQuery.isLoading;
  // Manual ?refresh=1 fetches bypass TanStack Query, so we track a
  // local flag too. Combined with isFetching so EITHER triggers the
  // spinning refresh icon.
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const refreshing =
    manualRefreshing ||
    (productsQuery.isFetching && !productsQuery.isLoading) ||
    (packagesQuery.isFetching && !packagesQuery.isLoading);
  const error = productsQuery.error
    ? productsQuery.error.response?.data?.error || productsQuery.error.message
    : null;
  // Set of WC product ids that are package products — used to show a
  // "Package" chip on the row. Recomputed only when the underlying
  // packages list changes.
  const packageIds = useMemo(
    () =>
      new Set(
        (packagesQuery.data?.items || []).map((p) =>
          Number(p.packageProductId),
        ),
      ),
    [packagesQuery.data],
  );

  // Refresh button: force the BACKEND cache to bust by passing
  // ?refresh=1, then write the fresh response into the React Query
  // cache via setQueryData. (A plain refetch() would skip the
  // ?refresh=1 param and only re-hit the backend's cached copy.)
  const load = async ({ refresh = false } = {}) => {
    if (refresh) setManualRefreshing(true);
    try {
      if (refresh) {
        const fresh = await fetchProducts({ refresh: true });
        queryClient.setQueryData(
          ['products', { tenant: tenantId }],
          fresh,
        );
        await packagesQuery.refetch();
      } else {
        await Promise.all([
          productsQuery.refetch(),
          packagesQuery.refetch(),
        ]);
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setManualRefreshing(false);
    }
  };

  // Open the drawer for a product passed in from another page (e.g. low-stock
  // alerts on the dashboard).
  useEffect(() => {
    const openId = location.state?.openProductId;
    if (openId && items.length) {
      const p = items.find((x) => x.id === openId);
      if (p) {
        setActive(p);
        setDrawerOpen(true);
        // Clear the state so refresh doesn't reopen.
        navigate('/products', { replace: true, state: {} });
      }
    }
  }, [items, location.state, navigate]);

  const openNew = () => {
    setKindPickerOpen(true);
  };
  const openNewWithKind = (kind) => {
    setKindPickerOpen(false);
    setActive(null);
    setDrawerKind(kind);
    setDrawerOpen(true);
  };
  const openEdit = (p) => {
    setActive(p);
    setDrawerKind('single');
    setDrawerOpen(true);
  };

  // Copy a string to the clipboard, falling back to a hidden textarea on
  // browsers / contexts where the async Clipboard API isn't available
  // (older Safari, non-https). Toasts on either path.
  const copyToClipboard = async (text, label) => {
    if (!text) {
      toast.error(`No ${label} available for this product`);
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      toast.success(`${label} copied to clipboard`);
    } catch (e) {
      toast.error(`Couldn't copy ${label}: ${e.message}`);
    }
  };

  const isLowStock = (p) =>
    p.manage_stock &&
    typeof p.stock_quantity === 'number' &&
    p.stock_quantity > 0 &&
    p.stock_quantity <= 5;

  // Out of stock = either Woo's stock_status flag says so, or stock is
  // being managed and the quantity has hit zero. Catches products marked
  // out of stock manually as well as ones depleted through sales.
  const isOutOfStock = (p) =>
    p.stock_status === 'outofstock' ||
    (p.manage_stock &&
      typeof p.stock_quantity === 'number' &&
      p.stock_quantity <= 0);

  const statusCounts = useMemo(() => {
    const c = {
      all: items.length,
      publish: 0,
      draft: 0,
      private: 0,
      pending: 0,
    };
    for (const p of items) {
      if (c[p.status] != null) c[p.status] += 1;
    }
    return c;
  }, [items]);

  const lowStockCount = useMemo(
    () => items.filter(isLowStock).length,
    [items],
  );

  const outOfStockCount = useMemo(
    () => items.filter(isOutOfStock).length,
    [items],
  );

  const statusTabs = useMemo(
    () => [
      { id: 'all', label: 'All', count: statusCounts.all },
      {
        id: 'publish',
        label: 'Published',
        count: statusCounts.publish,
        tone: 'emerald',
      },
      { id: 'draft', label: 'Draft', count: statusCounts.draft },
      { id: 'private', label: 'Private', count: statusCounts.private },
      { id: 'pending', label: 'Pending', count: statusCounts.pending },
    ],
    [statusCounts],
  );

  const filtered = useMemo(() => {
    // Low Stock / Out of Stock act as global "show me everything that
    // needs attention" views — they ignore the status tabs and search box
    // so the manager never misses an item hidden behind another filter.
    if (lowStockOnly) {
      return items.filter(isLowStock);
    }
    if (outOfStockOnly) {
      return items.filter(isOutOfStock);
    }
    let out = items;
    if (statusFilter !== 'all') {
      out = out.filter((p) => p.status === statusFilter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [items, query, statusFilter, lowStockOnly, outOfStockOnly]);

  // Mutation: import baseline costs. On success, invalidate the
  // products + dashboard queries so the new cost data is picked up
  // the next time those views render.
  const migrationMutation = useTenantMutation({
    mutationFn: migrateCostLots,
    invalidate: [['products'], ['dashboard']],
    onSuccess: (r) => {
      toast.success(
        `Imported ${r.imported} baseline stock entr${r.imported === 1 ? 'y' : 'ies'} · skipped ${r.skipped}`,
        { title: 'Cost migration complete' },
      );
    },
    onError: (e) => {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Import failed',
      });
    },
  });
  const migrating = migrationMutation.isPending;
  const runMigration = async () => {
    const ok = await dialog.confirm({
      title: 'Import existing costs?',
      message:
        'Creates a baseline stock entry for every product from its current _wc_cog_cost meta. Safe to run multiple times — already-imported products are skipped.',
      confirmLabel: 'Import',
    });
    if (!ok) return;
    migrationMutation.mutate();
  };

  return (
    <>
      <TopBar
        title="Products"
        subtitle={`${items.length} products · synced live with WordPress`}
        right={
          <>
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name or SKU…"
                className="h-9 w-64 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <button
              onClick={() => load({ refresh: true })}
              aria-label="Refresh from WordPress"
              title="Refresh from WordPress"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
            >
              {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
            </button>
            <button
              onClick={runMigration}
              disabled={migrating}
              title="Import existing WooCommerce cost values as baseline stock entries"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              {migrating ? (
                <Spinner size={13} />
              ) : (
                <Download size={13} />
              )}
              Import existing costs
            </button>
            <button
              onClick={openNew}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
            >
              <Plus size={14} />
              New product
            </button>
          </>
        }
      />

      <ConnectionBanner />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusTabs
          tabs={statusTabs}
          active={statusFilter}
          onChange={setStatusFilter}
          className="!mb-0"
        />
        <button
          onClick={() => {
            setLowStockOnly((v) => !v);
            setOutOfStockOnly(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            lowStockOnly
              ? 'bg-gradient-to-r from-rose-500 to-rose-600 text-white shadow-sm'
              : 'border border-rose-200 bg-rose-50/40 text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-400'
          }`}
        >
          <span>Low stock</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              lowStockOnly
                ? 'bg-white/20 text-white'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
            }`}
          >
            {lowStockCount}
          </span>
        </button>
        <button
          onClick={() => {
            setOutOfStockOnly((v) => !v);
            setLowStockOnly(false);
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            outOfStockOnly
              ? 'bg-gradient-to-r from-rose-500 to-rose-600 text-white shadow-sm'
              : 'border border-rose-200 bg-rose-50/40 text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-400'
          }`}
        >
          <span>Out of stock</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              outOfStockOnly
                ? 'bg-white/20 text-white'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-400'
            }`}
          >
            {outOfStockCount}
          </span>
        </button>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <DataTable
        loading={loading}
        rows={filtered}
        rowLabel={query ? 'matches' : 'products'}
        onRowClick={openEdit}
        emptyState={{
          icon: Package,
          title: query ? `No products match "${query}"` : 'No products yet',
          message: query
            ? 'Try a different search term.'
            : 'Click "New product" to create one.',
        }}
        columns={[
          {
            key: 'name',
            label: 'Product',
            sortable: true,
            accessor: (p) => p.name?.toLowerCase() || '',
            render: (p) => (
              <div className="flex items-center gap-3">
                {p.images?.[0]?.src ? (
                  <img
                    src={resolveAssetUrl(p.images[0].src)}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200/70 dark:ring-slate-700/70"
                  />
                ) : (
                  <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium text-slate-900 dark:text-white">
                      {p.name}
                    </span>
                    {packageIds.has(Number(p.id)) && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-indigo-700 ring-1 ring-indigo-500/30 dark:text-indigo-300"
                        title="Package product — stock auto-managed from components"
                      >
                        <Package size={9} />
                        Package
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {p.categories?.[0]?.name || '—'}
                  </div>
                </div>
              </div>
            ),
          },
          {
            key: 'sku',
            label: 'SKU',
            sortable: true,
            accessor: (p) => (p.sku || '').toLowerCase(),
            cellClassName: 'font-mono text-xs text-slate-500',
            render: (p) => p.sku || '—',
          },
          {
            key: 'status',
            label: 'Status',
            sortable: true,
            accessor: (p) => p.status || '',
            render: (p) => (
              <span
                className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                  p.status === 'publish'
                    ? 'bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400'
                    : 'bg-slate-500/10 text-slate-600 ring-1 ring-slate-500/20 dark:text-slate-400'
                }`}
              >
                {p.status || 'publish'}
              </span>
            ),
          },
          {
            key: 'price',
            label: 'Selling',
            align: 'right',
            sortable: true,
            accessor: (p) => Number(p.price) || 0,
            cellClassName: 'font-semibold text-slate-900 dark:text-white',
            render: (p) => `৳ ${p.price || '—'}`,
          },
          {
            key: 'buying',
            label: 'Buying',
            align: 'right',
            sortable: true,
            // Sort by landed buying price; products with no lot yet sort
            // to the bottom (null is treated as missing).
            accessor: (p) =>
              typeof p.buyingPrice === 'number' ? p.buyingPrice : null,
            render: (p) => {
              if (typeof p.buyingPrice !== 'number') {
                return (
                  <span
                    title="No cost lot recorded yet — add a lot to track buying price."
                    className="text-xs text-slate-400"
                  >
                    —
                  </span>
                );
              }
              const sell = Number(p.price) || 0;
              // Margin chip is shown only when both numbers are real
              // (selling price exists and buying price > 0).
              const margin =
                sell > 0 && p.buyingPrice > 0
                  ? +(((sell - p.buyingPrice) / sell) * 100).toFixed(1)
                  : null;
              const marginTone =
                margin == null
                  ? ''
                  : margin >= 30
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : margin >= 10
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400';
              return (
                <div className="leading-tight">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    ৳ {p.buyingPrice.toFixed(2)}
                  </div>
                  {margin != null && (
                    <div
                      className={`text-[10px] font-semibold ${marginTone}`}
                      title="Gross margin = (Selling − Buying) / Selling"
                    >
                      {margin >= 0 ? '+' : ''}
                      {margin}% margin
                    </div>
                  )}
                </div>
              );
            },
          },
          {
            key: 'stock',
            label: 'Stock',
            align: 'right',
            sortable: true,
            // Sort key: number when managed (out-of-stock → 0), null when
            // unmanaged so those rows sort to the bottom.
            accessor: (p) => {
              if (isOutOfStock(p)) return 0;
              if (p.manage_stock && typeof p.stock_quantity === 'number') {
                return p.stock_quantity;
              }
              return null;
            },
            render: (p) => {
              const outOfStock = isOutOfStock(p);
              const lowStock =
                !outOfStock &&
                typeof p.stock_quantity === 'number' &&
                p.stock_quantity > 0 &&
                p.stock_quantity <= 5;
              if (outOfStock) {
                return (
                  <span className="inline-block rounded-md bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white ring-1 ring-rose-700/40 dark:bg-rose-500 dark:ring-rose-400/40">
                    Out of stock
                  </span>
                );
              }
              if (p.manage_stock) {
                return (
                  <span
                    className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold ${
                      lowStock
                        ? 'bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400'
                        : 'bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400'
                    }`}
                  >
                    {p.stock_quantity ?? 0}
                  </span>
                );
              }
              return <span className="text-xs text-slate-400">—</span>;
            },
          },
          {
            key: 'actions',
            label: 'Actions',
            align: 'right',
            stopRowClick: true,
            render: (p) => (
              <div className="inline-flex items-center gap-1">
                <button
                  onClick={() => copyToClipboard(p.permalink, 'Product link')}
                  disabled={!p.permalink}
                  title={
                    p.permalink
                      ? `Copy storefront URL: ${p.permalink}`
                      : 'No storefront URL set in WordPress'
                  }
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Link2 size={13} />
                </button>
                <button
                  onClick={() =>
                    copyToClipboard(p.images?.[0]?.src || '', 'Image link')
                  }
                  disabled={!p.images?.[0]?.src}
                  title={
                    p.images?.[0]?.src
                      ? `Copy featured image URL: ${p.images[0].src}`
                      : 'No featured image on this product'
                  }
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <ImageIcon size={13} />
                </button>
                <button
                  onClick={() => openEdit(p)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <Pencil size={12} /> Edit
                </button>
              </div>
            ),
          },
        ]}
      />

      <ProductDrawer
        open={drawerOpen}
        product={active}
        kind={drawerKind}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => load({ refresh: true })}
      />

      {kindPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
            onClick={() => setKindPickerOpen(false)}
          />
          <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <div className="text-base font-bold text-slate-900 dark:text-white">
                  Create new product
                </div>
                <div className="text-xs text-slate-500">
                  Pick the product type to start.
                </div>
              </div>
              <button
                onClick={() => setKindPickerOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
              <button
                onClick={() => openNewWithKind('single')}
                className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-900 dark:hover:border-emerald-500/60"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 group-hover:bg-emerald-500/20 dark:text-emerald-300">
                  <Package size={18} />
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Single product
                </div>
                <div className="text-[11px] leading-relaxed text-slate-500">
                  A regular WooCommerce product with its own stock and price.
                </div>
              </button>
              <button
                onClick={() => openNewWithKind('package')}
                className="group flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-indigo-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-900 dark:hover:border-indigo-500/60"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 group-hover:bg-indigo-500/20 dark:text-indigo-300">
                  <Boxes size={18} />
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  Package product
                </div>
                <div className="text-[11px] leading-relaxed text-slate-500">
                  Bundles existing products. Stock auto-computes from
                  components.
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
