import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Truck, Phone, MapPin, RefreshCw, Zap, FileText, Plus, ShieldCheck, Archive, ArchiveRestore, Upload, X, AlertTriangle, CheckCircle2, Link2, Check } from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import clsx from 'clsx';
import InvoicePrint from '../components/InvoicePrint.jsx';
import ImageLightbox from '../components/ImageLightbox.jsx';
import OrderEditor from '../components/OrderEditor.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  fetchOrders,
  trackConsignment,
  fetchAllMerchantOrders,
  syncPathaoStatuses,
  fetchOrderStatuses,
  lookupCustomersByPhones,
  archiveOrder,
  unarchiveOrder,
  importPathaoCsv,
  resolveAssetUrl,
} from '../api/client.js';
import { CustomerChip } from '../components/CustomerChip.jsx';
import { phoneKey } from '../utils/phone.js';
import TopBar from '../components/TopBar.jsx';
import OrderStatusPicker from '../components/OrderStatusPicker.jsx';
import Skeleton from '../components/Skeleton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import OrderDrawer from '../components/OrderDrawer.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import { thisMonth } from '../utils/dateRange.js';
import { formatDMYTime } from '../utils/datetime.js';
import { useQueryClient } from '@tanstack/react-query';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { resolveCity } from '../utils/bdStates.js';
import { useMeta } from '../hooks/useMeta.js';

const WC_STATUS_STYLES = {
  completed:
    'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-500/20',
  processing:
    'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 ring-1 ring-indigo-500/20',
  'on-hold':
    'bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/20',
  pending:
    'bg-slate-500/10 text-slate-600 dark:text-slate-400 ring-1 ring-slate-500/20',
  cancelled:
    'bg-rose-500/10 text-rose-600 dark:text-rose-400 ring-1 ring-rose-500/20',
  refunded:
    'bg-purple-500/10 text-purple-600 dark:text-purple-400 ring-1 ring-purple-500/20',
};

const PATHAO_STATUS_STYLES = {
  Delivered:
    'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-emerald-500/30',
  In_Transit:
    'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 ring-1 ring-indigo-500/30',
  Pickup:
    'bg-sky-500/10 text-sky-700 dark:text-sky-400 ring-1 ring-sky-500/30',
  At_Sorting_Hub:
    'bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-1 ring-amber-500/30',
  In_Review:
    'bg-slate-500/10 text-slate-700 dark:text-slate-400 ring-1 ring-slate-500/30',
  Pending:
    'bg-slate-500/10 text-slate-700 dark:text-slate-400 ring-1 ring-slate-500/30',
  Returned:
    'bg-purple-500/10 text-purple-700 dark:text-purple-400 ring-1 ring-purple-500/30',
  Cancelled:
    'bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-1 ring-rose-500/30',
};

const meta = (o, key) => o.meta_data?.find((m) => m.key === key)?.value;

// Mirror backend's canonicalPhone() so we can look up customer enrichment
// by the same key.
function canonicalPhone(raw) {
  let n = String(raw || '').replace(/\D+/g, '');
  if (!n) return '';
  if (n.length >= 13 && n.startsWith('880')) n = n.slice(3);
  if (n.length >= 11 && !n.startsWith('0')) n = `0${n}`;
  return n;
}

const productSummary = (o) => {
  const items = o.line_items || [];
  if (items.length === 0) return '—';
  const first = items[0]?.name || 'Item';
  if (items.length === 1) return first;
  return `${first} +${items.length - 1} more`;
};

// Reads the latest value of a `_brainybox_*` meta key (latest = highest meta
// id, since WC accumulates duplicates as we keep stamping audit entries).
function latestMeta(order, key) {
  const matches = (order.meta_data || []).filter((m) => m.key === key);
  if (matches.length === 0) return null;
  return matches.reduce((acc, m) => (m.id > (acc?.id || 0) ? m : acc), null)
    ?.value;
}

