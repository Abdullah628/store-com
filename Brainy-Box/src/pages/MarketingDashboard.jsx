import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Megaphone,
  ShoppingBag,
  Target,
  Wallet,
  TrendingUp,
  Coins,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  Info,
} from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import Skeleton from '../components/Skeleton.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import SectionDateFilter from '../components/SectionDateFilter.jsx';
import FacebookAdsDashboard from '../components/fbAds/FacebookAdsDashboard.jsx';
import { useTheme } from '../hooks/useTheme.js';
import { useTenantQuery } from '../api/useTenantQuery.js';
import { fetchMarketingReport, fetchFacebookAdsDashboard } from '../api/client.js';
import { thisMonth } from '../utils/dateRange.js';
import { useQueryClient } from '@tanstack/react-query';

/**
 * Marketing — the daily performance report.
 *
 * Meta supplies spend and traffic; every sale, taka and margin comes
 * from our own orders, because Meta's "purchases" are attribution
 * estimates that miss cash-on-delivery and never learn about a
 * cancellation.
 *
 * The page filter drives every section. Any single card can be pinned to
 * its own dates (SectionDateFilter) — useful for "yesterday's ads against
 * this month's margins" — and says so on its own heading, so a pinned
 * card is never mistaken for the page's range. Sections that share a
 * range share one request.
 */

const nf = new Intl.NumberFormat('en-IN');
const money = (n, cur = 'BDT') =>
  cur === 'BDT' ? `৳ ${nf.format(Math.round(n || 0))}` : `${nf.format(Math.round(n || 0))} ${cur}`;
const pctText = (n) => (n == null ? '—' : `${n}%`);
const dash = (v, fn) => (v == null ? '—' : fn(v));

/** Page range → the API's since/until. */
function apiRange(range) {
  const until = range?.endDate || new Date().toISOString().slice(0, 10);
  const since = range?.startDate || until;
  return { since, until };
}

/**
 * One section's data. `override` (or null to follow the page) decides the
 * range; every section on the same range shares one cached request.
 */
function useReport(pageRange, override) {
  const range = apiRange(override || pageRange);
  const query = useTenantQuery({
    queryKey: ['marketing-report', range.since, range.until],
    queryFn: () => fetchMarketingReport(range),
  });
  return { ...query, range };
}

function Card({ title, subtitle, right, children, className = '' }) {
  return (
    <section className={`glass flex flex-col overflow-hidden rounded-2xl ${className}`}>
      <header className="flex items-start justify-between gap-3 px-4 pb-2 pt-3">
        <div className="min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            {title}
          </h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}

/** A card that carries its own date filter and its own loading state. */
function SectionCard({ title, subtitle, range, override, onRange, query, children, className }) {
  const dates =
    override || query.range
      ? `${query.range.since} → ${query.range.until}`
      : '';
  return (
    <Card
      title={title}
      subtitle={subtitle || (override ? dates : undefined)}
      className={className}
      right={<SectionDateFilter value={override} onChange={onRange} />}
    >
      {query.isLoading ? (
        <div className="space-y-2 p-4">
          <Skeleton height="h-4" />
          <Skeleton height="h-4" />
          <Skeleton height="h-4" />
        </div>
      ) : query.error ? (
        <p className="p-4 text-xs text-rose-600">Could not load this section.</p>
      ) : (
        children(query.data, range)
      )}
    </Card>
  );
}

function Delta({ value, invert }) {
  if (value == null) return null;
  const good = invert ? value < 0 : value > 0;
  const Icon = value >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
        value === 0
          ? 'text-slate-400'
          : good
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-500'
      }`}
    >
      <Icon size={11} />
      {Math.abs(value)}%
    </span>
  );
}

function Kpi({ icon: Icon, label, value, hint, delta, invertDelta, accent = 'slate' }) {
  const tone = {
    slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
    indigo: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
    emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  }[accent];
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${tone}`}>
            <Icon size={14} />
          </span>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {label}
          </span>
        </div>
        <Delta value={delta} invert={invertDelta} />
      </div>
      <div className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
        {value}
      </div>
      {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** Label → value line, the shape every small panel in this page uses. */
function Row({ label, value, tone, strong, note }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-1.5 text-sm">
      <span className={`text-slate-500 ${strong ? 'font-semibold text-slate-700 dark:text-slate-300' : ''}`}>
        {label}
        {note && <span className="ml-1 text-[10px] text-slate-400">{note}</span>}
      </span>
      <span
        className={`font-mono tabular-nums ${strong ? 'text-base font-bold' : 'font-semibold'} ${
          tone || 'text-slate-900 dark:text-slate-100'
        }`}
      >
        {value}
      </span>
    </div>
  );
}

