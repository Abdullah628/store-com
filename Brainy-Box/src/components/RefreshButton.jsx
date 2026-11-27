import { RefreshCw } from 'lucide-react';
import clsx from 'clsx';
import Spinner from './Spinner.jsx';

export default function RefreshButton({
  onClick,
  spinning = false,
  title = 'Refresh — fetch latest from source',
  className,
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={clsx(
        'inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white',
        className,
      )}
    >
      {spinning ? <Spinner size={15} /> : <RefreshCw size={15} />}
    </button>
  );
}
