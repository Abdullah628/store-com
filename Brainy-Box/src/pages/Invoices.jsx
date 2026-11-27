import { useEffect, useMemo, useState } from 'react';
import {
  Wallet,
  HandCoins,
  CircleDollarSign,
  Receipt,
  FileDown,
  Search,
} from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import clsx from 'clsx';
import {
  fetchInvoiceStats,
  fetchAllInvoices,
  invoicePdfBlob,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Skeleton from '../components/Skeleton.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Pagination, { paginate, DEFAULT_PAGE_SIZE } from '../components/Pagination.jsx';
import { useToast } from '../components/Toast.jsx';
import { thisMonth } from '../utils/dateRange.js';

const STATUS_STYLES = {
  paid: 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-400',
  processing:
    'bg-indigo-500/10 text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400',
  pending:
    'bg-amber-500/10 text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-400',
  cancelled:
    'bg-rose-500/10 text-rose-700 ring-1 ring-rose-500/20 dark:text-rose-400',
};

const fmtMoney = (n) =>
  new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n ?? 0);

function StatCard({ icon: Icon, label, value, accent }) {
  const accents = {
    emerald: 'from-emerald-500/30 text-emerald-500 ring-emerald-500/20',
    sky: 'from-sky-500/30 text-sky-500 ring-sky-500/20',
    indigo: 'from-indigo-500/30 text-indigo-500 ring-indigo-500/20',
    amber: 'from-amber-500/30 text-amber-500 ring-amber-500/20',
  };
  const a = accents[accent];
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-5 shadow-sm">
      <div
        className={clsx(
          'pointer-events-none absolute -top-12 -right-12 h-32 w-32 rounded-full bg-gradient-to-br opacity-50 blur-2xl',
          a,
        )}
      />
      <div className="relative flex items-center justify-between">
        <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
          {label}
        </div>
        <div
          className={clsx(
            'flex h-9 w-9 items-center justify-center rounded-xl bg-white/70 ring-1 backdrop-blur dark:bg-slate-900/60',
            a,
          )}
        >
          <Icon size={16} />
        </div>
      </div>
      <div className="relative mt-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
        ৳ {fmtMoney(value)}
      </div>
    </div>
  );
}

