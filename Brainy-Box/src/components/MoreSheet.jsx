import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Package,
  Receipt,
  Wallet,
  Boxes,
  Building2,
  ClipboardList,
  Landmark,
  Users as UsersIcon,
  Mail,
  MessageSquare,
  Zap,
  Settings as SettingsIcon,
  Palette,
  Lock,
  LogOut,
  X,
  Download,
  BellRing,
  BellOff,
  Share,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { usePwaInstall } from '../hooks/usePwaInstall.jsx';
import { useBrowserNotifications } from '../hooks/useBrowserNotifications.jsx';
import { buildNavSections, ACCOUNT_ITEMS } from '../lib/nav.js';

// The four routes the bottom bar already shows as tabs — listing them
// again in the sheet would just be noise. Everything else in the nav
// belongs here, because a phone has no sidebar to fall back on.
const BOTTOM_NAV_ROUTES = ['/dashboard', '/orders', '/deliveries', '/customers'];


export default function MoreSheet({ open, onClose }) {
  const { user, isMaster, signOut } = useAuth();
  const role = user?.role;
  const location = useLocation();
  const pwa = usePwaInstall();
  const notify = useBrowserNotifications();

  // Close the sheet automatically when the route changes (e.g. operator
  // tapped an item inside). We do this here rather than in the click
  // handler so back/forward gestures close it too.
  useEffect(() => {
    if (open) onClose();
    // We intentionally don't depend on `open` — that would re-fire on
    // every open and immediately close.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Lock body scroll while the sheet is open so the sheet itself is the
  // only thing scrollable. Restore on close.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Escape to dismiss.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  // Same source as the desktop sidebar (lib/nav.js), so a page added
  // there is reachable on mobile without a second edit. Account pages
  // are appended because there's no user menu on a phone.
  const sections = buildNavSections({
    role,
    isMaster,
    exclude: BOTTOM_NAV_ROUTES,
    extraSections: [{ label: 'Account', items: ACCOUNT_ITEMS }],
  });

  return (
    <div className="fixed inset-0 z-50 flex flex-col lg:hidden">
      {/* Dim backdrop. Tap to dismiss. */}
      <div
        className="mobile-sheet-overlay flex-1 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      {/* The sheet itself. Padding-bottom reserves room above the bottom
       * nav so the last row doesn't sit behind it. */}
      <div
        className="mobile-sheet relative rounded-t-3xl border border-b-0 border-slate-200/70 bg-white shadow-2xl shadow-slate-950/20 dark:border-slate-800/70 dark:bg-slate-950"
        style={{ paddingBottom: 'calc(var(--bottom-nav-h) + 12px)' }}
      >
        <div className="flex items-center justify-between px-5 pb-2 pt-3">
          <div className="mx-auto h-1.5 w-10 rounded-full bg-slate-200 dark:bg-slate-700" />
        </div>
        <div className="flex items-center justify-between px-5 pb-2">
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            More
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-3 pb-2">
          {sections.map((sec) => (
            <div key={sec.label} className="px-2 py-2">
              <div className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {sec.label}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {sec.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={onClose}
                      className={({ isActive }) =>
                        clsx(
                          'group flex flex-col items-center justify-center gap-1.5 rounded-2xl px-2 py-3 text-center text-[11px] font-semibold transition active:scale-95',
                          isActive
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-800',
                        )
                      }
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white shadow-sm group-hover:shadow dark:bg-slate-800">
                        <Icon size={18} />
                      </span>
                      <span className="line-clamp-2 leading-tight">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}

          {/* App-level toggles — Install + Notifications. Each renders
              its own affordance depending on environment. */}
          <div className="mt-2 space-y-2 border-t border-slate-200/70 px-2 pt-3 dark:border-slate-800/70">
            {/* Install — native browser prompt where supported, copy
                fallback for iOS Safari ("Share → Add to Home Screen"). */}
            {pwa.isInstalled ? (
              <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 px-3 py-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                <Download size={16} />
                <span>Installed as app — enjoy!</span>
              </div>
            ) : pwa.canInstall ? (
              <button
                type="button"
                onClick={async () => {
                  await pwa.promptInstall();
                }}
                className="flex w-full items-center justify-between gap-3 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-teal-500/15 px-4 py-3 text-sm font-semibold text-emerald-700 transition active:scale-[0.98] dark:text-emerald-300"
              >
                <span className="flex items-center gap-2">
                  <Download size={16} /> Install Storix as app
                </span>
                <span className="text-[11px] opacity-70">Free</span>
              </button>
            ) : pwa.isIOS ? (
              <div className="flex items-start gap-3 rounded-2xl bg-slate-100/70 px-3 py-3 text-[12px] text-slate-700 dark:bg-slate-900/70 dark:text-slate-300">
                <Share size={16} className="mt-0.5 shrink-0" />
                <span>
                  To install on iPhone: tap the <strong>Share</strong> button
                  in Safari, then <strong>Add to Home Screen</strong>.
                </span>
              </div>
            ) : null}

            {/* System notifications — opt-in toggle. */}
            {notify.supported && (
              <button
                type="button"
                onClick={async () => {
                  if (notify.enabled) notify.disable();
                  else await notify.enable();
                }}
                disabled={notify.permission === 'denied'}
                className="flex w-full items-center justify-between gap-3 rounded-2xl bg-slate-100/70 px-4 py-3 text-sm font-semibold text-slate-700 transition active:scale-[0.98] disabled:opacity-60 dark:bg-slate-900/70 dark:text-slate-200"
              >
                <span className="flex items-center gap-2">
                  {notify.enabled ? (
                    <BellRing size={16} className="text-emerald-600" />
                  ) : (
                    <BellOff size={16} />
                  )}
                  {notify.permission === 'denied'
                    ? 'Notifications blocked by browser'
                    : notify.enabled
                      ? 'Notifications on'
                      : 'Enable notifications'}
                </span>
                <span
                  className={clsx(
                    'h-5 w-9 rounded-full p-0.5 transition',
                    notify.enabled
                      ? 'bg-emerald-500'
                      : 'bg-slate-300 dark:bg-slate-700',
                  )}
                >
                  <span
                    className={clsx(
                      'block h-4 w-4 rounded-full bg-white shadow transition-transform',
                      notify.enabled ? 'translate-x-4' : 'translate-x-0',
                    )}
                  />
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                signOut?.();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-600 transition active:scale-[0.98] dark:text-rose-400"
            >
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
