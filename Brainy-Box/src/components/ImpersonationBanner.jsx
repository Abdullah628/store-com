import { useState } from 'react';
import { LogOut, ShieldAlert } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';

// Top banner shown whenever the current session is impersonating another
// user. Rendered above the scroll container in Layout.jsx so it always
// stays visible and never overlaps the TopBar (the TopBar is sticky
// inside <main> and now anchors to the top of <main>, which sits below
// this banner). Click "Stop" to swap back to the real user's token.
export default function ImpersonationBanner() {
  const { impersonating, user, stopImpersonation } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  if (!impersonating) return null;

  const onStop = async () => {
    setBusy(true);
    try {
      const real = await stopImpersonation();
      toast.success(`Returned to ${real.email}`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const real = impersonating.realUser;
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-b border-amber-300/60 bg-gradient-to-r from-amber-100/90 to-orange-100/90 px-4 py-2 text-xs font-semibold text-amber-900 shadow-sm dark:border-amber-700/60 dark:from-amber-900/40 dark:to-orange-900/40 dark:text-amber-200">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldAlert size={14} className="shrink-0" />
        <span className="truncate">
          Impersonating{' '}
          <strong>{user?.email || '—'}</strong>
          {real && (
            <span className="ml-1 opacity-70">
              · signed in as {real.email}
            </span>
          )}
        </span>
      </div>
      <button
        onClick={onStop}
        disabled={busy}
        aria-label="Stop impersonating"
        title="Stop impersonating"
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-400/60 bg-white/70 px-2 py-1 text-[11px] font-bold text-amber-900 shadow-sm hover:bg-white disabled:opacity-60 sm:px-2.5 dark:border-amber-600/60 dark:bg-slate-900/60 dark:text-amber-200 dark:hover:bg-slate-900"
      >
        {busy ? <Spinner size={11} /> : <LogOut size={11} />}
        {/* Mobile: just "Stop". Desktop: full label. */}
        <span className="sm:hidden">Stop</span>
        <span className="hidden sm:inline">Stop impersonating</span>
      </button>
    </div>
  );
}
