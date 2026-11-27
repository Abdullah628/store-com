const fmt = (n) =>
  new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(Number(n) || 0);

export default function TopProducts({ items }) {
  const max = Math.max(...items.map((i) => i.quantity), 1);

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4">
        <div className="font-semibold text-slate-900 dark:text-white">
          Top Selling Products
        </div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Best performers in the selected period
        </div>
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No sales in this period.
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item, i) => {
            // Show the average per-unit selling price and the per-unit
            // buying price side-by-side under each product. Both numbers
            // come from the same period as the headline above —
            // sell = revenue / qty, buy = cost / qty. When margin
            // goes negative, color it red so the operator notices.
            const sell = item.avgSellingPrice;
            const buy = item.avgBuyingPrice;
            const negativeMargin = sell != null && buy != null && sell < buy;
            return (
              <li key={item.productId} className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500/10 to-teal-500/10 text-xs font-bold text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300">
                    {i + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {item.sku || `#${item.productId}`} · {item.quantity} sold
                    </div>
                    {/* Per-unit sell vs FIFO buy. Tiny text so the row
                        stays compact; only renders when we have unit
                        prices (payload from the new backend shape). */}
                    {(sell != null || buy != null) && (
                      <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                        {sell != null && (
                          <>
                            Sells ৳{' '}
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              {fmt(sell)}
                            </span>
                          </>
                        )}
                        {sell != null && buy != null && (
                          <span className="mx-1 text-slate-400">·</span>
                        )}
                        {buy != null && (
                          <>
                            Buy ৳{' '}
                            <span
                              className={
                                negativeMargin
                                  ? 'font-semibold text-rose-600 dark:text-rose-400'
                                  : 'font-semibold text-slate-700 dark:text-slate-300'
                              }
                            >
                              {fmt(buy)}
                            </span>
                          </>
                        )}
                        {sell != null && buy != null && (
                          <span
                            className={`ml-1 ${
                              negativeMargin
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            ({negativeMargin ? '−' : '+'}৳
                            {fmt(Math.abs(sell - buy))}/unit)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    ৳ {new Intl.NumberFormat().format(item.revenue)}
                  </div>
                </div>
                <div className="ml-12 h-1.5 overflow-hidden rounded-full bg-slate-200/60 dark:bg-slate-800/60">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500"
                    style={{ width: `${(item.quantity / max) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
