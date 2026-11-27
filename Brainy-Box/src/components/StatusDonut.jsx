import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

const COLORS = {
  completed: '#10b981',
  processing: '#6366f1',
  'on-hold': '#f59e0b',
  pending: '#94a3b8',
  cancelled: '#ef4444',
  refunded: '#a855f7',
  failed: '#dc2626',
};

const fallback = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9', '#a855f7'];

export default function StatusDonut({ data }) {
  const total = data.reduce((s, d) => s + d.count, 0) || 1;

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4">
        <div className="font-semibold text-slate-900 dark:text-white">
          Orders by Status
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Distribution across order states
        </div>
      </div>
      <div className="flex items-center gap-6">
        <div style={{ width: 180, height: 180 }} className="relative shrink-0">
          <ResponsiveContainer>
            <PieChart>
              <Pie
                data={data}
                dataKey="count"
                nameKey="status"
                innerRadius={55}
                outerRadius={80}
                paddingAngle={2}
                stroke="none"
              >
                {data.map((entry, i) => (
                  <Cell
                    key={entry.status}
                    fill={COLORS[entry.status] || fallback[i % fallback.length]}
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: 'rgba(15,23,42,0.9)',
                  border: 'none',
                  borderRadius: 12,
                  color: '#ffff',
                  fontSize: 12,
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div className="text-2xl font-bold text-slate-900 dark:text-white">
              {total}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-slate-500">
              orders
            </div>
          </div>
        </div>
        <ul className="flex-1 space-y-2 text-sm">
          {data.map((entry, i) => (
            <li
              key={entry.status}
              className="flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{
                    background: COLORS[entry.status] || fallback[i % fallback.length],
                  }}
                />
                <span className="capitalize text-slate-700 dark:text-slate-300 truncate">
                  {entry.status.replace('-', ' ')}
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {entry.count}
                </span>
                <span className="text-slate-400">
                  {((entry.count / total) * 100).toFixed(0)}%
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
