import { Beaker, Wifi, WifiOff } from 'lucide-react';
import clsx from 'clsx';

const STYLES = {
  live: {
    cls: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    icon: Wifi,
    label: 'Live',
  },
  mock: {
    cls: 'bg-amber-400/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    icon: Beaker,
    label: 'Demo',
  },
  down: {
    cls: 'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    icon: WifiOff,
    label: 'Offline',
  },
  unknown: {
    cls: 'bg-slate-500/10 text-slate-600 ring-slate-500/30 dark:text-slate-400',
    icon: WifiOff,
    label: '…',
  },
};

export default function SourcePill({ source, status, title }) {
  const s = STYLES[status] || STYLES.unknown;
  const Icon = s.icon;
  return (
    <span
      title={title || `${source}: ${s.label}`}
      className={clsx(
        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest ring-1',
        s.cls,
      )}
    >
      <Icon size={10} />
      <span>{source}</span>
      <span className="opacity-60">·</span>
      <span>{s.label}</span>
    </span>
  );
}
