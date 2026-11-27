import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { useTheme } from '../../hooks/useTheme.js';
import SectionDateFilter from '../SectionDateFilter.jsx';
import { useTenantQuery } from '../../api/useTenantQuery.js';
import { fetchFacebookAdsDashboard, fetchDashboard } from '../../api/client.js';
import { makeMoney, pointsFor } from './format.js';
import {
  fmtInt,
  fmtDec,
  fmtCompact,
  axisLabel,
  fullLabel,
  tooltipShell,
} from '../../utils/chartFormat.js';

const FB = '#1877F2';
const GREEN = '#10b981';
const AMBER = '#f59e0b';
const INDIGO = '#6366f1';

function Card({ title, subtitle, children, filter, pinned, loading }) {
  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-slate-900 dark:text-white">{title}</div>
          {subtitle && <div className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>}
          {/* A chart on its own dates must say so, or it reads as part of
              the page's range and quietly contradicts the cards above. */}
          {pinned && (
            <div className="mt-0.5 text-[11px] font-semibold text-indigo-500">
              {pinned.startDate} → {pinned.endDate}
              {loading && <span className="ml-1 font-normal text-slate-400">loading…</span>}
            </div>
          )}
        </div>
        {filter}
      </div>
      {children}
    </div>
  );
}

/**
 * One chart's own date range.
 *
 * Null means "follow the dashboard filter", which is how every chart
 * starts — nothing is fetched until a chart is actually pinned. A pinned
 * chart re-reads Facebook for its own range, and the revenue-vs-spend
 * chart re-reads the store's revenue series too, so both halves of that
 * comparison always cover the same days.
 */
function useChartRange(override, { withRevenue = false } = {}) {
  const enabled = !!(override?.startDate && override?.endDate);
  const params = enabled
    ? { startDate: override.startDate, endDate: override.endDate }
    : null;

  const ads = useTenantQuery({
    queryKey: ['fb-ads-dashboard', params?.startDate || 'off', params?.endDate || 'off'],
    queryFn: () => fetchFacebookAdsDashboard(params || {}),
    enabled,
  });
  const dash = useTenantQuery({
    queryKey: ['dashboard', params?.startDate || 'off', params?.endDate || 'off'],
    queryFn: () => fetchDashboard(params || {}),
    enabled: enabled && withRevenue,
  });

  return {
    enabled,
    loading: ads.isLoading || (withRevenue && dash.isLoading),
    report: enabled ? ads.data : null,
    series: enabled && withRevenue ? dash.data?.series : null,
  };
}

function Tip({ active, payload, isDark, rows }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-xl" style={tooltipShell(isDark)}>
      <div className="mb-1.5 font-semibold">{fullLabel(p.period)}</div>
      {rows(p)
        .filter(Boolean)
        .map((r) => (
          <div key={r.label} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
            <span className="text-slate-500">{r.label}</span>
            <span className="ml-auto pl-4 font-semibold tabular-nums">{r.text}</span>
          </div>
        ))}
    </div>
  );
}

/** The four ad charts. `points` = daily (or monthly) ad rows, `series` = the
 *  dashboard's own revenue series, so spend can be laid against sales. */
