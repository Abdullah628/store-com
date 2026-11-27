import clsx from 'clsx';
import { fmtInt, fmtDec } from '../../utils/chartFormat.js';

// Meta's `effective_status` → chip. Anything else (ARCHIVED, DELETED,
// WITH_ISSUES, IN_PROCESS…) is shown by its own name so nothing is hidden.
const STATUS = {
  ACTIVE: { label: 'Active', tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  PAUSED: { label: 'Paused', tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
};
function StatusChip({ status }) {
  if (!status) return null;
  const s = STATUS[status] || {
    label: status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
    tone: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  };
  return <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-semibold', s.tone)}>{s.label}</span>;
}

// 'OUTCOME_SALES' → 'Sales'
const objectiveLabel = (o) =>
  o ? o.replace(/^OUTCOME_/, '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '';

/**
 * Every campaign that delivered in the selected dates, biggest spender first,
 * with the account total as the last row. `share` bar = slice of total spend.
 */
export default function CampaignTable({ campaigns, summary, money }) {
  const totalSpend = summary?.spend || campaigns.reduce((s, c) => s + c.spend, 0);

  const cols = [
    ['Impressions', (c) => fmtInt(c.impressions)],
    ['Reach', (c) => fmtInt(c.reach)],
    ['Link clicks', (c) => fmtInt(c.linkClicks)],
    ['CTR', (c) => `${fmtDec(c.ctr, 2)}%`],
    ['CPC', (c) => money.unit(c.cpc)],
    ['Purchases', (c) => fmtInt(c.purchases)],
    ['Cost / purchase', (c) => money.unit(c.costPerPurchase)],
    ['ROAS', (c) => (c.roas > 0 ? `${fmtDec(c.roas, 2)}x` : '—')],
  ];

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3">
        <div className="font-semibold text-slate-900 dark:text-white">Campaigns</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Campaigns that spent in the selected dates · {campaigns.length} in total
        </div>
      </div>

      {campaigns.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">No campaign delivered in this date range.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-400 dark:border-slate-800">
                <th className="py-2 pr-4 font-medium">Campaign</th>
                <th className="py-2 pr-4 font-medium">Spend</th>
                {cols.map(([h]) => (
                  <th key={h} className="py-2 pr-4 text-right font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => {
                const share = totalSpend > 0 ? (c.spend / totalSpend) * 100 : 0;
                return (
                  <tr key={c.id || c.name} className="border-b border-slate-100 dark:border-slate-800/70">
                    <td className="py-2.5 pr-4">
                      <div className="flex items-center gap-2">
                        <span className="max-w-[260px] truncate font-medium text-slate-800 dark:text-slate-100" title={c.name}>
                          {c.name}
                        </span>
                        <StatusChip status={c.status} />
                      </div>
                      {c.objective && (
                        <div className="text-[10px] text-slate-400">{objectiveLabel(c.objective)}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      <div className="font-semibold tabular-nums text-slate-800 dark:text-slate-100">{money.big(c.spend)}</div>
                      <div className="mt-1 h-1 w-24 overflow-hidden rounded-full bg-slate-200/70 dark:bg-slate-800/70">
                        <div className="h-full rounded-full bg-[#1877F2]" style={{ width: `${share}%` }} />
                      </div>
                      <div className="text-[10px] text-slate-400">{fmtDec(share, 1)}% of spend</div>
                    </td>
                    {cols.map(([h, get]) => (
                      <td key={h} className="py-2.5 pr-4 text-right tabular-nums text-slate-600 dark:text-slate-300">
                        {get(c)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
            {summary && (
              <tfoot>
                <tr className="font-semibold text-slate-900 dark:text-white">
                  <td className="pt-3 pr-4">All campaigns</td>
                  <td className="pt-3 pr-4 tabular-nums">{money.big(summary.spend)}</td>
                  {cols.map(([h, get]) => (
                    <td key={h} className="pt-3 pr-4 text-right tabular-nums">
                      {get(summary)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  );
}
