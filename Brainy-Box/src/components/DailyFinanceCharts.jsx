import { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { useTheme } from '../hooks/useTheme.js';
import {
  fmtInt,
  fmtCompact,
  axisLabel,
  fullLabel,
  tooltipShell,
} from '../utils/chartFormat.js';

const COLOR = {
  revenue: '#6366f1',
  productCost: '#f59e0b',
  deliveryCost: '#0ea5e9',
  manualExpense: '#8b5cf6',
  adSpend: '#1877F2',
  up: '#10b981',
  down: '#f43f5e',
};

const money = (n) => `${n < 0 ? '−' : ''}৳ ${fmtInt(Math.abs(n))}`;
const SYNC_ID = 'daily-finance';

function PointTooltip({ active, payload, isDark, rows }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-xl"
      style={tooltipShell(isDark)}
    >
      <div className="mb-1.5 font-semibold">{fullLabel(p.period)}</div>
      {rows(p).map((r) => (
        <div key={r.label} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
          <span className="text-slate-500">{r.label}</span>
          <span className="ml-auto pl-4 font-semibold tabular-nums">{money(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

// One chart's header: what it is, its total, and a couple of at-a-glance
// numbers (average, best/worst bucket) so the shape of the bars has a scale.
function Head({ label, total, tone, facts, legend }) {
  return (
    <div className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
          {label}
        </div>
        <div className={`text-2xl font-bold tracking-tight tabular-nums ${tone}`}>{money(total)}</div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
        {legend}
        {facts.map((f) => (
          <span key={f.k}>
            {f.k} <span className="font-semibold tabular-nums text-slate-700 dark:text-slate-200">{f.v}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Dot({ color, children }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {children}
    </span>
  );
}

/**
 * Revenue, expenses and net profit as three separate bar charts, one bar per
 * day (per month on ranges over ~90 days — the backend picks). Hovering a day
 * on any chart lights it up on all three (recharts `syncId`).
 *
 * Every figure comes from the dashboard's own `series`, so the bars use the
 * same rules as the cards above them — with one honest difference, noted
 * under the charts: a monthly cost (rent, salaries) is spread evenly across
 * the days of its month, and the cards count the whole month's amount.
 */
export default function DailyFinanceCharts({ series, granularity, totals }) {
  const { isDark } = useTheme();
  const grid = isDark ? '#1e293b' : '#e2e8f0';
  const tick = isDark ? '#64748b' : '#94a3b8';
  const data = series || [];
  const per = granularity === 'day' ? 'day' : 'month';

  const s = useMemo(() => {
    const sum = (k) => data.reduce((t, d) => t + (d[k] || 0), 0);
    const n = data.length || 1;
    const pick = (k, dir) =>
      data.reduce((b, d) => (b == null || dir * d[k] > dir * b[k] ? d : b), null);
    return {
      revenue: sum('revenue'),
      expense: sum('expense'),
      profit: sum('profit'),
      productCost: sum('productCost'),
      deliveryCost: sum('deliveryCost'),
      manualExpense: sum('manualExpense'),
      adSpend: sum('adSpend'),
      n,
      bestRevenue: pick('revenue', 1),
      bestProfit: pick('profit', 1),
      worstProfit: pick('profit', -1),
      peakExpense: pick('expense', 1),
    };
  }, [data]);

  if (data.length === 0) {
    return (
      <div className="glass rounded-2xl p-5 text-sm text-slate-500 shadow-sm dark:text-slate-400">
        No orders or expenses in this date range.
      </div>
    );
  }

  // Monthly costs the bars don't carry: the cards count a whole month's rent
  // even when the range only covers part of that month.
  const outsideRange = Math.max(0, (totals?.manualExpense || 0) - s.manualExpense);
  const showAds = s.adSpend > 0;
  const common = { data, syncId: SYNC_ID, margin: { top: 6, right: 8, left: 0, bottom: 0 } };
  const yAxis = (
    <YAxis
      stroke={tick}
      fontSize={11}
      tickLine={false}
      axisLine={false}
      width={46}
      tickFormatter={fmtCompact}
    />
  );
  const xAxis = (show) => (
    <XAxis
      dataKey="period"
      stroke={tick}
      fontSize={11}
      tickLine={false}
      axisLine={false}
      tickFormatter={axisLabel}
      minTickGap={14}
      hide={!show}
    />
  );
  const gridLines = <CartesianGrid strokeDasharray="3 3" stroke={grid} vertical={false} />;
  const cursor = { fill: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.18)' };

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4">
        <div className="font-semibold text-slate-900 dark:text-white">
          {per === 'day' ? 'Daily' : 'Monthly'} revenue · expenses · net profit
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          One bar per {per} for the selected dates — point at a {per} and all three charts show it
        </div>
      </div>

      {/* Revenue */}
      <Head
        label="Revenue"
        total={s.revenue}
        tone="text-indigo-600 dark:text-indigo-400"
        facts={[
          { k: `Avg / ${per}`, v: money(s.revenue / s.n) },
          s.bestRevenue && s.bestRevenue.revenue > 0
            ? { k: 'Best', v: `${money(s.bestRevenue.revenue)} · ${axisLabel(s.bestRevenue.period)}` }
            : null,
        ].filter(Boolean)}
      />
      <div style={{ width: '100%', height: 150 }} role="img" aria-label={`Revenue per ${per}`}>
        <ResponsiveContainer>
          <BarChart {...common}>
            {gridLines}
            {xAxis(false)}
            {yAxis}
            <Tooltip
              cursor={cursor}
              content={
                <PointTooltip
                  isDark={isDark}
                  rows={(p) => [{ label: `Revenue · ${p.orders} order${p.orders === 1 ? '' : 's'}`, value: p.revenue, color: COLOR.revenue }]}
                />
              }
            />
            <Bar dataKey="revenue" fill={COLOR.revenue} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Expenses */}
      <div className="mt-5" />
      <Head
        label="Expenses"
        total={s.expense}
        tone="text-rose-600 dark:text-rose-400"
        legend={
          <>
            <Dot color={COLOR.productCost}>Product cost {money(s.productCost)}</Dot>
            <Dot color={COLOR.deliveryCost}>Delivery {money(s.deliveryCost)}</Dot>
            <Dot color={COLOR.manualExpense}>Manual {money(s.manualExpense)}</Dot>
            {showAds && <Dot color={COLOR.adSpend}>Ads {money(s.adSpend)}</Dot>}
          </>
        }
        facts={[{ k: `Avg / ${per}`, v: money(s.expense / s.n) }]}
      />
      <div style={{ width: '100%', height: 150 }} role="img" aria-label={`Expenses per ${per}`}>
        <ResponsiveContainer>
          <BarChart {...common}>
            {gridLines}
            {xAxis(false)}
            {yAxis}
            <Tooltip
              cursor={cursor}
              content={
                <PointTooltip
                  isDark={isDark}
                  rows={(p) =>
                    [
                      { label: 'Product cost', value: p.productCost, color: COLOR.productCost },
                      { label: 'Delivery', value: p.deliveryCost, color: COLOR.deliveryCost },
                      { label: 'Manual', value: p.manualExpense, color: COLOR.manualExpense },
                      showAds ? { label: 'Ad spend', value: p.adSpend, color: COLOR.adSpend } : null,
                      { label: 'Total', value: p.expense, color: COLOR.down },
                    ].filter(Boolean)
                  }
                />
              }
            />
            <Bar dataKey="productCost" stackId="e" fill={COLOR.productCost} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="deliveryCost" stackId="e" fill={COLOR.deliveryCost} maxBarSize={26} isAnimationActive={false} />
            <Bar dataKey="manualExpense" stackId="e" fill={COLOR.manualExpense} maxBarSize={26} isAnimationActive={false} />
            <Bar
              dataKey="adSpend"
              stackId="e"
              fill={COLOR.adSpend}
              radius={[3, 3, 0, 0]}
              maxBarSize={26}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Net profit */}
      <div className="mt-5" />
      <Head
        label={s.profit >= 0 ? 'Net profit' : 'Net loss'}
        total={s.profit}
        tone={s.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}
        facts={[
          { k: `Avg / ${per}`, v: money(s.profit / s.n) },
          s.bestProfit ? { k: 'Best', v: `${money(s.bestProfit.profit)} · ${axisLabel(s.bestProfit.period)}` } : null,
          s.worstProfit && s.worstProfit.profit < 0
            ? { k: 'Worst', v: `${money(s.worstProfit.profit)} · ${axisLabel(s.worstProfit.period)}` }
            : null,
        ].filter(Boolean)}
      />
      <div style={{ width: '100%', height: 170 }} role="img" aria-label={`Net profit per ${per}`}>
        <ResponsiveContainer>
          <BarChart {...common}>
            {gridLines}
            {xAxis(true)}
            {yAxis}
            <ReferenceLine y={0} stroke={tick} strokeOpacity={0.6} />
            <Tooltip
              cursor={cursor}
              content={
                <PointTooltip
                  isDark={isDark}
                  rows={(p) => [
                    { label: 'Revenue', value: p.revenue, color: COLOR.revenue },
                    { label: 'Expenses', value: -p.expense, color: COLOR.down },
                    { label: p.profit >= 0 ? 'Net profit' : 'Net loss', value: p.profit, color: p.profit >= 0 ? COLOR.up : COLOR.down },
                  ]}
                />
              }
            />
            <Bar dataKey="profit" radius={[3, 3, 3, 3]} maxBarSize={26} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.period} fill={d.profit >= 0 ? COLOR.up : COLOR.down} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 space-y-1 border-t border-slate-200/70 pt-3 text-[11px] leading-relaxed text-slate-500 dark:border-slate-700/50 dark:text-slate-400">
        <p>
          Expenses = product cost + delivery + manual expenses{showAds ? ' + Facebook ad spend' : ''}. Delivery
          fees come from Pathao as one total, so they are shared out across the {per}s by how many parcels
          went out on each.
        </p>
        {outsideRange > 1 && (
          <p>
            Monthly costs such as rent and salaries are spread evenly across their month.{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{money(outsideRange)}</span> of
            them belongs to days outside the selected dates — the cards above count it, these bars don&apos;t.
          </p>
        )}
      </div>
    </div>
  );
}
