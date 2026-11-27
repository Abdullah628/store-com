import { useEffect, useState } from 'react';
import {
  ShoppingBag,
  DollarSign,
  TrendingUp,
  RefreshCw,
  Package,
} from 'lucide-react';
import { fetchDashboard } from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import StatCard from '../components/StatCard.jsx';
import RevenueChart from '../components/RevenueChart.jsx';
import FacebookAdsDashboard from '../components/fbAds/FacebookAdsDashboard.jsx';
import StatusDonut from '../components/StatusDonut.jsx';
import TopProducts from '../components/TopProducts.jsx';
import RecentOrders from '../components/RecentOrders.jsx';
import LowStockTable from '../components/LowStockTable.jsx';
import StockForecast from '../components/StockForecast.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import Skeleton from '../components/Skeleton.jsx';
import Spinner from '../components/Spinner.jsx';
import ConnectionBanner from '../components/ConnectionBanner.jsx';
import OrderStatsCards from '../components/OrderStatsCards.jsx';
import {
  fetchOrderStatsByDate,
  fetchOrderSummary,
  fetchInvoiceStats,
  fetchExpenseSummary,
  fetchFacebookAdsDashboard,
} from '../api/client.js';
import { thisMonth } from '../utils/dateRange.js';
import { useQueryClient } from '@tanstack/react-query';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { useAuth } from '../hooks/useAuth.jsx';
import {
  Wallet,
  HandCoins,
  CircleDollarSign,
  Receipt,
  Banknote,
  ListFilter,
  X,
} from 'lucide-react';
import FifoCostBreakdownModal from '../components/FifoCostBreakdownModal.jsx';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);
const money = (n) => `৳ ${fmt(n)}`;