export default function FacebookAdsCharts({ points, series, money, per, summary }) {
  const { isDark } = useTheme();
  // Per-chart date pins. Each chart keeps its own, so one can show
  // yesterday while the rest follow the dashboard's filter.
  const [pins, setPins] = useState({ spend: null, traffic: null, revenue: null, funnel: null });
  const pin = (id) => (range) => setPins((p) => ({ ...p, [id]: range }));
  const spendPin = useChartRange(pins.spend);
  const trafficPin = useChartRange(pins.traffic);
  const revenuePin = useChartRange(pins.revenue, { withRevenue: true });
  const funnelPin = useChartRange(pins.funnel);

  // A pinned chart reads its own report; everything else keeps using the
  // page's. `per` stays as the page computed it — the granularity only
  // decides whether points are grouped by day or month.
  const viewFor = (state) => {
    if (!state.enabled || !state.report) return null;
    return {
      points: pointsFor(state.report.daily, per === 'day' ? 'day' : 'month'),
      money: makeMoney(state.report),
      summary: state.report.summary,
      series: state.series,
    };
  };
  const spendView = viewFor(spendPin);
  const trafficView = viewFor(trafficPin);
  const revenueView = viewFor(revenuePin);
  const funnelView = viewFor(funnelPin);
  const grid = isDark ? '#1e293b' : '#e2e8f0';
  const tick = isDark ? '#64748b' : '#94a3b8';
  const cursor = { fill: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.18)' };

  // Store revenue for the same day/month as each ad row.
  const mergeRevenue = (pts, srs) => {
    const byPeriod = new Map((srs || []).map((s) => [s.period, s]));
    return (pts || []).map((p) => ({ ...p, revenue: byPeriod.get(p.period)?.revenue || 0 }));
  };
  const withRevenue = useMemo(() => mergeRevenue(points, series), [points, series]);
  // A pinned chart shows its own rows; the rest stay on the page's.
  const rowsFor = (view) => (view ? mergeRevenue(view.points, view.series) : withRevenue);
  const moneyFor = (view) => view?.money || money;

  const margin = { top: 6, right: 4, left: 0, bottom: 0 };
  const x = (
    <XAxis dataKey="period" stroke={tick} fontSize={11} tickLine={false} axisLine={false} tickFormatter={axisLabel} minTickGap={14} />
  );
  const yL = (fmt = fmtCompact) => (
    <YAxis yAxisId="l" stroke={tick} fontSize={11} tickLine={false} axisLine={false} width={46} tickFormatter={fmt} />
  );
  const yR = (fmt = fmtCompact) => (
    <YAxis yAxisId="r" orientation="right" stroke={tick} fontSize={11} tickLine={false} axisLine={false} width={34} tickFormatter={fmt} allowDecimals={false} />
  );
  const gridLines = <CartesianGrid strokeDasharray="3 3" stroke={grid} vertical={false} />;
  const legend = (items) => (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
      {items.map(([color, label]) => (
        <span key={label} className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card
        title={`Ad spend & purchases per ${per}`}
        subtitle="Bars = what you spent · line = purchases Meta counted"
        pinned={pins.spend}
        loading={spendPin.loading}
        filter={<SectionDateFilter value={pins.spend} onChange={pin('spend')} />}
      >
        <div style={{ width: '100%', height: 220 }} role="img" aria-label={`Ad spend and purchases per ${per}`}>
          <ResponsiveContainer>
            <ComposedChart data={rowsFor(spendView)} margin={margin}>
              {gridLines}
              {x}
              {yL()}
              {yR()}
              <Tooltip
                cursor={cursor}
                content={
                  <Tip
                    isDark={isDark}
                    rows={(p) => [
                      { label: 'Ad spend', color: FB, text: moneyFor(spendView).big(p.spend) },
                      { label: 'Purchases', color: GREEN, text: fmtInt(p.purchases) },
                      p.purchases > 0 ? { label: 'Cost / purchase', color: AMBER, text: moneyFor(spendView).unit(p.spend / p.purchases) } : null,
                    ]}
                  />
                }
              />
              <Bar yAxisId="l" dataKey="spend" fill={FB} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              <Line yAxisId="r" type="monotone" dataKey="purchases" stroke={GREEN} strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {legend([[FB, `Ad spend (${moneyFor(spendView).isBdt ? '৳' : moneyFor(spendView).prefix.trim()})`], [GREEN, 'Purchases']])}
      </Card>

      <Card
        title={`Impressions & link clicks per ${per}`}
        subtitle="Area = how many times ads were shown · line = clicks on the link"
        pinned={pins.traffic}
        loading={trafficPin.loading}
        filter={<SectionDateFilter value={pins.traffic} onChange={pin('traffic')} />}
      >
        <div style={{ width: '100%', height: 220 }} role="img" aria-label={`Impressions and link clicks per ${per}`}>
          <ResponsiveContainer>
            <ComposedChart data={rowsFor(trafficView)} margin={margin}>
              <defs>
                <linearGradient id="fb-grad-impr" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={INDIGO} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={INDIGO} stopOpacity={0} />
                </linearGradient>
              </defs>
              {gridLines}
              {x}
              {yL()}
              {yR()}
              <Tooltip
                cursor={{ stroke: tick, strokeOpacity: 0.4 }}
                content={
                  <Tip
                    isDark={isDark}
                    rows={(p) => [
                      { label: 'Impressions', color: INDIGO, text: fmtInt(p.impressions) },
                      { label: 'Link clicks', color: AMBER, text: fmtInt(p.linkClicks) },
                      { label: 'CTR', color: AMBER, text: `${fmtDec(p.ctr, 2)}%` },
                      p.linkClicks > 0 ? { label: 'CPC', color: FB, text: moneyFor(trafficView).unit(p.spend / p.linkClicks) } : null,
                    ]}
                  />
                }
              />
              <Area yAxisId="l" type="monotone" dataKey="impressions" stroke={INDIGO} strokeWidth={2} fill="url(#fb-grad-impr)" isAnimationActive={false} />
              <Line yAxisId="r" type="monotone" dataKey="linkClicks" stroke={AMBER} strokeWidth={2} dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {legend([[INDIGO, 'Impressions'], [AMBER, 'Link clicks']])}
      </Card>

      <Card
        title={`Store revenue & ad spend per ${per}`}
        subtitle="Revenue is all completed store orders that day — not only orders Meta claims"
        pinned={pins.revenue}
        loading={revenuePin.loading}
        filter={<SectionDateFilter value={pins.revenue} onChange={pin('revenue')} />}
      >
        <div style={{ width: '100%', height: 220 }} role="img" aria-label={`Store revenue and ad spend per ${per}`}>
          <ResponsiveContainer>
            <ComposedChart data={rowsFor(revenueView)} margin={margin}>
              {gridLines}
              {x}
              {yL()}
              {yR()}
              <Tooltip
                cursor={cursor}
                content={
                  <Tip
                    isDark={isDark}
                    rows={(p) => [
                      { label: 'Store revenue', color: INDIGO, text: `৳ ${fmtInt(p.revenue)}` },
                      { label: 'Ad spend', color: FB, text: moneyFor(revenueView).big(p.spend) },
                      moneyFor(revenueView).isBdt && p.spend > 0 ? { label: 'Revenue ÷ spend', color: GREEN, text: `${fmtDec(p.revenue / p.spend, 2)}x` } : null,
                    ]}
                  />
                }
              />
              {/* Revenue (৳, left axis) as bars; spend as a line on its own right
                  axis — the two differ ~10x in size, so one shared axis would
                  flatten the spend into nothing. */}
              <Bar yAxisId="l" dataKey="revenue" fill={INDIGO} fillOpacity={0.55} radius={[3, 3, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              <Line yAxisId="r" type="monotone" dataKey="spend" stroke={FB} strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        {legend([
          [INDIGO, 'Store revenue in ৳ (left axis)'],
          [FB, `Ad spend in ${moneyFor(revenueView).isBdt ? '৳' : moneyFor(revenueView).prefix.trim()} (right axis)`],
        ])}
        {!moneyFor(revenueView).isBdt && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            Spend is still in {moneyFor(revenueView).prefix.trim()} until you set an exchange rate — the two axes are different currencies.
          </p>
        )}
      </Card>

      {(funnelView?.summary || summary) && (
        <FunnelCard
          summary={funnelView?.summary || summary}
          pinned={pins.funnel}
          loading={funnelPin.loading}
          filter={<SectionDateFilter value={pins.funnel} onChange={pin('funnel')} />}
        />
      )}
    </div>
  );
}

/** Impressions → link clicks → … → purchases, with the step-to-step rate. */
function FunnelCard({ summary, pinned, loading, filter }) {
  const steps = [
    { label: 'Impressions', v: summary.impressions, from: null },
    { label: 'Link clicks', v: summary.linkClicks },
    { label: 'Landing page views', v: summary.landingPageViews },
    { label: 'Added to cart', v: summary.addToCart },
    { label: 'Started checkout', v: summary.checkouts },
    { label: 'Purchases', v: summary.purchases },
  ];
  const max = Math.max(1, ...steps.map((s) => s.v));
  // Impressions dwarf everything after them, so bar length is logarithmic —
  // the percentages carry the real step-to-step numbers.
  const width = (v) => (v > 0 ? Math.max(3, (Math.log10(v + 1) / Math.log10(max + 1)) * 100) : 0);

  return (
    <Card
      title="Conversion funnel"
      subtitle="How many people made it to each step (bar length is logarithmic)"
      pinned={pinned}
      loading={loading}
      filter={filter}
    >
      <div className="space-y-3">
        {steps.map((s, i) => {
          const prev = i > 0 ? steps[i - 1].v : 0;
          return (
            <div key={s.label}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">{s.label}</span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-white">{s.v > 0 ? fmtInt(s.v) : '—'}</span>
                  {i > 0 && s.v > 0 && prev > 0 && (
                    <span className="ml-2">{fmtDec((s.v / prev) * 100, prev > 1000 ? 2 : 1)}% of previous</span>
                  )}
                  {i > 0 && s.v === 0 && <span className="ml-2">not reported</span>}
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800/70">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${width(s.v)}%`, background: i === steps.length - 1 ? GREEN : FB, opacity: 1 - i * 0.09 }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
