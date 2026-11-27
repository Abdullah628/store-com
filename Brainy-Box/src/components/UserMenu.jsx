import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User as UserIcon,
  LogOut,
  Building2,
  Settings as SettingsIcon,
  KeyRound,
  ChevronDown,
  Palette,
  Download,
  BellRing,
  BellOff,
  Code2,
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { usePwaInstall } from '../hooks/usePwaInstall.jsx';
import { useBrowserNotifications } from '../hooks/useBrowserNotifications.jsx';

// Dropdown trigger on the user avatar in the TopBar. Items navigate to the
// dedicated /profile, /settings, /change-password pages.
//   • Company profile  (disabled when no active company)
//   • Settings         (hidden for staff, disabled when no active company)
//   • Change password  (always available)
//   • Sign out
export default function UserMenu() {
  const { user, company, signOut } = useAuth();
  const pwa = usePwaInstall();
  const notify = useBrowserNotifications();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  // Click outside / Esc closes the dropdown.
  useEffect(() => {
    if (!open) return;
    const onClick = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  const isStaff = user.role === 'staff';
  const hasCompany = !!company;

  const go = (path) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/70 py-1 pl-1 pr-2 text-left backdrop-blur transition hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:hover:bg-slate-900"
      >
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          <UserIcon size={13} />
        </div>
        {/* Name + role only show on wide desktops (≥xl). Below that the
            menu collapses to avatar + chevron so the top bar fits in a
            single row on laptop widths. The dropdown panel still shows
            the full identity once opened. */}
        <div className="hidden xl:flex flex-col leading-tight">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {user.name || user.email}
          </span>
          <span className="text-[10px] uppercase tracking-widest text-slate-400">
            {user.role}
          </span>
        </div>
        <ChevronDown
          size={13}
          className={clsx('text-slate-400 transition', open && 'rotate-180')}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="animate-fade-in absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-950"
        >
          {/* Header — current identity */}
          <div className="border-b border-slate-200/70 px-4 py-3 dark:border-slate-800/70">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {user.name || user.email}
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {user.email}
            </div>
            {company && (
              <div className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
                <Building2 size={9} /> {company.name}
              </div>
            )}
            {!company && (
              <div className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300">
                No active company
              </div>
            )}
          </div>

          {/* Items */}
          <div className="py-1.5">
            <MenuItem
              icon={Building2}
              label="Company profile"
              hint={
                hasCompany
                  ? 'Logo, favicon, name, sender identity'
                  : 'Switch into a company first'
              }
              onClick={() => go('/profile')}
              disabled={!hasCompany}
            />
            {!isStaff && (
              <MenuItem
                icon={SettingsIcon}
                label="Settings"
                hint={
                  hasCompany
                    ? 'WooCommerce, Pathao, Email, WhatsApp, Facebook'
                    : 'Switch into a company first'
                }
                onClick={() => go('/settings')}
                disabled={!hasCompany}
              />
            )}
            <MenuItem
              icon={Palette}
              label="Appearance"
              hint="Theme, accent colour, component designs"
              onClick={() => go('/appearance')}
            />
            {!isStaff && (
              <MenuItem
                icon={Code2}
                label="Developers"
                hint={
                  hasCompany
                    ? 'Agent API docs, keys, and endpoints'
                    : 'Switch into a company first'
                }
                onClick={() => go('/developers')}
                disabled={!hasCompany}
              />
            )}
            <MenuItem
              icon={KeyRound}
              label="Change password"
              hint="Update your account password"
              onClick={() => go('/change-password')}
            />
          </div>

          {/* App-level toggles — Install + Notifications. Same controls
              that appear in the mobile More sheet, surfaced here for
              desktop users since the sidebar doesn't have a place for
              them. Items only render when they have something to do
              (canInstall, isInstalled, isIOS, or Notifications API). */}
          {(pwa.canInstall || pwa.isInstalled || pwa.isIOS || notify.supported) && (
            <div className="border-t border-slate-200/70 py-1.5 dark:border-slate-800/70">
              {pwa.isInstalled ? (
                <MenuItem
                  icon={Download}
                  label="Installed as app"
                  hint="Launch from your home screen / dock"
                  onClick={() => setOpen(false)}
                />
              ) : pwa.canInstall ? (
                <MenuItem
                  icon={Download}
                  label="Install Storix as app"
                  hint="Adds Storix to your home screen / start menu"
                  onClick={async () => {
                    setOpen(false);
                    await pwa.promptInstall();
                  }}
                />
              ) : pwa.isIOS ? (
                <MenuItem
                  icon={Download}
                  label="Install on iPhone"
                  hint="Safari → Share → Add to Home Screen"
                  onClick={() => setOpen(false)}
                />
              ) : null}

              {notify.supported && (
                <MenuItem
                  icon={notify.enabled ? BellRing : BellOff}
                  label={
                    notify.permission === 'denied'
                      ? 'Notifications blocked'
                      : notify.enabled
                        ? 'Notifications on'
                        : 'Enable notifications'
                  }
                  hint={
                    notify.permission === 'denied'
                      ? 'Re-enable in your browser site settings'
                      : notify.enabled
                        ? 'Click to turn off browser alerts'
                        : 'Get alerts for new orders & deliveries'
                  }
                  onClick={async () => {
                    if (notify.permission === 'denied') {
                      setOpen(false);
                      return;
                    }
                    if (notify.enabled) {
                      notify.disable();
                    } else {
                      await notify.enable();
                    }
                  }}
                  disabled={notify.permission === 'denied'}
                />
              )}
            </div>
          )}

          <div className="border-t border-slate-200/70 dark:border-slate-800/70">
            <MenuItem
              icon={LogOut}
              label="Sign out"
              onClick={signOut}
              tone="rose"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, label, hint, onClick, disabled, tone = 'slate' }) {
  const toneClass =
    tone === 'rose'
      ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30'
      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/60';
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'flex w-full items-start gap-3 px-4 py-2.5 text-left text-sm transition',
        toneClass,
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      <Icon size={15} className="mt-0.5 shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block font-medium">{label}</span>
        {hint && (
          <span className="block truncate text-[11px] font-normal text-slate-500 dark:text-slate-400">
            {hint}
          </span>
        )}
      </span>
    </button>
  );
}