export default function Invoices() {
  const [stats, setStats] = useState(null);
  const [allInvoices, setAllInvoices] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [query, setQuery] = useState('');
  const [range, setRange] = useState(thisMonth);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const load = (isRefresh = false) => {
    const params = {
      fromDate: range.startDate || undefined,
      toDate: range.endDate || undefined,
    };
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    if (!isRefresh) {
      setStats(null);
      setPage(1);
    }
    Promise.all([fetchInvoiceStats(params), fetchAllInvoices(params)])
      .then(([s, list]) => {
        setStats(s);
        setAllInvoices(list?.data || []);
      })
      .catch((e) => setError(e.response?.data?.error || e.message))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.startDate, range.endDate]);

  // Search across the entire loaded set.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allInvoices;
    return allInvoices.filter(
      (inv) =>
        inv.order_invoice_id.toLowerCase().includes(q) ||
        (inv.status || '').toLowerCase().includes(q) ||
        String(inv.collected_amount).includes(q) ||
        String(inv.receivable_amount).includes(q) ||
        (inv.invoice_created_at || '').includes(q),
    );
  }, [allInvoices, query]);

  // Reset to page 1 when search changes (otherwise you can land on an empty page).
  useEffect(() => {
    setPage(1);
  }, [query]);

  const { pageRows, totalPages } = useMemo(
    () => paginate(filtered, page, DEFAULT_PAGE_SIZE),
    [filtered, page],
  );

  const downloadPdf = async (id) => {
    setDownloadingId(id);
    try {
      const blob = await invoicePdfBlob(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Pathao-Invoice-${id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'PDF download failed',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const downloadCsvRow = (inv) => {
    const headers = [
      'Invoice ID',
      'Date',
      'Status',
      'Collected',
      'Delivery Fee',
      'COD Fee',
      'Discount',
      'Total Fee',
      'Receivable',
    ];
    const rows = [
      [
        inv.order_invoice_id,
        inv.invoice_created_at,
        inv.status,
        inv.collected_amount,
        inv.delivery_fee,
        inv.cod_fee,
        inv.discount,
        inv.total_fee,
        inv.receivable_amount,
      ],
    ];
    const csv = [headers, ...rows]
      .map((r) =>
        r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','),
      )
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Invoice-${inv.order_invoice_id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsvAll = () => {
    if (!filtered.length) return;
    const headers = [
      'Invoice ID',
      'Date',
      'Status',
      'Collected',
      'Delivery Fee',
      'COD Fee',
      'Discount',
      'Total Fee',
      'Receivable',
    ];
    const rows = filtered.map((inv) => [
      inv.order_invoice_id,
      inv.invoice_created_at,
      inv.status,
      inv.collected_amount,
      inv.delivery_fee,
      inv.cod_fee,
      inv.discount,
      inv.total_fee,
      inv.receivable_amount,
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
    a.download = `Pathao-Invoices-${range.startDate || 'all'}-to-${range.endDate || 'now'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <TopBar
        title="Invoices"
        subtitle={
          loading
            ? 'Loading Pathao invoices…'
            : `${filtered.length}${query ? ' matching' : ''} of ${allInvoices.length} invoices in range`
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
                placeholder="Search across all pages…"
                className="h-9 w-64 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
            <RefreshButton
              onClick={() => load(true)}
              spinning={refreshing}
            />
            <button
              onClick={downloadCsvAll}
              disabled={!filtered.length || loading}
              title="Export all visible invoices as CSV"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <FileDown size={13} />
              Export CSV
            </button>
          </>
        }
      />

      <ConnectionBanner />

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats ? (
          <>
            <StatCard
              icon={Wallet}
              label="Total Collected"
              value={stats.total_collected}
              accent="emerald"
            />
            <StatCard
              icon={HandCoins}
              label="Total Receivable"
              value={stats.total_receivable}
              accent="amber"
            />
            <StatCard
              icon={CircleDollarSign}
              label="Total Received"
              value={stats.total_received}
              accent="sky"
            />
            <StatCard
              icon={Receipt}
              label="Total Fee"
              value={stats.total_fee}
              accent="indigo"
            />
          </>
        ) : (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} height="h-28" />)
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height="h-12" />
          ))}
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
         <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Invoice ID</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Collected</th>
                <th className="px-4 py-3 text-right">Delivery Fee</th>
                <th className="px-4 py-3 text-right">COD Fee</th>
                <th className="px-4 py-3 text-right">Discount</th>
                <th className="px-4 py-3 text-right">Receivable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((inv) => (
                <tr
                  key={inv.order_invoice_id}
                  className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                >
                  <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {inv.order_invoice_id}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {inv.invoice_created_at?.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900 dark:text-white">
                    ৳ {fmtMoney(inv.collected_amount)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    ৳ {fmtMoney(inv.delivery_fee)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    ৳ {fmtMoney(inv.cod_fee)}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                    ৳ {fmtMoney(inv.discount)}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                    ৳ {fmtMoney(inv.receivable_amount)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={clsx(
                        'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize',
                        STATUS_STYLES[inv.status] || STATUS_STYLES.pending,
                      )}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => downloadPdf(inv.order_invoice_id)}
                        disabled={downloadingId === inv.order_invoice_id}
                        title="Download PDF"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {downloadingId === inv.order_invoice_id ? (
                          <Spinner size={11} />
                        ) : (
                          <FileDown size={11} />
                        )}
                        PDF
                      </button>
                      <button
                        onClick={() => downloadCsvRow(inv)}
                        title="Download as CSV"
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <FileDown size={11} />
                        CSV
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    className="px-5 py-12 text-center text-sm text-slate-500"
                  >
                    {query
                      ? `No invoices match "${query}".`
                      : 'No invoices in the selected date range.'}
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
        label={query ? 'matches' : 'invoices'}
        onChange={setPage}
      />
    </>
  );
}
