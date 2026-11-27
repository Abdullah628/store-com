import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  Bell,
  Landmark,
  ShoppingBag,
  Mail,
  UserSquare2,
  Truck,
  Receipt,
  Wallet,
  Package,
  Boxes,
  Zap,
  Users as UsersIcon,
} from 'lucide-react';
import clsx from 'clsx';
import { useTheme } from '../hooks/useTheme.js';

const ToastContext = createContext(null);

let nextId = 0;

// Per-variant accent colour used by the animated glossy border.
const VARIANTS = {
  success: { Icon: CheckCircle2, color: '#10b981' },
  error:   { Icon: AlertCircle,  color: '#f43f5e' },
  info:    { Icon: Info,         color: '#0ea5e9' },
  default: { Icon: Bell,         color: '#94a3b8' },
};

// Feature-area icons. Pass `category: 'orders'` to override the variant
// icon with one that matches where the toast came from.
const CATEGORY_ICONS = {
  finance: Landmark,
  orders: ShoppingBag,
  email: Mail,
  customers: UserSquare2,
  deliveries: Truck,
  invoices: Receipt,
  expenses: Wallet,
  products: Package,
  lots: Boxes,
  automations: Zap,
  users: UsersIcon,
};

export function ToastProvider({ children }) {
  const { toastPosition } = useTheme();
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map()); // id → { timeoutId, remainingMs, startedAt }

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const tm = timers.current.get(id);
    if (tm) {
      clearTimeout(tm.timeoutId);
      timers.current.delete(id);
    }
  }, []);

  const arm = useCallback(
    (id, durationMs) => {
      if (durationMs <= 0) return;
      const timeoutId = setTimeout(() => dismiss(id), durationMs);
      timers.current.set(id, {
        timeoutId,
        remainingMs: durationMs,
        startedAt: Date.now(),
      });
    },
    [dismiss],
  );

  // Hover pause: clear the active timer + remember how much time was left.
  const pause = useCallback((id) => {
    const tm = timers.current.get(id);
    if (!tm) return;
    clearTimeout(tm.timeoutId);
    const elapsed = Date.now() - tm.startedAt;
    timers.current.set(id, {
      ...tm,
      timeoutId: null,
      remainingMs: Math.max(0, tm.remainingMs - elapsed),
    });
  }, []);

  // Hover end: re-arm with whatever time was left.
  const resume = useCallback(
    (id) => {
      const tm = timers.current.get(id);
      if (!tm || tm.timeoutId) return;
      arm(id, tm.remainingMs);
    },
    [arm],
  );

  const show = useCallback(
    (variant, message, opts = {}) => {
      const id = ++nextId;
      const duration = opts.duration ?? 4500;
      setToasts((list) => [
        ...list,
        {
          id,
          variant,
          message,
          title: opts.title || null,
          category: opts.category || null,
          icon: opts.icon || null,
        },
      ]);
      arm(id, duration);
      return id;
    },
    [arm],
  );

  const toast = useMemo(
    () => ({
      success: (msg, opts) => show('success', msg, opts),
      error: (msg, opts) => show('error', msg, opts),
      info: (msg, opts) => show('info', msg, opts),
      show: (msg, opts) => show('default', msg, opts),
      dismiss,
    }),
    [show, dismiss],
  );

  useEffect(() => {
    const tmap = timers.current;
    return () => {
      tmap.forEach(({ timeoutId }) => timeoutId && clearTimeout(timeoutId));
      tmap.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <ToastViewport
        toasts={toasts}
        position={toastPosition}
        onDismiss={dismiss}
        onPause={pause}
        onResume={resume}
      />
    </ToastContext.Provider>
  );
}

// Viewport position classes — controlled by the user's chosen toastPosition
// in the Appearance settings page. Defaults to top-center.
const POSITION_CLASSES = {
  'top-right':    'top-4 right-4 items-end',
  'top-left':     'top-4 left-4 items-start',
  'top-center':   'top-4 left-1/2 -translate-x-1/2 items-center',
  'bottom-right': 'bottom-4 right-4 items-end',
  'bottom-left':  'bottom-4 left-4 items-start',
};

function ToastViewport({ toasts, position, onDismiss, onPause, onResume }) {
  const cls = POSITION_CLASSES[position] || POSITION_CLASSES['top-center'];
  return (
    <div
      className={clsx(
        'pointer-events-none fixed z-[100] flex w-full max-w-md flex-col gap-2 px-4',
        cls,
      )}
    >
      {toasts.map((t) => (
        <ToastItem
          key={t.id}
          toast={t}
          onDismiss={() => onDismiss(t.id)}
          onMouseEnter={() => onPause(t.id)}
          onMouseLeave={() => onResume(t.id)}
        />
      ))}
    </div>
  );
}

function pickIcon(toast) {
  if (toast.icon) return toast.icon;
  if (toast.category && CATEGORY_ICONS[toast.category]) {
    return CATEGORY_ICONS[toast.category];
  }
  return (VARIANTS[toast.variant] || VARIANTS.default).Icon;
}

function ToastItem({ toast, onDismiss, onMouseEnter, onMouseLeave }) {
  const v = VARIANTS[toast.variant] || VARIANTS.default;
  const Icon = pickIcon(toast);
  // Animated glossy border — applies only to success and error so info /
  // default stay quiet. The border is a moving conic gradient inside a
  // 1px frame; the toast body sits in an inner rounded rect over it.
  const animated = toast.variant === 'success' || toast.variant === 'error';
  const borderColor = v.color;

  return (
    <div
      role="status"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={clsx(
        'pointer-events-auto relative w-full overflow-hidden rounded-2xl text-sm shadow-[0_20px_70px_-20px_rgba(0,0,0,0.45)]',
        'animate-toast-in',
      )}
    >
      {/* Animated border (only for success / error). The spinning conic
          gradient sits in this absolute layer; the body card sits on top
          via an inner padded rounded rect, leaving a 1.5px coloured frame. */}
      {animated && (
        <span
          aria-hidden
          className="absolute inset-0 rounded-2xl"
          style={{
            background: `conic-gradient(from var(--toast-angle, 0deg),
              ${borderColor}00 0deg,
              ${borderColor}cc 90deg,
              ${borderColor}ff 180deg,
              ${borderColor}cc 270deg,
              ${borderColor}00 360deg)`,
            animation: 'toast-rotate 2.5s linear infinite',
          }}
        />
      )}

      {/* Body card — sits inside the border frame */}
      <div
        className={clsx(
          'relative flex items-center gap-3 rounded-2xl px-4 py-3 text-slate-900 ring-1 dark:text-white',
          animated ? 'm-[1.5px]' : '',
          'bg-white/85 ring-white/40',
          'dark:bg-slate-900/85 dark:ring-white/10',
        )}
        style={{
          WebkitBackdropFilter: 'blur(40px) saturate(200%)',
          backdropFilter: 'blur(40px) saturate(200%)',
        }}
      >
        {/* Top inner highlight */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/15"
        />

        <Icon
          size={18}
          className="shrink-0"
          style={{ color: borderColor }}
        />

        <div className="min-w-0 flex-1">
          {toast.title && (
            <div className="text-[13px] font-semibold leading-tight">
              {toast.title}
            </div>
          )}
          <div
            className={clsx(
              'leading-snug',
              toast.title
                ? 'mt-0.5 text-[12px] text-slate-700/90 dark:text-white/80'
                : 'text-[13px]',
            )}
          >
            {toast.message}
          </div>
        </div>

        <button
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-black/5 hover:text-slate-900 dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
