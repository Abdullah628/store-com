// Brand-coloured loading spinner. Use this everywhere — never Loader2.
//
// Usage:
//   <Spinner size={20} />
//   <Spinner.Block label="Loading…" />     // centered block with label
//   <Spinner.Page />                       // full-screen overlay

const GRADIENT_ID = 'bb-spinner-grad';

export default function Spinner({ size = 20, className = '', strokeWidth }) {
  const stroke = strokeWidth ?? Math.max(2, Math.round(size / 9));
  const r = (size - stroke) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  // Three coloured arcs of equal length, spaced evenly — produces a
  // continuous rainbow ring instead of a single rotating dash. Works
  // because we layer three identical circles, each rotated 120deg with a
  // different gradient stop, all spinning together.
  const dashOn = circumference * 0.28;
  const dashGap = circumference - dashOn;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`animate-spin ${className}`}
      role="status"
      aria-label="Loading"
    >
      <defs>
        <linearGradient id={GRADIENT_ID} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1aa3a0" />
          <stop offset="50%" stopColor="#7bbf3a" />
          <stop offset="100%" stopColor="#f59e3b" />
        </linearGradient>
      </defs>
      {/* Faint rail behind the moving arc so it reads as a complete ring. */}
      <circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.12"
        strokeWidth={stroke}
      />
      <circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={`url(#${GRADIENT_ID})`}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${dashOn} ${dashGap}`}
      />
    </svg>
  );
}

// Centered block with an optional label — for "filling a card" loading state.
function Block({ label, size = 28, className = '' }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 py-10 text-slate-500 dark:text-slate-400 ${className}`}
    >
      <Spinner size={size} />
      {label && <div className="text-xs font-medium">{label}</div>}
    </div>
  );
}

// Full-screen frosted overlay — for app-boot.
function Page({ label }) {
  return (
    <div
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-3 bg-white/40 backdrop-blur-md dark:bg-slate-950/40"
      style={{
        WebkitBackdropFilter: 'blur(20px) saturate(160%)',
        backdropFilter: 'blur(20px) saturate(160%)',
      }}
    >
      <Spinner size={36} />
      {label && (
        <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
          {label}
        </div>
      )}
    </div>
  );
}

Spinner.Block = Block;
Spinner.Page = Page;