export default function Dashboard() {
  const [range, setRange] = useState(thisMonth);
  // Toggles the FIFO breakdown modal launched from the Product Cost card.
  const [costBreakdownOpen, setCostBreakdownOpen] = useState(false);
  const dateParams = {
    fromDate: range.startDate || undefined,
    toDate: range.endDate || undefined,
  };

  // ── Server state via TanStack Query ──────────────────────────────
  // Cached per (tenant, date range). Revisiting the page with the
  // same range = instant from cache, no spinner, no network call.
  // Changing the range = new cache key, triggers a fresh fetch.
  // Refresh button below explicitly refetches all four queries.
  const dashboardQuery = useTenantQuery({
    queryKey: ['dashboard', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () =>
      fetchDashboard({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
      }),
  });
  // Pathao deliveries section now reads from Pathao's own merchant-
  // dashboard summary endpoint (Delivered / Processing / Returned /
  // Paid Return / Total). This reconciles exactly with what the
  // operator sees on merchant.pathao.com — the previous bucket-by-
  // bucket aggregate built from the consignment list could drift
  // when Pathao introduced new lifecycle states.
  //
  // Pathao's API requires `from`/`to` — it returns an error when
  // either is missing. When the operator selects "All time" (both
  // dates empty) we widen the window to 2025-01-01 → today, which is
  // effectively all time for any BrainyBox-onboarded merchant.
  const pathaoSummaryParams = (() => {
    if (range.startDate && range.endDate) return dateParams;
    const today = new Date().toISOString().slice(0, 10);
    return {
      fromDate: range.startDate || '2025-01-01',
      toDate: range.endDate || today,
    };
  })();
  const pathaoStatsQuery = useTenantQuery({
    queryKey: ['pathao-summary', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () => fetchOrderSummary(pathaoSummaryParams).catch(() => null),
  });
  const invoiceStatsQuery = useTenantQuery({
    queryKey: ['invoice-stats', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () => fetchInvoiceStats(dateParams).catch(() => null),
  });
  const expenseSummaryQuery = useTenantQuery({
    queryKey: ['expense-summary', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () => fetchExpenseSummary(dateParams).catch(() => null),
  });
  // Facebook Ads for the SAME dates as everything above — change the filter
  // and this refetches with it. The server answers 200 even when Facebook is
  // unreachable (state: 'error'), so a failure here never blanks the page.
  const fbAdsQuery = useTenantQuery({
    queryKey: ['fb-ads-dashboard', range.startDate || 'all', range.endDate || 'all'],
    queryFn: () =>
      fetchFacebookAdsDashboard({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
      }),
  });

  const data = dashboardQuery.data;
  const pathaoStats = pathaoStatsQuery.data;
  const invoiceStats = invoiceStatsQuery.data;
  const expenseSummary = expenseSummaryQuery.data;
  const loading = dashboardQuery.isLoading;
  const pathaoStatsLoading = pathaoStatsQuery.isLoading;
  const error = dashboardQuery.error
    ? dashboardQuery.error.response?.data?.error || dashboardQuery.error.message
    : null;

  // Explicit `refreshing` flag — covers BOTH TanStack Query's background
  // refetch state AND the manual `?refresh=1` path (which goes through
  // raw fetchDashboard + setQueryData, so isFetching wouldn't catch it).
  // This is what drives the spinner icon in the refresh button.
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const refreshing =
    manualRefreshing ||
    (dashboardQuery.isFetching && !dashboardQuery.isLoading) ||
    (pathaoStatsQuery.isFetching && !pathaoStatsQuery.isLoading) ||
    (invoiceStatsQuery.isFetching && !invoiceStatsQuery.isLoading) ||
    (expenseSummaryQuery.isFetching && !expenseSummaryQuery.isLoading) ||
    (fbAdsQuery.isFetching && !fbAdsQuery.isLoading);

  const queryClient = useQueryClient();
  const { company, user } = useAuth();
  const tenantId = company?._id || company?.id || null;
  // Same bar the server applies to the Facebook settings endpoints.
  const canManageAds = ['master', 'owner', 'manager'].includes(user?.role);

  // Changing how ad spend is counted (switch / exchange rate) changes the
  // dashboard's own totals too, so both are refetched, not just the ad panel.
  const refreshAfterAdSettings = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['fb-ads-dashboard'] }),
    ]);
  const load = async (_r, isRefresh = false) => {
    if (isRefresh) setManualRefreshing(true);
    try {
      if (!isRefresh) {
        await Promise.all([
          dashboardQuery.refetch(),
          pathaoStatsQuery.refetch(),
          invoiceStatsQuery.refetch(),
          expenseSummaryQuery.refetch(),
          fbAdsQuery.refetch(),
        ]);
        return;
      }
      const fresh = await fetchDashboard({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
        refresh: true,
      });
      queryClient.setQueryData(
        [
          'dashboard',
          range.startDate || 'all',
          range.endDate || 'all',
          { tenant: tenantId },
        ],
        fresh,
      );
      // The dashboard call above already made the server drop its Facebook
      // cache, so this read of the ad panel comes back fresh without asking
      // Facebook a second time for the same days.
      const freshAds = await fetchFacebookAdsDashboard({
        startDate: range.startDate || undefined,
        endDate: range.endDate || undefined,
      }).catch(() => null);
      if (freshAds) {
        queryClient.setQueryData(
          [
            'fb-ads-dashboard',
            range.startDate || 'all',
            range.endDate || 'all',
            { tenant: tenantId },
          ],
          freshAds,
        );
      }
      await Promise.all([
        pathaoStatsQuery.refetch(),
        invoiceStatsQuery.refetch(),
        expenseSummaryQuery.refetch(),
      ]);
    } finally {
      setManualRefreshing(false);
    }
  };

  const totals = data?.totals;
  const deltas = data?.deltas;

  return (
    <>
      <TopBar
        title="Dashboard"
        subtitle="Unified WooCommerce + Pathao analytics"
        right={
          <>
            <DateRangeFilter value={range} onChange={setRange} />
            <button
              onClick={() => load(range, true)}
              aria-label="Refresh"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
            >
              {refreshing ? <Spinner size={15} /> : <RefreshCw size={15} />}
            </button>
          </>
        }
      />

      <ConnectionBanner />

      {error && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 backdrop-blur dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-6 animate-fade-in">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} height="h-28" />
            ))}
          </div>
          <Skeleton height="h-80" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Skeleton height="h-72" />
            <Skeleton height="h-72" />
          </div>
        </div>
      ) : data ? (
        <div className="space-y-6 animate-fade-in">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Total Orders"
              value={fmt(totals.orders)}
              delta={deltas?.orders}
              icon={ShoppingBag}
              accent="indigo"
            />
            <StatCard
              label="Revenue"
              value={money(totals.revenue)}
              delta={deltas?.revenue}
              icon={DollarSign}
              accent="sky"
            />
            <StatCard
              label="Product Cost"
              value={money(totals.productCost)}
              delta={deltas?.productCost}
              icon={Package}
              accent="amber"
              sub={
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCostBreakdownOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-300/50 bg-amber-50/40 px-2 py-0.5 text-[11px] font-semibold text-amber-700 transition hover:bg-amber-100/60 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-300 dark:hover:bg-amber-900/30"
                >
                  <ListFilter size={11} /> View breakdown
                </button>
              }
            />
            {(() => {
              // The Total Expenses card now mirrors EXACTLY what the
              // Net Profit calculation subtracts. Previously it pulled
              // from expenseSummary.byCategory.pathao — which is the
              // cron-imported Pathao bill (full invoice, includes COD
              // fees + returns) — while Net Profit subtracts the
              // LIVE delivery_fee from consignments. Two different
              // Pathao numbers in the same row made the math look
              // broken: Revenue − Cost − TotalExpenses ≠ Net Profit.
              //
              // Now both surfaces read totals.deliveryCost and
              // totals.manualExpense from the same analytics output —
              // so Revenue − Cost − TotalExpenses always equals Net
              // Profit exactly.
              //
              // Facebook ad spend (totals.adSpend) is part of both, so it
              // sits in this card too: Revenue − Cost − Total Expenses =
              // Net Profit still holds exactly.
              const deliveryCost = totals.deliveryCost || 0;
              const manualExpense = totals.manualExpense || 0;
              const adSpend = totals.adSpend || 0;
              const adsStatus = data.ads?.status;
              // Connected but not counted for a reason the operator can fix.
              const adsNote =
                adsStatus === 'needs_rate'
                  ? 'Facebook ad spend not included — set the exchange rate in the Facebook Ads section'
                  : adsStatus === 'error'
                    ? 'Facebook ad spend unavailable right now — try Refresh'
                    : null;
              const total = deliveryCost + manualExpense + adSpend;
              return (
                <StatCard
                  label="Total Expenses"
                  value={`৳ ${fmt(total)}`}
                  icon={Banknote}
                  accent="rose"
                  sub={
                    <>
                      <span className="block">
                        {total > 0
                          ? `Manual ৳${fmt(manualExpense)} · Delivery ৳${fmt(deliveryCost)}${
                              data.ads?.counted ? ` · Ads ৳${fmt(adSpend)}` : ''
                            }`
                          : 'No expenses tracked yet'}
                      </span>
                      {adsNote && (
                        <span className="mt-0.5 block text-amber-600 dark:text-amber-400">{adsNote}</span>
                      )}
                    </>
                  }
                />
              );
            })()}
            {(() => {
              // totals.profit is now computed in analytics.service.js as
              // revenue − productCost − deliveryCost − manualExpense
              // (every cost bucket subtracted). Don't recompute it here
              // — that's how the dashboard and the Finance page drifted
              // apart in the first place (each subtracted only some of
              // the costs). One source of truth.
              const netProfit = totals.profit || 0;
              return (
                <StatCard
                  label={netProfit >= 0 ? 'Net Profit' : 'Net Loss'}
                  value={money(netProfit)}
                  icon={TrendingUp}
                  accent={netProfit >= 0 ? 'emerald' : 'rose'}
                  sub={`Revenue − Cost − Delivery − Expenses${data.ads?.counted ? ' − Ads' : ''}`}
                />
              );
            })()}
          </div>

          {(pathaoStats || pathaoStatsLoading) && (
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pathao deliveries
                  {(range.startDate || range.endDate) && (
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      {range.startDate || '…'} → {range.endDate || 'now'}
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Counts in the selected date range
                </p>
              </div>
              {/* Show every Pathao status returned by the API (no `keys`
                  whitelist). `compact` shrinks each card and packs more
                  per row so the full ~25-bucket lifecycle fits without
                  pushing the rest of the dashboard down a screen.
                  `hideAmounts` strips the fees / collectable / discount
                  cards — those live in the Pathao invoices section
                  below, so duplicating them here was just noise. */}
              <OrderStatsCards
                stats={pathaoStats}
                loading={pathaoStatsLoading}
                compact
                hideAmounts
              />
            </section>
          )}

          {invoiceStats && (
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pathao invoices — selected range
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Money flowing through Pathao billing
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard
                  label="Total Collected"
                  value={`৳ ${fmt(invoiceStats.total_collected)}`}
                  icon={Wallet}
                  accent="emerald"
                />
                <StatCard
                  label="Total Receivable"
                  value={`৳ ${fmt(invoiceStats.total_receivable)}`}
                  icon={HandCoins}
                  accent="amber"
                />
                <StatCard
                  label="Total Received"
                  value={`৳ ${fmt(invoiceStats.total_received)}`}
                  icon={CircleDollarSign}
                  accent="sky"
                />
                <StatCard
                  label="Total Fee"
                  value={`৳ ${fmt(invoiceStats.total_fee)}`}
                  icon={Receipt}
                  accent="indigo"
                />
              </div>
            </section>
          )}

          <RevenueChart data={data.series} granularity={data.granularity} />

          <FacebookAdsDashboard
            report={fbAdsQuery.data}
            loading={fbAdsQuery.isLoading}
            error={
              fbAdsQuery.error
                ? fbAdsQuery.error.response?.data?.error || fbAdsQuery.error.message
                : null
            }
            dashboard={data}
            canManage={canManageAds}
            onSettingsSaved={refreshAfterAdSettings}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <StatusDonut data={data.ordersByStatus} />
            <TopProducts items={data.topProducts} />
          </div>

          <StockForecast
            items={data.stockForecast || []}
            lookbackDays={data.forecast?.lookbackDays || 30}
            horizonDays={data.forecast?.horizonDays || 30}
          />

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            <RecentOrders items={data.recentOrders} />
            <LowStockTable items={data.lowStockProducts} />
          </div>
        </div>
      ) : null}

      {costBreakdownOpen && (
        <FifoCostBreakdownModal
          items={data?.productCostBreakdown || []}
          totalCost={data?.totals?.productCost ?? 0}
          range={range}
          onClose={() => setCostBreakdownOpen(false)}
        />
      )}
    </>
  );
}
