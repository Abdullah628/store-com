import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  ChevronDown,
  Check,
  Plus,
  LogOut as ExitIcon,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';
import { fetchCompanies } from '../api/client.js';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';

// Master-only switcher. Shows a dropdown with every company plus an option
// to "Exit company mode" (returns the master to no-tenant state) and a
// shortcut to manage companies.
export default function CompanySwitcher() {
  const { isMaster, company, switchToCompany, exitCompany } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef(null);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    if (!isMaster) return;
    if (!open || items.length || loading) return;
    setLoading(true);
    fetchCompanies()
      .then((r) => setItems(r.items || []))
      .catch((e) => toast.error(e.response?.data?.error || e.message))
      .finally(() => setLoading(false));
  }, [open, isMaster, items.length, loading, toast]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!isMaster) return null;

  const onPick = async (c) => {
    if (busy) return;
    setBusy(true);
    try {
      await switchToCompany(c.id);
      toast.success(`Now viewing ${c.name}`);
      setOpen(false);
      navigate('/dashboard');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const onExit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await exitCompany();
      setOpen(false);
      navigate('/admin/companies');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const label = company ? company.name : 'Pick company';

  return (
    <div className="relative" ref={wrapRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        title={`${label} · Master`}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white/70 px-2 text-sm font-medium text-slate-700 backdrop-blur transition hover:bg-white hover:text-slate-900 xl:px-3 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
      >
        <Building2 size={14} className="text-emerald-500" />
        <span className="hidden max-w-[160px] truncate xl:inline">{label}</span>
        <span className="hidden rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 xl:inline dark:text-emerald-300">
          Master
        </span>
        <ChevronDown size={13} className="hidden text-slate-400 xl:inline" />
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-30 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90">
          <div className="border-b border-slate-200/70 px-3 py-2 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
            Switch company
          </div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {loading && (
              <li className="px-4 py-3">
                <Spinner.Block label="Loading…" size={20} className="!py-2" />
              </li>
            )}
            {!loading && items.length === 0 && (
              <li className="px-4 py-3 text-sm text-slate-500">
                No companies yet — create one.
              </li>
            )}
            {items.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => onPick(c)}
                  disabled={busy || !c.isActive}
                  className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm transition hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-slate-800/60 ${
                    company?.id === c.id ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-white">
                      {c.name}
                      {!c.isActive && (
                        <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                          inactive
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {c.slug}
                    </div>
                  </div>
                  {company?.id === c.id && (
                    <Check size={14} className="shrink-0 text-emerald-500" />
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-stretch border-t border-slate-200/70 dark:border-slate-800/70">
            <button
              onClick={() => {
                setOpen(false);
                navigate('/admin/companies');
              }}
              className="flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
            >
              <Plus size={13} />
              Manage companies
            </button>
            {company && (
              <>
                <div className="w-px bg-slate-200/70 dark:bg-slate-800/70" />
                <button
                  onClick={onExit}
                  disabled={busy}
                  className="flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
                >
                  <ExitIcon size={13} />
                  Exit company
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