// Tailwind only ships classes it can see in the source, so alignment is
// picked from a literal map rather than built into a template string.
const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' };

function Th({ children, align = 'left' }) {
  return (
    <th className={`px-3 py-2 ${ALIGN[align]} text-[10px] font-bold uppercase tracking-wider text-slate-500`}>
      {children}
    </th>
  );
}
function Td({ children, align = 'left', className = '' }) {
  return <td className={`px-3 py-1.5 ${ALIGN[align]} ${className}`}>{children}</td>;
}

function Empty({ children }) {
  return <p className="px-4 pb-4 pt-1 text-xs text-slate-500">{children}</p>;
}

// ── Sections ────────────────────────────────────────────────────────────

function KpiRow({ pageRange, override, onRange }) {
  const q = useReport(pageRange, override);
  const d = q.data;
  const k = d?.kpis;
  const cur = d?.currency === 'BDT' ? 'BDT' : d?.currency;
  // Meta bills some accounts in another currency; the server converts that
  // to ৳ with the saved rate. Say so on the card, so a spend figure that
  // looks large next to ৳ sales can be traced back to its source.
  const converted =
    d?.accountCurrency && d.accountCurrency !== d.currency && d.fxRate
      ? `${d.accountCurrency} → ৳ at ${d.fxRate}`
      : null;

  if (q.isLoading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} height="h-24" />
        ))}
      </div>
    );
  }
  if (q.error || !k) {
    return <div className="glass rounded-2xl p-6 text-center text-sm text-rose-600">Could not load the headline figures.</div>;
  }
  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] text-slate-500">
          {q.range.since} → {q.range.until}
          {override && <span className="ml-1 font-semibold text-indigo-500">· pinned to this section</span>}
        </p>
        <SectionDateFilter value={override} onChange={onRange} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Kpi
          icon={Coins}
          label="Total sales"
          value={money(k.totalSales)}
          hint={k.discounts > 0 ? `net of ${money(k.discounts)} discount` : 'after discounts'}
          delta={k.totalSalesChange}
          accent="emerald"
        />
        <Kpi
          icon={ShoppingBag}
          label="Orders"
          value={nf.format(k.orders)}
          hint={k.avgOrderValue != null ? `AOV ${money(k.avgOrderValue)}` : '—'}
          delta={k.ordersChange}
        />
        <Kpi
          icon={Megaphone}
          label="Ad spend"
          value={money(k.adSpend, cur)}
          hint={
            d.sources.adSpend === 'live'
              ? converted
                ? `Meta, this range · ${converted}`
                : 'Meta, this range'
              : 'not counted'
          }
          delta={k.adSpendChange}
          invertDelta
          accent="indigo"
        />
        <Kpi
          icon={Wallet}
          label="Cost per order"
          value={dash(k.cpl, (v) => money(v, cur))}
          hint={k.mtdCpl != null ? `vs ${money(k.mtdCpl, cur)} month to date` : 'spend ÷ orders'}
          delta={k.cplChange}
          invertDelta
          accent="violet"
        />
        <Kpi
          icon={TrendingUp}
          label="Net profit"
          value={money(k.netProfit)}
          hint={`gross ${money(k.netProfit + k.adSpend)} − ads ${money(k.adSpend, cur)}`}
          delta={k.netProfitChange}
          accent={k.netProfit >= 0 ? 'emerald' : 'rose'}
        />
        <Kpi
          icon={Target}
          label="Ads ROI"
          value={pctText(k.roi)}
          hint={k.blendedRoas != null ? `blended ROAS ${k.blendedRoas}×` : 'needs ad spend'}
          accent={k.roi != null && k.roi >= 0 ? 'emerald' : 'rose'}
        />
      </div>
    </>
  );
}

