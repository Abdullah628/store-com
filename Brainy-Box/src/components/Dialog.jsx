import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AlertTriangle, Info, HelpCircle, X } from 'lucide-react';
import clsx from 'clsx';

const DialogContext = createContext(null);

const VARIANTS = {
  danger: {
    Icon: AlertTriangle,
    accent: 'text-rose-500',
    ring: 'ring-rose-500/20',
    button:
      'bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700',
  },
  info: {
    Icon: Info,
    accent: 'text-sky-500',
    ring: 'ring-sky-500/20',
    button:
      'bg-gradient-to-r from-sky-500 to-sky-600 hover:from-sky-600 hover:to-sky-700',
  },
  default: {
    Icon: HelpCircle,
    accent: 'text-emerald-500',
    ring: 'ring-emerald-500/20',
    button:
      'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700',
  },
};

export function DialogProvider({ children }) {
  const [state, setState] = useState(null);

  const open = useCallback((config) => {
    return new Promise((resolve) => {
      setState({ ...config, resolve });
    });
  }, []);

  const close = useCallback((result) => {
    setState((current) => {
      current?.resolve?.(result);
      return null;
    });
  }, []);

  const dialog = useMemo(
    () => ({
      /**
       * Returns Promise<boolean>. Resolves true if confirmed, false if
       * cancelled (button, Esc, or backdrop click).
       */
      confirm: ({
        title,
        message,
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        variant = 'default',
      }) =>
        open({
          type: 'confirm',
          title,
          message,
          confirmLabel,
          cancelLabel,
          variant,
        }),
      /**
       * Returns Promise<void>. Resolves when the user dismisses.
       */
      alert: ({ title, message, label = 'OK', variant = 'info' }) =>
        open({ type: 'alert', title, message, label, variant }),
      /**
       * Returns Promise<string|null>. Resolves with the typed value if
       * confirmed, or null if cancelled. `type` accepts native input types
       * (text, password, email, number…).
       */
      prompt: ({
        title,
        message,
        placeholder = '',
        defaultValue = '',
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        type = 'text',
        variant = 'default',
      }) =>
        open({
          type: 'prompt',
          title,
          message,
          placeholder,
          defaultValue,
          confirmLabel,
          cancelLabel,
          inputType: type,
          variant,
        }),
    }),
    [open],
  );

  // Esc key closes / cancels the dialog.
  useEffect(() => {
    if (!state) return;
    const handler = (e) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [state, close]);

  return (
    <DialogContext.Provider value={dialog}>
      {children}
      {state && <DialogModal state={state} onClose={close} />}
    </DialogContext.Provider>
  );
}

function DialogModal({ state, onClose }) {
  const v = VARIANTS[state.variant] || VARIANTS.default;
  const { Icon } = v;
  const [value, setValue] = useState(state.defaultValue || '');
  const isPrompt = state.type === 'prompt';

  const submitPrompt = (e) => {
    e?.preventDefault?.();
    onClose(value);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={() => onClose(isPrompt ? null : false)}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        className="animate-dialog-in relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950"
      >
        <button
          onClick={() => onClose(isPrompt ? null : false)}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X size={14} />
        </button>
        <form onSubmit={submitPrompt}>
          <div className="px-5 pb-5 pt-6">
            <div className="flex items-start gap-3">
              <div
                className={clsx(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/70 ring-1 backdrop-blur dark:bg-slate-900/60',
                  v.ring,
                  v.accent,
                )}
              >
                <Icon size={18} />
              </div>
              <div className="min-w-0 flex-1">
                {state.title && (
                  <div className="text-base font-bold text-slate-900 dark:text-white">
                    {state.title}
                  </div>
                )}
                {state.message && (
                  <div className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    {state.message}
                  </div>
                )}
                {isPrompt && (
                  <input
                    autoFocus
                    type={state.inputType || 'text'}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={state.placeholder || ''}
                    className="mt-3 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/60 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/40">
            {(state.type === 'confirm' || isPrompt) && (
              <button
                type="button"
                onClick={() => onClose(isPrompt ? null : false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-white dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {state.cancelLabel}
              </button>
            )}
            <button
              type={isPrompt ? 'submit' : 'button'}
              onClick={isPrompt ? undefined : () => onClose(true)}
              autoFocus={!isPrompt}
              className={clsx(
                'rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm transition',
                v.button,
              )}
            >
              {state.type === 'alert' ? state.label : state.confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error('useDialog must be used inside DialogProvider');
  return ctx;
}
