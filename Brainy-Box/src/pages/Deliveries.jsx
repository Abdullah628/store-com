import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Phone,
  MapPin,
  FileDown,
  Eye,
  RefreshCw,
  Link2,
  Check,
} from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import clsx from 'clsx';
import {
  fetchAllMerchantOrders,
  merchantOrderPodBlob,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import StatusTabs from '../components/StatusTabs.jsx';
import Pagination, {
  paginate,
  DEFAULT_PAGE_SIZE,
} from '../components/Pagination.jsx';
import { useToast } from '../components/Toast.jsx';
import { thisMonth } from '../utils/dateRange.js';
import { useAuth } from '../hooks/useAuth.jsx';

// Map Pathao's `order_status` strings to colored pills.
const STATUS_STYLES = {
  Delivered:
    'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  'Pickup On Hold':
    'bg-sky-500/10 text-sky-700 ring-1 ring-sky-500/20 dark:text-sky-400',
  'At Delivery Hub':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  'In Transit':
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  Picked:
    'bg-cyan-500/10 text-cyan-700 ring-1 ring-cyan-500/20 dark:text-cyan-400',
  'Pickup Cancel':
    'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
  'Returned To Merchant':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  'Paid Return':
    'bg-purple-500/10 text-purple-700 ring-1 ring-purple-500/20 dark:text-purple-400',
  Exchange:
    'bg-fuchsia-500/10 text-fuchsia-700 ring-1 ring-fuchsia-500/20 dark:text-fuchsia-400',
  Cancelled:
    'bg-rose-500/10 text-rose-700 ring-1 ring-rose-500/20 dark:text-rose-400',
};

const TERMINAL_STATUSES = new Set([
  'Delivered',
  'Returned To Merchant',
  'Paid Return',
  'Pickup Cancel',
  'Exchange',
  'Cancelled',
]);

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

function classifyTab(o) {
  if (o.order_type === 'Reverse Delivery') return 'reverse';
  if (
    o.order_status === 'Returned To Merchant' ||
    o.order_status === 'Paid Return' ||
    o.order_type === 'Return'
  )
    return 'returned';
  if (o.order_status === 'Delivered') return 'delivered';
  if (!TERMINAL_STATUSES.has(o.order_status)) {
    return o.color === 'red' ? 'risky' : 'active';
  }
  return 'other';
}

const TAB_DEFS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'risky', label: 'Active (Risky)', tone: 'rose' },
  { id: 'delivered', label: 'Delivered', tone: 'emerald' },
  { id: 'returned', label: 'Returned', tone: 'amber' },
  { id: 'reverse', label: 'Reverse Delivery' },
];