function MonthToDate({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Month to date"
      subtitle={q.data ? `${q.data.mtd.range.since} → ${q.data.mtd.range.until}` : undefined}
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => {
        const m = d.mtd;
        const split = m.attribution;
        const adPct = split.adShare ?? 0;
        return (
          <div className="pb-3">
            <div className="mx-4 mb-3 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 p-4 text-white">
              <div className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
                Net profit this month
              </div>
              <div className="mt-1 flex items-end justify-between gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums">
                  {m.netProfit >= 0 ? '+' : '−'}
                  {money(Math.abs(m.netProfit))}
                </span>
                {m.roi != null && (
                  <span className="rounded-full bg-white/20 px-2.5 py-1 text-xs font-bold">
                    {m.roi}% ROI
                  </span>
                )}
              </div>
            </div>
            <Row label="Total sales" value={money(m.netRevenue)} />
            <Row label="Ad spend" value={money(m.adSpend, d.currency)} />
            <Row label="Organic revenue" value={money(m.organicRevenue)} note="est." />
            <Row label="Average cost per order" value={dash(m.cpl, (v) => money(v, d.currency))} />
            <Row label="Delivery collected" value={money(m.deliveryCollected)} />
            <Row label="Discounts given" value={money(m.discounts)} tone="text-rose-500" />
            {/* Meta's purchase count against our real orders. Both are
                shown because the split is an estimate: Meta over-counts,
                so the organic share is a floor, not a fact. */}
            <div className="mt-2 px-4">
              <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                <span>Attribution · {m.orders} orders</span>
                <span>est.</span>
              </div>
              <div className="flex h-5 overflow-hidden rounded-lg bg-slate-100 text-[10px] font-bold text-white dark:bg-slate-800">
                <div
                  className="flex items-center justify-center bg-indigo-500"
                  style={{ width: `${adPct}%` }}
                >
                  {adPct >= 18 ? `Ads ${adPct}%` : ''}
                </div>
                <div className="flex flex-1 items-center justify-center bg-emerald-500">
                  {100 - adPct >= 18 ? `Organic ${Math.round(100 - adPct)}%` : ''}
                </div>
              </div>
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                Meta reported {split.adOrders} purchase{split.adOrders === 1 ? '' : 's'}; we recorded{' '}
                {m.orders}. The rest is counted as organic.
              </p>
            </div>
          </div>
        );
      }}
    </SectionCard>
  );
}

