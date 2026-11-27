import { AlertTriangle, X } from 'lucide-react';
import { useState } from 'react';
import { useMeta } from '../hooks/useMeta.js';

export default function ConnectionBanner() {
  const meta = useMeta();
  const [dismissed, setDismissed] = useState(false);
  if (!meta || dismissed) return null;
  const sources = meta.sources || {};
  const issues = [];
  if (sources.woo === 'down')
    issues.push({
      label: 'WooCommerce',
      hint: 'Site is unreachable (WAF / 403 / network). Disable hPanel bot protection or set MOCK_WOO=true in backend/.env.',
    });
  if (sources.pathao === 'down')
    issues.push({
      label: 'Pathao',
      hint: 'Could not issue a token. Check PATHAO_* credentials in backend/.env.',
    });
  if (!issues.length) return null;

  return (
    <div className="mb-4 rounded-2xl border border-amber-300/60 bg-amber-50/80 p-4 backdrop-blur dark:border-amber-900/60 dark:bg-amber-950/40">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <AlertTriangle size={14} />
        </div>
        <div className="flex-1 text-sm">
          <div className="font-semibold text-amber-900 dark:text-amber-200">
            Some data sources are unreachable — showing partial data.
          </div>
          <ul className="mt-1.5 space-y-0.5 text-xs text-amber-800 dark:text-amber-300">
            {issues.map((it) => (
              <li key={it.label}>
                <span className="font-semibold">{it.label}:</span> {it.hint}
              </li>
            ))}
          </ul>
        </div>
        <button
          onClick={() => setDismissed(true)}
          aria-label="Dismiss"
          className="rounded-lg p-1 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