export default function Deliveries() {
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [range, setRange] = useState(thisMonth);
  const [downloadingPod, setDownloadingPod] = useState(null);
  // stats/cards intentionally removed — operator asked to drop the per-tab
  // OrderStatsCards strip from the Deliveries page.
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const toast = useToast();

  const load = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const r = await fetchAllMerchantOrders({
        fromDate: range.startDate,
        toDate: range.endDate,
      });
      setItems(r?.data || []);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.startDate, range.endDate]);


  const counts = useMemo(() => {
    const c = { all: items.length, active: 0, risky: 0, delivered: 0, returned: 0, reverse: 0 };
    items.forEach((o) => {
      const k = classifyTab(o);
      if (k === 'risky') {
        c.risky += 1;
        c.active += 1; // risky is a subset of active
      } else if (c[k] != null) {
        c[k] += 1;
      }
    });
    return c;
  }, [items]);

  const filtered = useMemo(() => {
    let out = items;
    if (tab !== 'all') {
      out = out.filter((o) => {
        const k = classifyTab(o);
        if (tab === 'active') return k === 'active' || k === 'risky';
        return k === tab;
      });
    }
    const q = query.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (o) =>
          (o.order_consignment_id || '').toLowerCase().includes(q) ||
          (o.merchant_order_id || '').toString().includes(q) ||
          (o.recipient_name || '').toLowerCase().includes(q) ||
          (o.recipient_phone || '').includes(q) ||
          (o.recipient_address || '').toLowerCase().includes(q) ||
          (o.order_status || '').toLowerCase().includes(q),
      );
    }
    return out;
  }, [items, tab, query]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(filtered, page, DEFAULT_PAGE_SIZE),
    [filtered, page],
  );

  useEffect(() => {
    setPage(1);
  }, [query, tab, range.startDate, range.endDate]);

  const downloadPod = async (id) => {
    setDownloadingPod(id);
    try {
      const blob = await merchantOrderPodBlob(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `POD-${id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'POD download failed',
      });
    } finally {
      setDownloadingPod(null);
    }
  };

  const exportCsv = () => {
    if (!filtered.length) return;
    const headers = [
      'Consignment',
      'Order ID',
      'Created',
      'Recipient',
      'Phone',
      'Address',
      'Status',
      'Status Updated',
      'Store',
      'Order Type',
      'COD Amount',
      'Total Fee',
      'Delivery Fee',
      'COD Fee',
      'Discount',
      'Billing',
    ];
    const rows = filtered.map((o) => [
      o.order_consignment_id,
      o.merchant_order_id,
      o.order_created_at,
      o.recipient_name,
      o.recipient_phone,
      o.recipient_address,
      o.order_status,
      o.order_status_updated_at,
      o.store_name,
      o.order_type,
      o.order_amount,
      o.total_fee,
      o.delivery_fee,
      o.cod_fee,
      o.discount,
      o.billing_status,
    ]);
    const csv = [headers, ...rows]
      .map((r) =>
        r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Pathao-Deliveries-${range.startDate}-to-${range.endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs = TAB_DEFS.map((t) => ({ ...t, count: counts[t.id] }));

  return (
    <>
      <TopBar
        title="Deliveries"
        subtitle={
          loading
            ? 'Loading Pathao deliveries…'
            : `${filtered.length}${query || tab !== 'all' ? ' matching' : ''} of ${items.length} deliveries`
        }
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
                placeholder="Consignment, order, recipient, phone…"
                className="h-9 w-72 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
            <button
              onClick={() => load(true)}
              title="Refresh from Pathao"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
            >
              {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
            </button>
            <button
              onClick={exportCsv}
              disabled={!filtered.length || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <FileDown size={13} />
              Export CSV
            </button>
          </>
        }
      />

      <ConnectionBanner />

      <StatusTabs tabs={tabs} active={tab} onChange={setTab} />

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height="h-16" />
          ))}
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
         <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Cons. ID</th>
                <th className="px-4 py-3">Order ID</th>
                <th className="px-4 py-3">Store</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((o) => (
                <tr
                  key={o.order_consignment_id}
                  className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                >
                  <td className="px-4 py-3">
                    <div className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {o.order_consignment_id}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {o.order_type} · {o.item_type}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {o.merchant_order_id}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    {o.store_name}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {o.recipient_name}
                    </div>
                    <div className="mt-0.5 max-w-[280px] truncate text-[11px] text-slate-500" title={o.recipient_address}>
                      <MapPin size={10} className="inline -mt-0.5" /> {o.recipient_address}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      <Phone size={10} className="inline -mt-0.5" /> {o.recipient_phone}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={clsx(
                        'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold',
                        STATUS_STYLES[o.order_status] ||
                          'bg-slate-500/10 text-slate-600 dark:text-slate-400 ring-1 ring-slate-500/20',
                      )}
                    >
                      {o.order_status}
                    </span>
                    {o.order_status_updated_at && (
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        Updated {o.order_status_updated_at.slice(0, 10)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      ৳ {fmt(o.order_amount)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Charge ৳{fmt(o.total_fee)}
                    </div>
                    {o.discount > 0 && (
                      <div className="text-[10px] text-emerald-600">
                        Discount ৳{fmt(o.discount)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={clsx(
                        'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold',
                        o.billing_status === 'Paid'
                          ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400'
                          : 'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
                      )}
                    >
                      {o.billing_status}
                    </span>
                    {o.billing_date && (
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {o.billing_date.slice(0, 10)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => navigate(`/deliveries/${o.order_consignment_id}`)}
                        title="Open delivery details"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Eye size={11} /> View
                      </button>
                      <CopyTrackingLinkButton
                        companyId={tenantId}
                        consignmentId={o.order_consignment_id}
                        phone={o.recipient_phone}
                      />
                      <button
                        onClick={() => downloadPod(o.order_consignment_id)}
                        disabled={
                          downloadingPod === o.order_consignment_id ||
                          o.order_status !== 'Delivered'
                        }
                        title={
                          o.order_status !== 'Delivered'
                            ? 'POD only available for delivered orders'
                            : 'Download proof of delivery (PDF)'
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        {downloadingPod === o.order_consignment_id ? (
                          <Spinner size={11} />
                        ) : (
                          <FileDown size={11} />
                        )}
                        POD
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-sm text-slate-500">
                    No deliveries match the current filters.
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
        label={query || tab !== 'all' ? 'matches' : 'deliveries'}
        onChange={setPage}
      />
    </>
  );
}

// Copy a public tracking link to the clipboard. URL format:
//   https://<host>/<companyId>/track/<consignmentId>?phone=<encoded phone>
// The companyId scopes the public page to a specific tenant so the
// merchant's logo / favicon / title render correctly. Disabled when
// either companyId or consignmentId is missing so we never produce a
// broken link.
function CopyTrackingLinkButton({ companyId, consignmentId, phone }) {
  const [copied, setCopied] = useState(false);
  const onClick = (e) => {
    e.stopPropagation();
    if (!consignmentId || !companyId) return;
    const params = phone ? `?phone=${encodeURIComponent(phone)}` : '';
    const url = `${window.location.origin}/${encodeURIComponent(companyId)}/track/${encodeURIComponent(consignmentId)}${params}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        // eslint-disable-next-line no-alert
        window.prompt('Copy this tracking link:', url);
      });
  };
  const disabled = !consignmentId || !companyId;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={
        disabled
          ? 'Switch into a company first to copy a tracking link'
          : 'Copy public tracking link'
      }
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
    >
      {copied ? (
        <>
          <Check size={11} className="text-emerald-600" /> Copied
        </>
      ) : (
        <>
          <Link2 size={11} /> Track link
        </>
      )}
    </button>
  );
}