// Origin / source-of-traffic for a Woo order. Mirrors the "Origin" column on
// the WP admin order list. WooCommerce 8.5+ stores the components under
// `_wc_order_attribution_*` keys (no single rendered string), so we
// reconstruct the label the way WC's admin does. Falls back to a few
// legacy plugin keys that might already store the rendered string.
const LEGACY_ORIGIN_KEYS = [
  '_wc_order_attribution_origin',
  'wc_order_attribution_origin',
  '_order_origin',
  '_order_source',
  '_origin',
  'origin',
  'order_source',
];
function capFirst(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function readOrigin(order) {
  // 1) Some plugins / older WC versions store a pre-rendered string.
  for (const k of LEGACY_ORIGIN_KEYS) {
    const v = latestMeta(order, k);
    if (v) return String(v);
  }
  // 2) WC 8.5+ Order Attribution — compute from source_type + extras.
  const sourceType = latestMeta(order, '_wc_order_attribution_source_type');
  if (!sourceType) return null;

  const referrer = latestMeta(order, '_wc_order_attribution_referrer');
  const utmSource = latestMeta(order, '_wc_order_attribution_utm_source');
  const utmMedium = latestMeta(order, '_wc_order_attribution_utm_medium');

  switch (String(sourceType).toLowerCase()) {
    case 'typein':
    case 'direct':
      return 'Direct';
    case 'admin':
      return 'Web admin';
    case 'organic':
      return 'Organic search';
    case 'mobile_app':
      return 'Mobile app';
    case 'referral': {
      if (referrer) {
        try {
          return `Referral: ${new URL(referrer).hostname}`;
        } catch {
          return `Referral: ${referrer}`;
        }
      }
      return 'Referral';
    }
    case 'utm': {
      if (utmSource) return `Source: ${capFirst(utmSource)}`;
      if (utmMedium) return `Source: ${capFirst(utmMedium)}`;
      return 'Source';
    }
    case 'unknown':
    case '':
      return 'Unknown';
    default:
      return capFirst(sourceType);
  }
}
function originPrefix(origin) {
  if (!origin) return null;
  const i = origin.indexOf(':');
  return i === -1 ? origin.trim() : origin.slice(0, i).trim();
}
const ORIGIN_TONE = {
  Direct:
    'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400',
  Source:
    'bg-sky-500/10 text-sky-700 ring-sky-500/20 dark:text-sky-400',
  Referral:
    'bg-violet-500/10 text-violet-700 ring-violet-500/20 dark:text-violet-400',
  Organic:
    'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400',
  Admin:
    'bg-amber-500/10 text-amber-700 ring-amber-500/20 dark:text-amber-400',
  Unknown:
    'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
};

export default function Orders() {
  const { user } = useAuth();
  const isManager = ['master', 'owner', 'manager'].includes(user?.role);
  // NOT named `meta` — this file already has a module-scope `meta(o, key)`
  // helper (reads a WC meta_data value off an order) used throughout the
  // row rendering below; shadowing it with the useMeta() result broke every
  // `meta(o, '_pathao_...')` call in the order table ("meta is not a
  // function") the moment this landed.
  const siteMeta = useMeta();
  // 'down' = Woo/WordPress errored out (unreachable right now); 'disconnected'
  // = the store deliberately cut over to standalone mode via the "Disconnect
  // WooCommerce & WordPress" switch in Settings. Either way WordPress isn't
  // a live source right now, so any "From WordPress" label is describing a
  // saved/historical value, not something we could refresh.
  const wooSource = siteMeta?.sources?.woo;
  const wooUnavailable = wooSource === 'down' || wooSource === 'disconnected';
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [view, setView] = useState('active'); // 'active' | 'archived'
  const [archivingId, setArchivingId] = useState(null);
  const [range, setRange] = useState(thisMonth);
  const [drawerState, setDrawerState] = useState({ id: null, tab: 'detail' });
  const [refreshingId, setRefreshingId] = useState(null);
  const [syncResult, setSyncResult] = useState(null);
  const [syncing, setSyncing] = useState(false);
  // Pathao CSV import — hidden file input + result dialog state.
  const csvInputRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState(null);
  const [page, setPage] = useState(1);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const [lightboxSrc, setLightboxSrc] = useState(null);
  const [editorOrder, setEditorOrder] = useState(null); // null | 'new' | order
  const [error, setError] = useState(null);

  // ── Server state via TanStack Query (cached per range+view) ──────
  const ordersQuery = useTenantQuery({
    queryKey: ['orders', range.startDate || 'all', range.endDate || 'all', view],
    queryFn: () =>
      fetchOrders({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
        archive: view,
      }),
  });
  const pathaoQuery = useTenantQuery({
    queryKey: ['orders-pathao', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () =>
      fetchAllMerchantOrders({
        fromDate: range.startDate || undefined,
        toDate: range.endDate || undefined,
      }).catch(() => ({ data: [] })),
  });
  const orderStatusesQuery = useTenantQuery({
    queryKey: ['order-statuses'],
    queryFn: fetchOrderStatuses,
  });

  const items = ordersQuery.data?.items ?? [];
  const loading = ordersQuery.isLoading;
  // Manual ?refresh=1 fetches bypass TanStack Query — track separately
  // so the spinning refresh icon always reflects what's happening.
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const refreshing =
    manualRefreshing ||
    (ordersQuery.isFetching && !ordersQuery.isLoading) ||
    (pathaoQuery.isFetching && !pathaoQuery.isLoading);
  const orderStatuses = orderStatusesQuery.data?.items ?? [];
  const pathaoMap = useMemo(() => {
    const map = {};
    for (const p of pathaoQuery.data?.data || []) {
      if (p.merchant_order_id) map[String(p.merchant_order_id)] = p;
    }
    return map;
  }, [pathaoQuery.data]);

  // Customer enrichment — fired as a side effect after orders land,
  // not cached via query (depends on the phones present in the
  // current orders list which can drift). Best-effort.
  const [customerMap, setCustomerMap] = useState({});
  useEffect(() => {
    if (items.length === 0) return;
    const phones = Array.from(
      new Set(items.map((o) => o.billing?.phone).filter(Boolean)),
    );
    if (phones.length === 0) return;
    lookupCustomersByPhones(phones)
      .then((r) => setCustomerMap(r.byPhone || {}))
      .catch(() => {});
  }, [items]);

  const reloadOrderStatuses = () => orderStatusesQuery.refetch();

  // Override map: consignmentId → live status fetched on demand. Lets us show
  // the freshest Pathao status without mutating the order list itself.
  const [liveStatuses, setLiveStatuses] = useState({});

  const refreshShipment = async (orderId, consignmentId) => {
    if (!consignmentId) return;
    setRefreshingId(orderId);
    try {
      const info = await trackConsignment(consignmentId);
      const status =
        info?.order_status_slug ||
        info?.order_status ||
        info?.status ||
        null;
      if (status) {
        setLiveStatuses((m) => ({ ...m, [consignmentId]: status }));
      }
    } catch (e) {
      console.warn('[track] failed', e.message);
    } finally {
      setRefreshingId(null);
    }
  };

  // Refresh: force-busts the backend cache by hard-fetching with
  // ?refresh=1 and writing into the TanStack Query cache so the page
  // updates in place.
  const queryClient = useQueryClient();
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;
  const load = async ({ refresh = false } = {}) => {
    setError(null);
    if (refresh) setManualRefreshing(true);
    try {
      if (refresh) {
        const fresh = await fetchOrders({
          startDate: range.startDate || undefined,
          endDate: range.endDate || undefined,
          archive: view,
          refresh: true,
        });
        queryClient.setQueryData(
          [
            'orders',
            range.startDate || 'all',
            range.endDate || 'all',
            view,
            { tenant: tenantId },
          ],
          fresh,
        );
        await pathaoQuery.refetch();
      } else {
        await Promise.all([ordersQuery.refetch(), pathaoQuery.refetch()]);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setManualRefreshing(false);
    }
  };

  // Silent auto-refresh every 60s while the tab is visible. Bypasses the
  // backend cache (`refresh: true`) so newly-placed orders surface without
  // a manual click. Skips entirely when the tab is hidden so background
  // tabs don't hammer Woo / Pathao.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible' && !loading) {
        load({ refresh: true });
      }
    };
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.startDate, range.endDate, loading]);

  // Pathao→WC status sync is NOT auto-fired on page load/range change
  // anymore — it only runs when the operator clicks Refresh (see
  // RefreshButton's onClick below, which calls triggerSync() alongside
  // load({ refresh: true })). Calling Pathao's live API on every page
  // visit was unnecessary load and risked rate-limiting; a 5-minute
  // background cron on the backend covers staleness in between.
  const triggerSync = () => {
    setSyncing(true);
    syncPathaoStatuses({
      fromDate: range.startDate || undefined,
      toDate: range.endDate || undefined,
    })
      .then((out) => {
        setSyncResult(out);
        if (out?.succeeded > 0) load({ refresh: true });
      })
      .finally(() => setSyncing(false));
  };

  // CSV import — used to backfill order statuses for orders older than
  // Pathao's API window (~3-4 months). Operator exports the "archived
  // orders" CSV from merchant.pathao.com and uploads it here; the
  // backend matches each row to a WC order by merchant_order_id,
  // updates the WC status and writes the consignment/fee meta.
  const handleCsvSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset so the same file can be re-selected
    if (!file) return;
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      const summary = await importPathaoCsv(file);
      setImportResult(summary);
      // Refresh orders so the newly-updated statuses + tracking IDs
      // appear immediately on the page.
      load({ refresh: true });
    } catch (err) {
      setImportError(err.response?.data?.error || err.message);
    } finally {
      setImporting(false);
    }
  };

  // Live-refresh for WP-sent orders: any order with a consignment ID
  // discovered from WP meta but NOT in the merchant-API map gets a live
  // Pathao status lookup so the badge shows the real current state
  // instead of whatever WP wrote at send time (usually "Pending"). We
  // throttle to 4 in flight and skip IDs we've already resolved so this
  // never thunders the API even with hundreds of WP-sent orders on the
  // page.
  useEffect(() => {
    if (loading) return;
    if (!items.length) return;
    const toFetch = [];
    for (const o of items) {
      const cid = o._pathao?.consignmentId;
      if (!cid) continue;
      // Already covered by the merchant-API join? Skip — pathaoMap has
      // the freshest status already.
      if (pathaoMap[String(o.id)]) continue;
      // Already resolved this session? Skip.
      if (liveStatuses[cid] !== undefined) continue;
      toFetch.push({ orderId: o.id, consignmentId: cid });
    }
    if (!toFetch.length) return;
    let cancelled = false;
    let inFlight = 0;
    const MAX_PARALLEL = 4;
    const queue = [...toFetch];
    const next = () => {
      if (cancelled) return;
      while (inFlight < MAX_PARALLEL && queue.length) {
        const { consignmentId } = queue.shift();
        inFlight += 1;
        trackConsignment(consignmentId)
          .then((info) => {
            if (cancelled) return;
            const status =
              info?.order_status_slug ||
              info?.order_status ||
              info?.status ||
              null;
            // Stamp even nulls so we don't re-fetch the same dead ID
            // every render — null = "already tried, no live data".
            setLiveStatuses((m) => ({ ...m, [consignmentId]: status }));
          })
          .catch(() => {
            if (!cancelled)
              setLiveStatuses((m) => ({ ...m, [consignmentId]: null }));
          })
          .finally(() => {
            inFlight -= 1;
            next();
          });
      }
    };
    next();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, pathaoMap, loading]);

  // Archive / unarchive — soft delete. Optimistic: drop the row from
  // every cached ['orders', ...] variant (every date range + view combo)
  // the moment the operator clicks, so the row disappears from the
  // current view instantly. The backend write + a full cache
  // invalidation run in the background so the OTHER view (the
  // destination — archived after archive, active after unarchive) also
  // refetches and shows the moved order when the operator switches
  // tabs. Without that invalidation the destination tab's cache would
  // stay stale (staleTime: Infinity) and never show the moved row.
  const toggleArchive = async (orderId, currentlyArchived) => {
    queryClient.setQueriesData({ queryKey: ['orders'] }, (old) => {
      if (!old?.items) return old;
      const items = old.items.filter((o) => o.id !== orderId);
      if (items.length === old.items.length) return old;
      return { ...old, items, count: items.length };
    });
    setArchivingId(orderId);
    try {
      if (currentlyArchived) await unarchiveOrder(orderId);
      else await archiveOrder(orderId);
      // Invalidate every cached variant so both Active and Archived
      // refetch. The current view refetches immediately (active
      // subscriber); the other view refetches the next time the
      // operator switches to it.
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    } catch (e) {
      // Roll back by invalidating — server has the truth (write
      // failed → order is still where it was).
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      // eslint-disable-next-line no-alert
      alert(e.response?.data?.error || e.message);
    } finally {
      setArchivingId(null);
    }
  };

  // Open drawer when navigated from elsewhere (e.g. command palette).
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const orderId = location.state?.openOrderId;
    if (orderId) {
      setDrawerState({ id: orderId, tab: 'detail' });
      navigate('/orders', { replace: true, state: {} });
    }
  }, [location.state, navigate]);

  // Deep link from outside the app (e.g. the internal "new order" email's
  // "View order in portal" button lands on /orders?open=<id>). Open that
  // order's drawer once, then strip the param so a refresh doesn't reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId) return;
    setDrawerState({ id: Number(openId) || openId, tab: 'detail' });
    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
    // Run once on mount — the link param is only meaningful on initial load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusCounts = useMemo(() => {
    const counts = {
      all: items.length,
      completed: 0,
      processing: 0,
      'on-hold': 0,
      pending: 0,
      cancelled: 0,
      refunded: 0,
      failed: 0,
    };
    for (const o of items) {
      if (counts[o.status] != null) counts[o.status] += 1;
    }
    return counts;
  }, [items]);

  const statusTabs = useMemo(
    () => [
      { id: 'all', label: 'All', count: statusCounts.all },
      {
        id: 'completed',
        label: 'Completed',
        count: statusCounts.completed,
        tone: 'emerald',
      },
      {
        id: 'processing',
        label: 'Processing',
        count: statusCounts.processing,
      },
      { id: 'on-hold', label: 'On Hold', count: statusCounts['on-hold'], tone: 'amber' },
      { id: 'pending', label: 'Pending', count: statusCounts.pending },
      { id: 'cancelled', label: 'Cancelled', count: statusCounts.cancelled, tone: 'rose' },
      { id: 'refunded', label: 'Refunded', count: statusCounts.refunded, tone: 'rose' },
    ],
    [statusCounts],
  );

  const filtered = useMemo(() => {
    let out = items;
    if (statusFilter !== 'all') out = out.filter((o) => o.status === statusFilter);
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (o) =>
          String(o.number || o.id).includes(q) ||
          `${o.billing?.first_name} ${o.billing?.last_name}`
            .toLowerCase()
            .includes(q) ||
          (o.billing?.phone || '').includes(q) ||
          (o.billing?.email || '').toLowerCase().includes(q) ||
          productSummary(o).toLowerCase().includes(q),
      );
    }
    return out;
  }, [items, query, statusFilter]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(filtered, page, DEFAULT_PAGE_SIZE),
    [filtered, page],
  );

  // Reset to page 1 when filters change.
  useEffect(() => {
    setPage(1);
  }, [query, statusFilter, range.startDate, range.endDate]);

  return (
    <>
      <TopBar
        title="Orders"
        subtitle={`${filtered.length} of ${items.length} shown`}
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
                placeholder="Order, customer, email, phone, product…"
                className="h-9 w-72 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
            <button
              onClick={triggerSync}
              disabled={syncing}
              title="Sync WooCommerce statuses with Pathao delivery statuses"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              {syncing ? <Spinner size={13} /> : <Zap size={13} />}
              Sync statuses
            </button>
            {isManager && (
              <>
                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={handleCsvSelected}
                />
                <button
                  onClick={() => csvInputRef.current?.click()}
                  disabled={importing}
                  title="Import Pathao archived-orders CSV (for orders older than Pathao API's 3-month window)"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
                >
                  {importing ? <Spinner size={13} /> : <Upload size={13} />}
                  Import CSV
                </button>
              </>
            )}
            <RefreshButton
              onClick={() => load({ refresh: true })}
              spinning={refreshing}
            />
            {/* Active / Archive view toggle — segmented control. When
                "Archive" is active the new-order button is hidden since
                you can't create an archived order directly. */}
            <div className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white/70 p-0.5 backdrop-blur dark:border-slate-700 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setView('active')}
                className={clsx(
                  'inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition',
                  view === 'active'
                    ? 'bg-emerald-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
                title="Show active orders"
              >
                Active
              </button>
              <button
                type="button"
                onClick={() => setView('archived')}
                className={clsx(
                  'inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition',
                  view === 'archived'
                    ? 'bg-slate-700 text-white shadow-sm dark:bg-slate-200 dark:text-slate-900'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white',
                )}
                title="Show archived (soft-deleted) orders"
              >
                <Archive size={11} />
                Archive
              </button>
            </div>
            {isManager && view === 'active' && (
              <button
                onClick={() => setEditorOrder('new')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-md shadow-emerald-500/30"
              >
                <Plus size={13} />
                New order
              </button>
            )}
          </>
        }
      />

      <ConnectionBanner />

      {syncResult && (syncResult.succeeded > 0 || syncResult.failed > 0) && (
        <div className="mb-3 inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-1.5 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-400">
          <Zap size={12} />
          <span>
            Synced <strong>{syncResult.succeeded}</strong> WC{' '}
            {syncResult.succeeded === 1 ? 'status' : 'statuses'} from Pathao
            {syncResult.alreadyMatched > 0 &&
              ` · ${syncResult.alreadyMatched} already matched`}
            {syncResult.failed > 0 && (
              <span className="text-rose-600"> · {syncResult.failed} failed</span>
            )}
          </span>
        </div>
      )}

      <StatusTabs
        tabs={statusTabs}
        active={statusFilter}
        onChange={setStatusFilter}
      />


      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height="h-14" />
          ))}
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
         <div className="overflow-x-auto">
          <table className="w-full min-w-[1240px] text-sm">
            <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">City</th>
                <th className="px-4 py-3">Origin</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Portal Status</th>
                <th className="px-4 py-3">Delivery Status</th>
                <th className="px-4 py-3 text-right">Pathao Fee</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Buying Price</th>
                <th className="px-4 py-3 text-right">Profit</th>
                <th className="px-4 py-3 text-right">Margin</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((o) => {
                // Resolution priority for Pathao tracking on each row:
                //   1. Live Pathao merchant API record (joined by
                //      merchant_order_id) — most current.
                //   2. Per-row live `trackConsignment` result triggered
                //      by the refresh button.
                //   3. Server-side `_pathao` enrichment (covers orders
                //      sent directly from WordPress via any plugin —
                //      backend auto-detects the meta key).
                //   4. Legacy direct meta read as a final fallback for
                //      any cached payload pre-dating the enrichment.
                const pathaoRec = pathaoMap[String(o.id)];
                const enriched = o._pathao || null;
                const consignmentId =
                  pathaoRec?.order_consignment_id ||
                  enriched?.consignmentId ||
                  meta(o, '_pathao_consignment_id');
                const savedStatus =
                  pathaoRec?.order_status ||
                  enriched?.status ||
                  meta(o, '_pathao_status');
                const liveStatus = consignmentId
                  ? liveStatuses[consignmentId]
                  : null;
                const pathaoStatus = liveStatus || savedStatus;
                const deliveryFee =
                  pathaoRec?.delivery_fee ??
                  enriched?.deliveryFee ??
                  meta(o, '_pathao_delivery_fee');
                const hasShipment = !!consignmentId;
                // If we have a consignment ID but no readable status,
                // still treat it as shipped — render a generic "Sent"
                // pill so the operator knows the order has left, and
                // hide the duplicate "Send to Pathao" button.
                const showPathao = hasShipment;
                const isRefreshing = refreshingId === o.id;
                const cityLabel = resolveCity(o);

                return (
                  <tr
                    key={o.id}
                    onClick={() =>
                      setDrawerState({ id: o.id, tab: 'detail' })
                    }
                    className="cursor-pointer border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                      <div className="flex items-center gap-1.5">
                        <span>#{o.number || o.id}</span>
                        {hasShipment && (
                          <Truck
                            size={12}
                            className="text-emerald-500"
                            aria-label="Pathao shipment created"
                          />
                        )}
                        {(() => {
                          const createdViaPortal =
                            latestMeta(o, '_brainybox_created_via_portal') === '1';
                          const editedBy = latestMeta(o, '_brainybox_last_edited_by_email');
                          if (createdViaPortal) {
                            return (
                              <span
                                title="Created from BrainyBox portal"
                                className="inline-flex items-center gap-0.5 rounded bg-violet-500/10 px-1 py-0.5 text-[9px] font-bold text-violet-700 ring-1 ring-violet-500/30 dark:text-violet-300"
                              >
                                <ShieldCheck size={9} /> Portal
                              </span>
                            );
                          }
                          if (editedBy) {
                            return (
                              <span
                                title={`Edited by ${editedBy}`}
                                className="inline-flex items-center gap-0.5 rounded bg-sky-500/10 px-1 py-0.5 text-[9px] font-bold text-sky-700 ring-1 ring-sky-500/30 dark:text-sky-300"
                              >
                                <ShieldCheck size={9} /> Edited
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>
                      {hasShipment && (
                        <div className="mt-0.5 text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                          {consignmentId}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDMYTime(o.date_created)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-slate-900 dark:text-white">
                          {o.billing?.first_name} {o.billing?.last_name}
                        </span>
                        <CustomerChip
                          customer={customerMap[phoneKey(o.billing?.phone)]}
                          onClick={(e) => {
                            e?.stopPropagation();
                            const c =
                              customerMap[phoneKey(o.billing?.phone)];
                            if (c?.id)
                              navigate('/customers', { state: { openCustomerId: c.id } });
                          }}
                        />
                      </div>
                      {o.billing?.phone && (
                        <div className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] text-slate-500">
                          <Phone size={10} /> {o.billing.phone}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {cityLabel ? (
                        <div
                          className="inline-flex items-center gap-1 rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-300"
                          title={
                            o.billing?.address_1
                              ? `${o.billing.address_1}, ${o.billing?.state || ''} ${o.billing?.postcode || ''}`
                              : ''
                          }
                        >
                          <MapPin size={10} />
                          {cityLabel}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {(() => {
                        const origin = readOrigin(o);
                        if (origin) {
                          const tone =
                            ORIGIN_TONE[originPrefix(origin)] ||
                            ORIGIN_TONE.Unknown;
                          return (
                            <span
                              className={clsx(
                                'inline-block max-w-[180px] truncate rounded-md px-2 py-0.5 text-[11px] font-medium ring-1',
                                tone,
                              )}
                              title={origin}
                            >
                              {origin}
                            </span>
                          );
                        }
                        // No recognized origin meta. Surface any keys that
                        // *look* like attribution/source/origin via tooltip
                        // so we can identify a custom plugin's key without
                        // a debug roundtrip.
                        const hints = (o.meta_data || [])
                          .filter((m) =>
                            /origin|source|attribut|referrer|utm/i.test(m.key),
                          )
                          .slice(0, 6)
                          .map((m) => `${m.key}=${m.value}`)
                          .join('\n');
                        return (
                          <span
                            className="text-xs text-slate-400"
                            title={
                              hints
                                ? `No standard origin meta found. Possible keys on this order:\n${hints}`
                                : 'No origin meta on this order'
                            }
                          >
                            —
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <ProductThumbStack
                          items={o.line_items}
                          onPick={setLightboxSrc}
                        />
                        <div
                          className="max-w-[180px] truncate"
                          title={productSummary(o)}
                        >
                          {productSummary(o)}
                        </div>
                      </div>
                    </td>
                    <td
                      className="px-4 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <OrderStatusPicker
                        order={o}
                        statuses={orderStatuses}
                        onChanged={() => load({ refresh: true })}
                        onStatusesChanged={reloadOrderStatuses}
                      />
                    </td>
                    <td className="px-4 py-3">
                      {showPathao ? (
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1">
                            <span
                              className={clsx(
                                'inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold',
                                (pathaoStatus &&
                                  PATHAO_STATUS_STYLES[pathaoStatus]) ||
                                  PATHAO_STATUS_STYLES.In_Review,
                              )}
                            >
                              <Truck size={10} />
                              {pathaoStatus
                                ? pathaoStatus.replace(/_/g, ' ')
                                : 'Sent'}
                            </span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                refreshShipment(o.id, consignmentId);
                              }}
                              disabled={isRefreshing}
                              title="Refresh from Pathao"
                              className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-300"
                            >
                              {isRefreshing ? (
                                <Spinner size={10} />
                              ) : (
                                <RefreshCw size={10} />
                              )}
                            </button>
                          </div>
                          <span
                            className="text-[10px] text-slate-400"
                            title={
                              liveStatus
                                ? 'Status fetched live from Pathao just now'
                                : enriched?.source === 'wp-meta'
                                  ? wooUnavailable
                                    ? `Pathao API has no record for this order. Showing the consignment + status WordPress saved at ship time — WordPress is currently ${wooSource === 'disconnected' ? 'disconnected (standalone mode)' : 'unreachable'}, so this can't be refreshed right now.`
                                    : 'Pathao API has no record for this order (usually because it is older than ~3 months). Showing the consignment + status that WordPress saved at ship time.'
                                  : 'Showing the last status the portal recorded for this shipment'
                            }
                          >
                            {liveStatus
                              ? 'Pathao · live'
                              : enriched?.source === 'wp-meta'
                                ? wooUnavailable
                                  ? 'From WordPress (saved · disconnected)'
                                  : 'From WordPress'
                                : 'Pathao · saved'}
                          </span>
                        </div>
                      ) : (
                        <span
                          className={clsx(
                            'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize',
                            WC_STATUS_STYLES[o.status] || WC_STATUS_STYLES.pending,
                          )}
                        >
                          {o.status.replace('-', ' ')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {hasShipment && deliveryFee ? (
                        <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                          ৳ {deliveryFee}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                      ৳ {new Intl.NumberFormat().format(parseFloat(o.total) || 0)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-500 dark:text-slate-400">
                      {o._profit ? (
                        `৳ ${new Intl.NumberFormat().format(o._profit.cost)}`
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td
                      className={clsx(
                        'px-4 py-3 text-right text-xs font-semibold',
                        !o._profit
                          ? 'text-slate-400'
                          : o._profit.profit >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400',
                      )}
                    >
                      {o._profit ? (
                        `৳ ${new Intl.NumberFormat().format(o._profit.profit)}`
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      className={clsx(
                        'px-4 py-3 text-right text-xs font-medium',
                        !o._profit || o._profit.marginPct == null
                          ? 'text-slate-400'
                          : o._profit.marginPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400',
                      )}
                    >
                      {o._profit && o._profit.marginPct != null
                        ? `${o._profit.marginPct}%`
                        : '—'}
                    </td>
                    <td
                      className="px-4 py-3 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setInvoiceOrder(o)}
                          title="Invoice"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <FileText size={11} />
                          Invoice
                        </button>
                        {hasShipment && consignmentId && (
                          <CopyTrackingLinkButton
                            companyId={tenantId}
                            consignmentId={consignmentId}
                            phone={o.billing?.phone}
                          />
                        )}
                        {!hasShipment &&
                          view === 'active' &&
                          // Hide for terminal-state orders. A completed
                          // order is already delivered; cancelled /
                          // refunded / failed orders shouldn't be shipped
                          // at all. Showing the button on these would
                          // invite a destructive click.
                          o.status !== 'completed' &&
                          o.status !== 'cancelled' &&
                          o.status !== 'refunded' &&
                          o.status !== 'failed' && (
                            <ShipMenuButton
                              company={company}
                              navigate={navigate}
                              onPick={(courier) =>
                                setDrawerState({ id: o.id, tab: 'ship', courier })
                              }
                            />
                          )}
                        {/* Archive / Unarchive — icon-only to save horizontal
                            space. Title attr gives the full label on hover. */}
                        {isManager && (
                          <button
                            onClick={() =>
                              toggleArchive(o.id, view === 'archived')
                            }
                            disabled={archivingId === o.id}
                            title={
                              view === 'archived'
                                ? 'Unarchive this order'
                                : 'Archive this order (soft delete)'
                            }
                            className={clsx(
                              'inline-flex h-7 w-7 items-center justify-center rounded-lg border transition disabled:opacity-50',
                              view === 'archived'
                                ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:text-emerald-300 dark:hover:bg-emerald-950/30'
                                : 'border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400',
                            )}
                          >
                            {archivingId === o.id ? (
                              <Spinner size={11} />
                            ) : view === 'archived' ? (
                              <ArchiveRestore size={12} />
                            ) : (
                              <Archive size={12} />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={14}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    {view === 'archived'
                      ? 'No archived orders in the current range.'
                      : 'No orders match the current filters.'}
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
        totalPages={totalPages}
        totalCount={filtered.length}
        label={query || statusFilter !== 'all' ? 'matches' : 'orders'}
        onChange={setPage}
      />

      <OrderDrawer
        open={drawerState.id != null}
        orderId={drawerState.id}
        initialTab={drawerState.tab}
        initialCourier={drawerState.courier}
        pathaoOrder={
          drawerState.id ? pathaoMap[String(drawerState.id)] : null
        }
        company={company}
        onClose={() => setDrawerState({ id: null, tab: 'detail' })}
        onChanged={load}
        onOpenInvoice={(o) => setInvoiceOrder(o)}
        onZoomImage={(src) => setLightboxSrc(src)}
        onEditOrder={
          isManager
            ? (o) => {
                setDrawerState({ id: null, tab: 'detail' });
                setEditorOrder(o);
              }
            : undefined
        }
      />

      {invoiceOrder && (
        <InvoicePrint
          order={invoiceOrder}
          onClose={() => setInvoiceOrder(null)}
        />
      )}

      <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />

      {editorOrder && (
        <OrderEditor
          order={editorOrder === 'new' ? null : editorOrder}
          onClose={() => setEditorOrder(null)}
          onSaved={() => {
            setEditorOrder(null);
            load({ refresh: true });
          }}
        />
      )}

      {/* Pathao CSV import — result / error dialog. Opens automatically
          when the upload finishes. Shows how many rows matched, how
          many WC statuses were updated, and any unmatched merchant IDs
          so the operator can investigate. */}
      {(importResult || importError) && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-6"
          onClick={() => {
            setImportResult(null);
            setImportError(null);
          }}
        >
          <div
            className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {importError ? 'CSV import failed' : 'Pathao CSV import'}
              </h2>
              <button
                onClick={() => {
                  setImportResult(null);
                  setImportError(null);
                }}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>

            {importError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <div>{importError}</div>
              </div>
            )}

            {importResult && (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <CheckCircle2 size={16} />
                  <div>
                    Updated <strong>{importResult.updated}</strong>{' '}
                    {importResult.updated === 1 ? 'order' : 'orders'} from{' '}
                    {importResult.matched} matched
                    {importResult.alreadyInSync > 0 &&
                      ` · ${importResult.alreadyInSync} already in sync`}
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <Stat label="Total rows in CSV" value={importResult.totalRows} />
                  <Stat label="Unique orders" value={importResult.uniqueOrders} />
                  <Stat label="Matched to WC" value={importResult.matched} />
                  <Stat
                    label="WC status updated"
                    value={importResult.updated}
                    tone="emerald"
                  />
                  <Stat
                    label="Already in sync"
                    value={importResult.alreadyInSync}
                  />
                  <Stat
                    label="Unmatched"
                    value={importResult.unmatched}
                    tone={importResult.unmatched > 0 ? 'amber' : null}
                  />
                  <Stat
                    label="Reverse-logistics rows skipped"
                    value={importResult.skippedReverseLogistics}
                  />
                  <Stat
                    label="No merchant id (skipped)"
                    value={importResult.skippedNoMerchantId}
                  />
                  <Stat
                    label="Failed"
                    value={importResult.failed}
                    tone={importResult.failed > 0 ? 'rose' : null}
                  />
                </dl>

                {importResult.unmatchedSample?.length > 0 && (
                  <details className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/30">
                    <summary className="cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                      {importResult.unmatched} unmatched merchant ids (showing first{' '}
                      {importResult.unmatchedSample.length})
                    </summary>
                    <p className="mt-2 text-amber-700 dark:text-amber-300/80">
                      These IDs exist in the CSV but no matching WC order was
                      found. The order may have been deleted from WC, or the
                      merchant_order_id was assigned outside the portal.
                    </p>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-amber-700 dark:text-amber-300">
                      {importResult.unmatchedSample.join(', ')}
                    </pre>
                  </details>
                )}

                {importResult.failures?.length > 0 && (
                  <details className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 text-xs dark:border-rose-900/60 dark:bg-rose-950/30">
                    <summary className="cursor-pointer font-semibold text-rose-800 dark:text-rose-300">
                      {importResult.failed} failed updates (showing first{' '}
                      {importResult.failures.length})
                    </summary>
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-rose-700 dark:text-rose-300">
                      {JSON.stringify(importResult.failures, null, 2)}
                    </pre>
                  </details>
                )}

                <p className="text-[11px] text-slate-500">
                  The Orders list has been refreshed automatically. Tracking
                  IDs + Pathao statuses + delivery fees are now visible on
                  every matched order — even for orders older than the
                  Pathao API's 3-month window.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, tone }) {
  const toneCls =
    tone === 'emerald'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'rose'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-slate-900 dark:text-white';
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className={`mt-0.5 text-base font-bold ${toneCls}`}>{value}</div>
    </div>
  );
}

// Copy a public tracking link to the clipboard. URL format:
//   https://<host>/<companyId>/track/<consignmentId>?phone=<encoded phone>
// The companyId scopes the public page to a specific tenant so the
// merchant's logo / favicon / title render correctly (multi-tenant
// SaaS — without the prefix, customers across all merchants would see
// generic branding). The phone is appended so the customer doesn't
// have to type it — Pathao requires it as proof-of-ownership.
//
// Disabled when companyId is missing (master logged out of a tenant)
// so we never produce a link that the customer-facing page would
// reject as "merchant could not be identified".
function CopyTrackingLinkButton({ companyId, consignmentId, phone }) {
  const [copied, setCopied] = useState(false);
  const onClick = (e) => {
    e.stopPropagation();
    if (!companyId) return;
    const params = phone ? `?phone=${encodeURIComponent(phone)}` : '';
    const url = `${window.location.origin}/${encodeURIComponent(companyId)}/track/${encodeURIComponent(consignmentId)}${params}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        // Fall back to a prompt so the operator can still grab the
        // URL when the page isn't served from a secure origin (the
        // clipboard API rejects in those cases).
        // eslint-disable-next-line no-alert
        window.prompt('Copy this tracking link:', url);
      });
  };
  return (
    <button
      onClick={onClick}
      disabled={!companyId}
      title={
        companyId
          ? 'Copy public tracking link'
          : 'Switch into a company first to copy a tracking link'
      }
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      {copied ? (
        <>
          <Check size={11} className="text-emerald-600" />
          Copied
        </>
      ) : (
        <>
          <Link2 size={11} />
          Track link
        </>
      )}
    </button>
  );
}

// Row-level "Send to courier" action — three distinct states:
//   · Both Pathao + Steadfast configured → generic "Send to delivery"
//     button that opens a small picker menu (Pathao / Steadfast).
//   · Exactly one configured → a courier-specific button ("Send to
//     Pathao" / "Send to Steadfast") that opens the drawer directly on
//     that courier, no menu needed.
//   · Neither configured → no ship button at all; instead a warning with
//     a direct link into Settings so the operator can set one up.
function ShipMenuButton({ company, onPick, navigate }) {
  const [open, setOpen] = useState(false);
  const pathaoReady = company?.pathaoClientIdSet && company?.pathaoClientSecretSet;
  const steadfastReady = company?.steadfastApiKeySet && company?.steadfastSecretKeySet;
  const options = [
    pathaoReady && { value: 'pathao', label: 'Pathao' },
    steadfastReady && { value: 'steadfast', label: 'Steadfast' },
  ].filter(Boolean);

  if (options.length === 0) {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          navigate('/settings');
        }}
        title="No delivery courier configured — click to set one up"
        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60"
      >
        <AlertTriangle size={11} />
        Set up delivery
      </button>
    );
  }

  if (options.length === 1) {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          onPick(options[0].value);
        }}
        className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
      >
        <Truck size={11} />
        Send to {options[0].label}
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
      >
        <Truck size={11} />
        Send to delivery
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-10"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />
          <div className="absolute right-0 top-full z-20 mt-1 w-36 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {options.map((opt) => (
              <button
                key={opt.value}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onPick(opt.value);
                }}
                className="block w-full px-3 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Stack of up to 3 product thumbnails for the orders table cell.
function ProductThumbStack({ items = [], onPick }) {
  const withImages = items.filter((i) => i.image?.src).slice(0, 3);
  if (withImages.length === 0) {
    return (
      <div className="h-7 w-7 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
    );
  }
  const handle = (e, src) => {
    e.stopPropagation();
    onPick?.(src);
  };
  if (withImages.length === 1) {
    return (
      <img
        src={resolveAssetUrl(withImages[0].image.src)}
        alt=""
        onClick={(e) => handle(e, resolveAssetUrl(withImages[0].image.src))}
        className="h-7 w-7 shrink-0 cursor-zoom-in rounded-md object-cover ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70"
      />
    );
  }
  return (
    <div className="flex shrink-0 -space-x-2">
      {withImages.map((i, idx) => (
        <img
          key={idx}
          src={resolveAssetUrl(i.image.src)}
          alt=""
          onClick={(e) => handle(e, resolveAssetUrl(i.image.src))}
          className="h-7 w-7 cursor-zoom-in rounded-md object-cover ring-2 ring-white transition hover:z-10 hover:ring-emerald-400 dark:ring-slate-950"
        />
      ))}
    </div>
  );
}
