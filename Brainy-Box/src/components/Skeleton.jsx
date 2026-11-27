import clsx from 'clsx';

export default function Skeleton({ className, height = 'h-4', width = 'w-full' }) {
  return (
    <div
      className={clsx(
        'relative overflow-hidden rounded-md bg-slate-200/60 dark:bg-slate-800/60',
        height,
        width,
        className,
      )}
    >
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/10" />
    </div>
  );
}
