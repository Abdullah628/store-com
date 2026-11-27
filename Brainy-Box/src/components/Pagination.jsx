import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';

function PageButton({ children, disabled, active, onClick }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-medium transition',
        active
          ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
          : 'border border-slate-200 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900',
        disabled && 'opacity-40 cursor-not-allowed',
      )}
    >
      {children}
    </button>
  );
}

export default function Pagination({
  page,
  totalPages,
  totalCount,
  label = 'items',
  onChange,
  className,
}) {
  if (totalPages <= 1) return null;
  return (
    <div className={clsx('mt-4 flex items-center justify-between', className)}>
      <div className="text-xs text-slate-500">
        Page {page} of {totalPages} · {totalCount} {label} total
      </div>
      <div className="flex items-center gap-1">
        <PageButton
          disabled={page === 1}
          onClick={() => onChange(Math.max(1, page - 1))}
        >
          <ChevronLeft size={13} />
        </PageButton>
        {Array.from({ length: Math.min(7, totalPages) }, (_, i) => {
          const start = Math.max(1, Math.min(page - 3, totalPages - 6));
          const p = start + i;
          if (p > totalPages) return null;
          return (
            <PageButton
              key={p}
              active={p === page}
              onClick={() => onChange(p)}
            >
              {p}
            </PageButton>
          );
        })}
        <PageButton
          disabled={page === totalPages}
          onClick={() => onChange(Math.min(totalPages, page + 1))}
        >
          <ChevronRight size={13} />
        </PageButton>
      </div>
    </div>
  );
}

export const DEFAULT_PAGE_SIZE = 20;

/** Helper to slice and reset state. Returns { pageRows, totalPages }. */
export function paginate(items, page, pageSize = DEFAULT_PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = items.slice((safePage - 1) * pageSize, safePage * pageSize);
  return { pageRows, totalPages };
}
