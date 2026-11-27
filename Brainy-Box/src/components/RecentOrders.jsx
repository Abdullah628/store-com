import clsx from 'clsx';

const STATUS_STYLES = {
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

function formatDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export default function RecentOrders({ items }) {
  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <div className="font-semibold text-slate-900 dark:text-white">
            Recent Orders
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Last 10 orders in this period
          </div>
        </div>
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No orders yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr className="border-b border-slate-200/70 dark:border-slate-800/70">
                <th className="py-2 pr-4">Order</th>
                <th className="py-2 pr-4">Customer</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Date</th>
                <th className="py-2 pr-4 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((o) => (
                <tr
                  key={o.id}
                  className="border-b border-slate-100/60 last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                >
                  <td className="py-3 pr-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                    #{o.number}
                  </td>
                  <td className="py-3 pr-4">
                    <div className="font-medium text-slate-900 dark:text-white">
                      {o.customer || '—'}
                    </div>
                    {o.city && (
                      <div className="text-[11px] text-slate-500">{o.city}</div>
                    )}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={clsx(
                        'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize',
                        STATUS_STYLES[o.status] || STATUS_STYLES.pending,
                      )}
                    >
                      {o.status.replace('-', ' ')}
                    </span>
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-500">
                    {formatDate(o.date)}
                  </td>
                  <td className="py-3 pr-4 text-right font-semibold text-slate-900 dark:text-white">
                    ৳ {new Intl.NumberFormat().format(o.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
