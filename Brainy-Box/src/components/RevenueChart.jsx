import { useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useTheme } from '../hooks/useTheme.js';

function fmtBDT(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return n;
}

/**
 * Money and order count sit on two different axes. Left to itself,
 * recharts gives each its own range, so the order axis's 0 lands at the
 * chart floor while the money axis's 0 floats higher whenever a day ran
 * at a loss — a zero-order day then looked like "−5k". Build both scales
 * here instead, on the SAME tick positions, so the two zeros share one
 * line and the gridlines serve both axes.
 */
function niceStep(range, parts = 5) {
  if (!(range > 0)) return 1000;
  const raw = range / parts;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}

function alignedScales(data = []) {
  const money = data.flatMap((d) => [d.revenue, d.expense, d.profit]).map(Number).filter(Number.isFinite);
  const min = Math.min(0, ...money);
  const max = Math.max(0, ...money);
  const step = niceStep(max - min);
  const lo = Math.floor(min / step) * step;
  // At least one step above zero, so the order bars always have room.
  const hi = Math.max(step, Math.ceil(max / step) * step);
  const below = Math.round(-lo / step);
  const above = Math.round(hi / step);

  // Whole-order steps, as many above zero as the money axis has.
  const maxOrders = Math.max(1, ...data.map((d) => Number(d.orders) || 0));
  const oStep = Math.max(1, Math.ceil(maxOrders / above));

  const range = (n0, n1, s) => Array.from({ length: n1 - n0 + 1 }, (_, i) => (n0 + i) * s);
  return {
    money: { domain: [lo, hi], ticks: range(-below, above, step) },
    orders: { domain: [-below * oStep, above * oStep], ticks: range(-below, above, oStep) },
  };
}

// Tooltip rows in reading order — the bars are drawn first (so they sit
// behind the areas), which would otherwise list Orders first.
const TOOLTIP_ORDER = ['revenue', 'expense', 'profit', 'orders'];

const LABELS = {
  revenue: 'Revenue',
  expense: 'Expense',
  profit: 'Net Profit',
  orders: 'Orders',
};

function CustomTooltip({ active, payload, label, isDark }) {
  if (!active || !payload?.length) return null;
  // Pull breakdown from the underlying data point so we can show what makes
  // up the expense (cost + delivery + manual + ads) inside the tooltip.
  const point = payload[0]?.payload || {};
  return (
    <div
      className="rounded-xl border px-3 py-2 text-xs shadow-xl backdrop-blur-xl"
      style={{
        background: isDark ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.92)',
        borderColor: isDark ? 'rgba(51,65,85,0.6)' : 'rgba(226,232,240,0.8)',
        color: isDark ? '#e2e8f0' : '#0f172a',
      }}
    >
      <div className="mb-1.5 font-semibold">{label}</div>
      {[...payload]
        .sort((a, b) => TOOLTIP_ORDER.indexOf(a.dataKey) - TOOLTIP_ORDER.indexOf(b.dataKey))
        .map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: p.color }}
          />
          <span className="text-slate-500">{LABELS[p.dataKey] || p.dataKey}:</span>
          <span className="font-semibold">
            {p.dataKey === 'orders'
              ? new Intl.NumberFormat().format(p.value)
              : `৳ ${new Intl.NumberFormat().format(p.value)}`}
          </span>
        </div>
      ))}
      {(point.productCost > 0 || point.deliveryCost > 0 || point.manualExpense > 0 || point.adSpend > 0) && (
        <div className="mt-1.5 border-t border-slate-200/50 pt-1.5 text-[11px] text-slate-500 dark:border-slate-700/50">
          Expense breakdown: cost ৳{fmtBDT(point.productCost || 0)} ·
          delivery ৳{fmtBDT(point.deliveryCost || 0)} ·
          manual ৳{fmtBDT(point.manualExpense || 0)}
          {point.adSpend > 0 && <> · ads ৳{fmtBDT(point.adSpend)}</>}
        </div>
      )}
    </div>
  );
}

export default function RevenueChart({ data, granularity }) {
  const { isDark } = useTheme();
  const grid = isDark ? '#1e293b' : '#e2e8f0';
  const tick = isDark ? '#64748b' : '#94a3b8';
  const scales = useMemo(() => alignedScales(data), [data]);

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="font-semibold text-slate-900 dark:text-white">
            Revenue · Expense · Net Profit
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {granularity === 'day' ? 'Daily breakdown' : 'Monthly breakdown'} · expense = product cost + delivery fees + manual expenses + ad spend
          </div>
        </div>
      </div>
      <div style={{ width: '100%', height: 320 }}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ left: -10, right: 10, top: 5 }}>
            <defs>
              <linearGradient id="grad-revenue" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity={0.45} />
                <stop offset="100%" stopColor="#6366f1" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="grad-expense" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.4} />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="grad-profit" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.5} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={grid} vertical={false} />
            <XAxis
              dataKey="period"
              stroke={tick}
              fontSize={11}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              yAxisId="money"
              stroke={tick}
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickFormatter={fmtBDT}
              domain={scales.money.domain}
              ticks={scales.money.ticks}
              interval={0}
            />
            {/* Order count is a different unit and a far smaller number —
                on the money scale it would flatline along the axis. Its
                own right-hand axis keeps the bars readable; its zero is
                pinned to the money zero (see alignedScales), and the
                below-zero ticks that alignment creates are left blank —
                there's no such thing as a negative order count. */}
            <YAxis
              yAxisId="orders"
              orientation="right"
              stroke={tick}
              fontSize={11}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
              width={34}
              domain={scales.orders.domain}
              ticks={scales.orders.ticks}
              interval={0}
              tickFormatter={(v) => (v < 0 ? '' : v)}
            />
            <Tooltip content={<CustomTooltip isDark={isDark} />} />
            <Legend
              iconType="circle"
              wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
              formatter={(value) => LABELS[value] || value}
            />
            {/* Orders as bars, drawn first so the money areas and their
                lines stay on top. A day with no orders simply has no bar. */}
            <Bar
              yAxisId="orders"
              dataKey="orders"
              fill="#f59e0b"
              fillOpacity={isDark ? 0.45 : 0.55}
              radius={[3, 3, 0, 0]}
              maxBarSize={18}
            />
            <Area
              yAxisId="money"
              type="monotone"
              dataKey="revenue"
              stroke="#6366f1"
              strokeWidth={2}
              fill="url(#grad-revenue)"
            />
            <Area
              yAxisId="money"
              type="monotone"
              dataKey="expense"
              stroke="#f43f5e"
              strokeWidth={2}
              fill="url(#grad-expense)"
            />
            <Area
              yAxisId="money"
              type="monotone"
              dataKey="profit"
              stroke="#10b981"
              strokeWidth={2}
              fill="url(#grad-profit)"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