function OrdersSection({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Orders & customers"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) =>
        d.orders.length === 0 ? (
          <Empty>No orders in this range.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs">
              <thead className="border-b border-slate-200/70 dark:border-slate-800/70">
                <tr>
                  <Th>Invoice</Th>
                  <Th>Customer</Th>
                  <Th>District</Th>
                  <Th>Type</Th>
                  <Th align="right">Net ৳</Th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {d.orders.slice(0, 12).map((o) => (
                  <tr key={o.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                    <Td className="text-slate-500">{o.number}</Td>
                    <Td className="font-sans text-slate-800 dark:text-slate-200">{o.customer}</Td>
                    <Td className="font-sans text-slate-500">{o.district || '—'}</Td>
                    <Td>
                      <span
                        className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-semibold ${
                          o.customerType === 'first-time'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-500/10 text-slate-500'
                        }`}
                      >
                        {o.customerType === 'first-time' ? 'First-time' : 'Repeat'}
                      </span>
                    </Td>
                    <Td align="right" className="font-semibold">{nf.format(o.net)}</Td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200/70 font-mono text-slate-700 dark:border-slate-800/70 dark:text-slate-200">
                <tr>
                  <Td className="font-sans font-semibold">Total</Td>
                  <Td className="font-sans">{d.pnl.orders} orders</Td>
                  <Td className="font-sans text-slate-500">
                    {d.orders.filter((o) => o.customerType === 'first-time').length} new
                  </Td>
                  <Td />
                  <Td align="right" className="font-bold">{nf.format(d.pnl.netRevenue)}</Td>
                </tr>
              </tfoot>
            </table>
            <p className="px-3 py-2 text-[10px] text-slate-500">
              {d.pnl.itemsSold} items sold · AOV {money(d.pnl.avgOrderValue || 0)} · delivery{' '}
              {money(d.pnl.deliveryCollected)} · discounts {money(d.pnl.discounts)}
              {d.orders.length > 12 && ` · showing 12 of ${d.orders.length}`}
            </p>
          </div>
        )
      }
    </SectionCard>
  );
}

function AdPerformance({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Ad performance"
      subtitle="Per ad, as Meta reports it"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) =>
        d.ads.length === 0 ? (
          <Empty>
            {d.sources.adSpend === 'live'
              ? 'No ads delivered in this range.'
              : 'Connect Facebook Ads in Settings to see per-ad performance.'}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="border-b border-slate-200/70 dark:border-slate-800/70">
                <tr>
                  <Th>Ad</Th>
                  <Th align="right">Spend</Th>
                  <Th align="right">Impr.</Th>
                  <Th align="right">CTR</Th>
                  <Th align="right">Clicks</Th>
                  <Th align="right">Purch.</Th>
                  <Th align="right">ROAS</Th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {d.ads.slice(0, 10).map((a) => (
                  <tr key={a.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                    <Td className="max-w-[180px] truncate font-sans text-slate-800 dark:text-slate-200" >
                      <span title={`${a.name}${a.campaign ? ` · ${a.campaign}` : ''}`}>{a.name}</span>
                    </Td>
                    <Td align="right">{nf.format(Math.round(a.spend))}</Td>
                    <Td align="right" className="text-slate-500">{nf.format(a.impressions)}</Td>
                    <Td align="right">{a.ctr}%</Td>
                    <Td align="right" className="text-slate-500">{nf.format(a.linkClicks)}</Td>
                    <Td
                      align="right"
                      className={a.purchases === 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}
                    >
                      {nf.format(a.purchases)}
                    </Td>
                    <Td align="right" className="font-semibold">{a.roas ? `${a.roas}×` : '—'}</Td>
                  </tr>
                ))}
              </tbody>
              {d.adsTotals && (
                <tfoot className="border-t border-slate-200/70 font-mono dark:border-slate-800/70">
                  <tr className="text-slate-700 dark:text-slate-200">
                    <Td className="font-sans font-semibold">Total</Td>
                    <Td align="right" className="font-bold">{nf.format(Math.round(d.adsTotals.spend))}</Td>
                    <Td align="right">{nf.format(d.adsTotals.impressions)}</Td>
                    <Td align="right">{d.adsTotals.ctr}%</Td>
                    <Td align="right">{nf.format(d.adsTotals.linkClicks)}</Td>
                    <Td align="right">{nf.format(d.adsTotals.purchases)}</Td>
                    <Td align="right" className="font-bold">{d.adsTotals.roas ? `${d.adsTotals.roas}×` : '—'}</Td>
                  </tr>
                </tfoot>
              )}
            </table>
            {d.adsTotals && (
              <p className="px-3 py-2 text-[10px] text-slate-500">
                Reach {nf.format(d.adsTotals.reach)} · frequency {d.adsTotals.frequency} · CPC{' '}
                {money(d.adsTotals.cpc, d.currency)} · CPM {money(d.adsTotals.cpm, d.currency)}. Purchases and
                ROAS here are Meta's own attribution — the real figures are above.
              </p>
            )}
          </div>
        )
      }
    </SectionCard>
  );
}

function ProductMargins({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Product margins"
      subtitle="What each sold product earns"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => {
        const achieved = d.pnl.blendedRoas;
        return d.products.length === 0 ? (
          <Empty>Nothing sold in this range.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="border-b border-slate-200/70 dark:border-slate-800/70">
                <tr>
                  <Th>Product</Th>
                  <Th align="center">Ad</Th>
                  <Th align="right">Sell ৳</Th>
                  <Th align="right">Buy ৳</Th>
                  <Th align="right">GP ৳</Th>
                  <Th align="right">Margin</Th>
                  <Th align="right">BE ROAS</Th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {d.products.slice(0, 10).map((p) => (
                  <tr key={p.productId || p.name} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                    <Td className="max-w-[170px] truncate font-sans text-slate-800 dark:text-slate-200">
                      <span title={p.name}>{p.name}</span>
                    </Td>
                    <Td align="center">
                      <span
                        className={`font-sans text-[10px] font-semibold ${
                          p.advertised ? 'text-indigo-500' : 'text-slate-400'
                        }`}
                      >
                        {p.advertised ? 'Yes' : 'No'}
                      </span>
                    </Td>
                    <Td align="right">{nf.format(p.sell)}</Td>
                    <Td align="right" className="text-slate-500">{nf.format(p.buy)}</Td>
                    <Td align="right">{nf.format(p.gp)}</Td>
                    <Td
                      align="right"
                      className={`font-semibold ${
                        p.margin != null && p.margin < 25 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {pctText(p.margin)}
                    </Td>
                    <Td
                      align="right"
                      className={
                        achieved != null && p.beRoas != null && p.beRoas > achieved ? 'text-rose-500' : ''
                      }
                    >
                      {p.beRoas != null ? `${p.beRoas}×` : '—'}
                    </Td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200/70 font-mono dark:border-slate-800/70">
                <tr className="text-slate-700 dark:text-slate-200">
                  <Td className="font-sans font-semibold">Total / blended</Td>
                  <Td />
                  <Td align="right" className="font-bold">{nf.format(d.pnl.netRevenue)}</Td>
                  <Td align="right">{nf.format(d.pnl.cogs)}</Td>
                  <Td align="right" className="font-bold">{nf.format(d.pnl.grossProfit)}</Td>
                  <Td align="right" className="font-bold">{pctText(d.pnl.grossMargin)}</Td>
                  <Td align="right" className="font-bold">
                    {d.pnl.grossMargin ? `${(100 / d.pnl.grossMargin).toFixed(2)}×` : '—'}
                  </Td>
                </tr>
              </tfoot>
            </table>
            <p className="px-3 py-2 text-[10px] leading-relaxed text-slate-500">
              BE ROAS is what each taka of ad spend must return before that product's own margin covers it.
              {achieved != null
                ? ` Ads delivered ${achieved}× — anything above that (in red) cannot pay for paid traffic on its own.`
                : ' Costs come from your purchase lots (FIFO), the same basis as the dashboard profit.'}
            </p>
          </div>
        );
      }}
    </SectionCard>
  );
}

function ProfitAndLoss({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Profit & loss"
      subtitle="This range vs month to date"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => {
        const rows = [
          ['Gross sales (subtotal)', d.pnl.grossSales, d.pnlMtd.grossSales, ''],
          ['Less: discounts', -d.pnl.discounts, -d.pnlMtd.discounts, 'text-rose-500'],
          ['Net revenue', d.pnl.netRevenue, d.pnlMtd.netRevenue, 'font-bold'],
          ['Less: cost of goods', -d.pnl.cogs, -d.pnlMtd.cogs, 'text-rose-500'],
          ['Gross profit', d.pnl.grossProfit, d.pnlMtd.grossProfit, 'font-bold'],
          ['Less: ad spend', -d.pnl.adSpend, -d.pnlMtd.adSpend, 'text-rose-500'],
        ];
        const fmtCell = (v) => (v === 0 ? '0' : `${v < 0 ? '−' : ''}${nf.format(Math.abs(Math.round(v)))}`);
        return (
          <div className="overflow-x-auto pb-1">
            <table className="w-full min-w-[320px] text-xs">
              <thead className="border-b border-slate-200/70 dark:border-slate-800/70">
                <tr>
                  <Th>Line</Th>
                  <Th align="right">Range ৳</Th>
                  <Th align="right">MTD ৳</Th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {rows.map(([label, a, b, tone]) => (
                  <tr key={label} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                    <Td className="font-sans text-slate-600 dark:text-slate-300">{label}</Td>
                    <Td align="right" className={tone}>{fmtCell(a)}</Td>
                    <Td align="right" className={tone}>{fmtCell(b)}</Td>
                  </tr>
                ))}
                <tr className="border-b border-slate-100 dark:border-slate-800/60">
                  <Td className="font-sans font-semibold text-slate-700 dark:text-slate-200">Net profit</Td>
                  <Td
                    align="right"
                    className={`font-bold ${d.pnl.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                  >
                    {fmtCell(d.pnl.netProfit)}
                  </Td>
                  <Td
                    align="right"
                    className={`font-bold ${d.pnlMtd.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                  >
                    {fmtCell(d.pnlMtd.netProfit)}
                  </Td>
                </tr>
                {[
                  ['Gross margin', pctText(d.pnl.grossMargin), pctText(d.pnlMtd.grossMargin)],
                  ['ROI on ad spend', pctText(d.pnl.roi), pctText(d.pnlMtd.roi)],
                  ['Blended ROAS', d.pnl.blendedRoas ? `${d.pnl.blendedRoas}×` : '—', d.pnlMtd.blendedRoas ? `${d.pnlMtd.blendedRoas}×` : '—'],
                  ['Delivery collected', nf.format(d.pnl.deliveryCollected), nf.format(d.pnlMtd.deliveryCollected)],
                ].map(([label, a, b]) => (
                  <tr key={label} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                    <Td className="font-sans text-slate-500">{label}</Td>
                    <Td align="right" className="text-slate-600 dark:text-slate-300">{a}</Td>
                    <Td align="right" className="text-slate-600 dark:text-slate-300">{b}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-3 py-2 text-[10px] leading-relaxed text-slate-500">
              Delivery is excluded from revenue and profit — it is collected for the courier and paid
              straight out again. Cancelled orders are left out entirely ({d.pnl.cancelledOrders} in this
              range, {pctText(d.pnl.cancelRate)} of all orders placed).
            </p>
          </div>
        );
      }}
    </SectionCard>
  );
}

function Funnel({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Funnel"
      subtitle="Meta traffic, step by step"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => {
        const top = d.funnel[0]?.value || 0;
        if (!top) {
          return (
            <Empty>
              {d.sources.adSpend === 'live'
                ? 'No ad traffic in this range.'
                : 'Connect Facebook Ads in Settings to see the funnel.'}
            </Empty>
          );
        }
        return (
          <div className="px-4 pb-3">
            {d.funnel.map((s) => (
              <div key={s.key} className="py-1.5">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">{s.stage}</span>
                  <span className="font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {nf.format(s.value)}
                    </span>
                    {s.rate != null && (
                      <span className={`ml-2 text-[11px] ${s.rate < 20 ? 'text-rose-500' : 'text-slate-400'}`}>
                        {s.rate}%
                      </span>
                    )}
                  </span>
                </div>
                {/* Bar length is relative to the top of the funnel, so the
                    shape shows where people are actually lost. */}
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                    style={{ width: `${Math.max(1.5, (s.value / top) * 100)}%` }}
                  />
                </div>
                <div className="mt-0.5 text-right text-[10px] text-slate-400">
                  {nf.format(s.mtd)} month to date
                </div>
              </div>
            ))}
            <p className="pt-1 text-[10px] leading-relaxed text-slate-500">
              The % is conversion from the step above. Purchases here are Meta's count, not our orders —
              compare it with the {d.pnl.orders} order{d.pnl.orders === 1 ? '' : 's'} we recorded.
            </p>
          </div>
        );
      }}
    </SectionCard>
  );
}

const REC_TONE = {
  bad: { icon: AlertTriangle, cls: 'text-rose-500 bg-rose-500/10' },
  warn: { icon: AlertTriangle, cls: 'text-amber-600 bg-amber-500/10 dark:text-amber-400' },
  good: { icon: CheckCircle2, cls: 'text-emerald-600 bg-emerald-500/10 dark:text-emerald-400' },
  info: { icon: Info, cls: 'text-slate-500 bg-slate-500/10' },
};

function NextSteps({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="What to do next"
      subtitle="Rules on this range's numbers"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) =>
        d.recommendations.length === 0 ? (
          <Empty>Nothing stands out in this range — no ad is losing money and no margin is below break-even.</Empty>
        ) : (
          <ol className="space-y-2 px-4 pb-4">
            {d.recommendations.map((r, i) => {
              const tone = REC_TONE[r.severity] || REC_TONE.info;
              const Icon = tone.icon;
              return (
                <li key={`${r.title}-${i}`} className="flex gap-2.5">
                  <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md ${tone.cls}`}>
                    <Icon size={12} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">{r.title}</div>
                    <p className="text-[11px] leading-relaxed text-slate-500">{r.detail}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )
      }
    </SectionCard>
  );
}

function TrendChart({ pageRange, override, onRange, className, isDark }) {
  const q = useReport(pageRange, override);
  const grid = isDark ? 'rgba(148,163,184,0.15)' : 'rgba(100,116,139,0.15)';
  const tick = isDark ? '#94a3b8' : '#64748b';
  return (
    <SectionCard
      title="Daily trend"
      subtitle="Sales · ad spend · net profit · orders"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => {
        const maxOrders = Math.max(1, ...d.daily.map((r) => r.orders));
        return (
          <div className="h-72 px-2 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={d.daily} margin={{ left: -10, right: 6, top: 6 }}>
                <defs>
                  <linearGradient id="mk-rev2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={grid} vertical={false} />
                <XAxis dataKey="date" stroke={tick} fontSize={10} tickLine={false} axisLine={false} />
                <YAxis
                  yAxisId="money"
                  stroke={tick}
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(n) => (Math.abs(n) >= 1000 ? `${Math.round(n / 1000)}k` : n)}
                />
                {/* Orders are a count — on the money scale they'd flatline
                    along the axis, so they get bars on their own scale. */}
                <YAxis
                  yAxisId="orders"
                  orientation="right"
                  stroke={tick}
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={28}
                  domain={[0, Math.max(4, maxOrders)]}
                />
                <Tooltip
                  contentStyle={{
                    background: isDark ? 'rgba(15,23,42,0.92)' : 'rgba(255,255,255,0.95)',
                    border: `1px solid ${isDark ? 'rgba(51,65,85,0.6)' : 'rgba(226,232,240,0.9)'}`,
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                  formatter={(value, name) =>
                    name === 'Orders' ? [nf.format(value), name] : [money(value), name]
                  }
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                <Bar yAxisId="orders" dataKey="orders" name="Orders" fill="#f59e0b" fillOpacity={isDark ? 0.4 : 0.5} radius={[3, 3, 0, 0]} maxBarSize={16} />
                <Area yAxisId="money" type="monotone" dataKey="revenue" name="Sales" stroke="#10b981" strokeWidth={2} fill="url(#mk-rev2)" />
                <Line yAxisId="money" type="monotone" dataKey="spend" name="Ad spend" stroke="#6366f1" strokeWidth={2} dot={false} />
                <Line yAxisId="money" type="monotone" dataKey="netProfit" name="Net profit" stroke="#f43f5e" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        );
      }}
    </SectionCard>
  );
}

/** The numbers behind the trend line, day by day. */
function DayByDay({ pageRange, override, onRange, className }) {
  const q = useReport(pageRange, override);
  return (
    <SectionCard
      title="Day by day"
      subtitle="Every day in the range"
      range={pageRange}
      override={override}
      onRange={onRange}
      query={q}
      className={className}
    >
      {(d) => (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-xs">
            <thead className="border-b border-slate-200/70 dark:border-slate-800/70">
              <tr>
                <Th>Date</Th>
                <Th align="right">Orders</Th>
                <Th align="right">Sales ৳</Th>
                <Th align="right">Cost of goods ৳</Th>
                <Th align="right">Ad spend ৳</Th>
                <Th align="right">Net profit ৳</Th>
                <Th align="right">ROAS</Th>
                <Th align="right">Cost / order ৳</Th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              {d.daily.map((r) => (
                <tr key={r.date} className="border-b border-slate-100 last:border-0 dark:border-slate-800/60">
                  <Td className="font-sans text-slate-600 dark:text-slate-300">{r.date}</Td>
                  <Td align="right" className="text-slate-500">{nf.format(r.orders)}</Td>
                  <Td align="right">{nf.format(r.revenue)}</Td>
                  <Td align="right" className="text-slate-500">{nf.format(r.cogs)}</Td>
                  <Td align="right" className="text-slate-500">{nf.format(r.spend)}</Td>
                  <Td
                    align="right"
                    className={`font-semibold ${r.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                  >
                    {nf.format(r.netProfit)}
                  </Td>
                  <Td align="right">{r.roas != null ? `${r.roas}×` : '—'}</Td>
                  <Td align="right">{r.cpl != null ? nf.format(r.cpl) : '—'}</Td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200/70 font-mono dark:border-slate-800/70">
              <tr className="text-slate-700 dark:text-slate-200">
                <Td className="font-sans font-semibold">Total</Td>
                <Td align="right">{nf.format(d.pnl.orders)}</Td>
                <Td align="right" className="font-bold">{nf.format(d.pnl.netRevenue)}</Td>
                <Td align="right">{nf.format(d.pnl.cogs)}</Td>
                <Td align="right">{nf.format(d.pnl.adSpend)}</Td>
                <Td
                  align="right"
                  className={`font-bold ${d.pnl.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}
                >
                  {nf.format(d.pnl.netProfit)}
                </Td>
                <Td align="right" className="font-bold">
                  {d.pnl.blendedRoas != null ? `${d.pnl.blendedRoas}×` : '—'}
                </Td>
                <Td align="right">{d.pnl.cpl != null ? nf.format(d.pnl.cpl) : '—'}</Td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

// ── Page ────────────────────────────────────────────────────────────────

export default function MarketingDashboard() {
  const [pageRange, setPageRange] = useState(thisMonth);
  // One entry per pinned section. Absent (or null) means "follow the page".
  const [pinned, setPinned] = useState({});
  const [refreshing, setRefreshing] = useState(false);
  const { isDark } = useTheme();
  const queryClient = useQueryClient();

  const pin = (id) => (range) => setPinned((p) => ({ ...p, [id]: range }));
  const at = (id) => pinned[id] || null;
  const pinnedCount = Object.values(pinned).filter(Boolean).length;

  const range = useMemo(() => apiRange(pageRange), [pageRange]);
  // The panel's endpoint reads startDate/endDate — passing since/until
  // silently fell back to its own default window, which is why it used to
  // show dates the page never asked for.
  const fbAds = useTenantQuery({
    queryKey: ['marketing-fbads', range.since, range.until],
    queryFn: () => fetchFacebookAdsDashboard({ startDate: range.since, endDate: range.until }),
  });
  // Same report the sections use (one shared request). The Facebook panel
  // derives "store ROAS" from it, so its revenue is OUR revenue rather
  // than the zero it defaults to without a dashboard behind it.
  const pageReport = useReport(pageRange, null);
  const pageData = pageReport.data;
  const fbDashboard = useMemo(
    () => ({
      granularity: 'day',
      totals: { revenue: pageData?.pnl.netRevenue || 0, orders: pageData?.pnl.orders || 0 },
      ads: {
        counted: pageData?.sources.adSpend === 'live',
        status: pageData?.sources.adSpend,
        error: pageData?.sources.adSpendError,
      },
      series: (pageData?.daily || []).map((d) => ({ period: d.date, revenue: d.revenue })),
    }),
    [pageData],
  );

  const refresh = async () => {
    setRefreshing(true);
    try {
      await fetchMarketingReport({ ...range, refresh: true });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['marketing-report'] }),
        queryClient.invalidateQueries({ queryKey: ['marketing-fbads'] }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <TopBar
        title="Marketing Dashboard"
        subtitle="Ad spend measured against real orders"
        right={
          <>
            {pinnedCount > 0 && (
              <button
                type="button"
                onClick={() => setPinned({})}
                className="h-9 rounded-xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300"
              >
                Reset {pinnedCount} pinned section{pinnedCount === 1 ? '' : 's'}
              </button>
            )}
            <DateRangeFilter value={pageRange} onChange={setPageRange} />
            <RefreshButton onClick={refresh} spinning={refreshing} />
          </>
        }
      />

      <section className="mb-4">
        <KpiRow pageRange={pageRange} override={at('kpis')} onRange={pin('kpis')} />
      </section>

      {/* Seven-column tables (margins, per-ad) get two thirds of a row —
          squeezed into a third they scroll sideways and the columns that
          matter most, margin and ROAS, are the ones that fall off. */}
      <div className="mb-4 grid items-start gap-4 xl:grid-cols-3">
        <MonthToDate pageRange={pageRange} override={at('mtd')} onRange={pin('mtd')} />
        <OrdersSection
          pageRange={pageRange}
          override={at('orders')}
          onRange={pin('orders')}
          className="xl:col-span-2"
        />
      </div>

      <div className="mb-4 grid items-start gap-4 xl:grid-cols-3">
        <ProductMargins
          pageRange={pageRange}
          override={at('products')}
          onRange={pin('products')}
          className="xl:col-span-2"
        />
        <ProfitAndLoss pageRange={pageRange} override={at('pnl')} onRange={pin('pnl')} />
      </div>

      <div className="mb-4 grid items-start gap-4 xl:grid-cols-3">
        <AdPerformance
          pageRange={pageRange}
          override={at('ads')}
          onRange={pin('ads')}
          className="xl:col-span-2"
        />
        <Funnel pageRange={pageRange} override={at('funnel')} onRange={pin('funnel')} />
      </div>

      <div className="mb-4 grid items-start gap-4 xl:grid-cols-3">
        <TrendChart
          pageRange={pageRange}
          override={at('trend')}
          onRange={pin('trend')}
          isDark={isDark}
          className="xl:col-span-2"
        />
        <NextSteps pageRange={pageRange} override={at('next')} onRange={pin('next')} />
      </div>

      <div className="mb-4">
        <DayByDay pageRange={pageRange} override={at('daily')} onRange={pin('daily')} />
      </div>

      {/* Facebook's own view, unchanged: campaigns, impressions, clicks,
          CTR, CPC — plus Meta's reported conversions. Kept below the real
          numbers so the two are never confused for each other. */}
      <FacebookAdsDashboard
        report={fbAds.data}
        loading={fbAds.isLoading}
        error={fbAds.error ? 'Could not load Facebook ad data.' : null}
        dashboard={fbDashboard}
        canManage
        onSettingsSaved={() => fbAds.refetch()}
      />
    </>
  );
}
