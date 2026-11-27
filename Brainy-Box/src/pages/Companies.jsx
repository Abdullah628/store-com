import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Pencil,
  Power,
  Search,
  RefreshCw,
  Building2,
  ArrowRightCircle,
  Users,
} from 'lucide-react';
import Spinner from '../components/Spinner.jsx';
import {
  fetchCompanies,
  deleteCompany as apiDelete,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import CompanyForm from '../components/CompanyForm.jsx';
import CompanyUsersDrawer from '../components/CompanyUsersDrawer.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

export default function Companies() {
  const { isMaster, switchToCompany } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // null | 'new' | { ...company }
  const [usersFor, setUsersFor] = useState(null); // company whose users we're managing
  const navigate = useNavigate();
  const toast = useToast();
  const dialog = useDialog();

  const load = async () => {
    setLoading(true);
    try {
      const r = await fetchCompanies();
      setItems(r.items || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isMaster) load();
  }, [isMaster]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.wooUrl || '').toLowerCase().includes(q),
    );
  }, [items, query]);

  if (!isMaster) {
    return (
      <>
        <TopBar title="Companies" />
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
          This page is only available to master admins.
        </div>
      </>
    );
  }

  const onDeactivate = async (c) => {
    const ok = await dialog.confirm({
      title: `Deactivate ${c.name}?`,
      message:
        'Users in this company will no longer be able to log in. The data is kept and you can reactivate it later by editing.',
      confirmLabel: 'Deactivate',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiDelete(c.id);
      toast.success(`${c.name} deactivated`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onSwitch = async (c) => {
    try {
      await switchToCompany(c.id);
      toast.success(`Now viewing ${c.name}`);
      navigate('/dashboard');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const credSummary = (c) => {
    const woo = c.wooConsumerKeySet && c.wooConsumerSecretSet;
    const pathao = c.pathaoClientIdSet && c.pathaoClientSecretSet;
    const wp = c.wpAppPasswordSet;
    return { woo, pathao, wp };
  };

  return (
    <>
      <TopBar
        title="Companies"
        subtitle="Master-only · manage every tenant on the platform"
        right={
          <>
            <button
              onClick={load}
              aria-label="Refresh"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
            >
              {loading ? <Spinner size={15} /> : <RefreshCw size={15} />}
            </button>
            <button
              onClick={() => setEditing('new')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 transition hover:shadow-emerald-500/40"
            >
              <Plus size={14} />
              New company
            </button>
          </>
        }
      />

      <div className="glass mb-4 flex items-center gap-2 rounded-2xl px-4 py-3">
        <Search size={14} className="text-slate-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, slug, or store URL…"
          className="h-8 flex-1 bg-transparent text-sm outline-none"
        />
      </div>

      {loading ? (
        <Spinner.Block label="Loading companies…" />
      ) : filtered.length === 0 ? (
        <div className="glass flex flex-col items-center gap-2 rounded-2xl px-6 py-16 text-center text-slate-500 dark:text-slate-400">
          <Building2 size={28} className="opacity-60" />
          <div className="text-sm">
            {items.length === 0 ? 'No companies yet' : 'Nothing matches your search.'}
          </div>
          {items.length === 0 && (
            <button
              onClick={() => setEditing('new')}
              className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white"
            >
              <Plus size={13} /> Create the first company
            </button>
          )}
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead>
                <tr className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Woo URL</th>
                  <th className="px-4 py-3 font-medium">Credentials</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {filtered.map((c) => {
                  const cs = credSummary(c);
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-500/15 to-teal-500/15 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
                            <Building2 size={14} />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-white">
                              {c.name}
                            </div>
                            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {c.slug}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        <div className="max-w-[220px] truncate text-xs">
                          {c.wooUrl || (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <CredPill ok={cs.woo} label="Woo" />
                          <CredPill ok={cs.pathao} label="Pathao" />
                          <CredPill ok={cs.wp} label="WP" />
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {c.isActive ? (
                          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-300">
                            Active
                          </span>
                        ) : (
                          <span className="rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-500/20 dark:text-slate-400">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {c.isActive && (
                            <button
                              onClick={() => onSwitch(c)}
                              title="Switch into this company as master"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <ArrowRightCircle size={12} />
                              Switch in
                            </button>
                          )}
                          <button
                            onClick={() => setUsersFor(c)}
                            title="Manage owners & managers"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            <Users size={12} />
                            Users
                          </button>
                          <button
                            onClick={() => setEditing(c)}
                            title="Edit"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            <Pencil size={13} />
                          </button>
                          {c.isActive && (
                            <button
                              onClick={() => onDeactivate(c)}
                              title="Deactivate"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
                            >
                              <Power size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <CompanyForm
          company={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => load()}
        />
      )}

      {usersFor && (
        <CompanyUsersDrawer
          company={usersFor}
          onClose={() => setUsersFor(null)}
        />
      )}
    </>
  );
}

function CredPill({ ok, label }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
        ok
          ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300'
          : 'bg-slate-500/10 text-slate-500 ring-1 ring-slate-500/20'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          ok ? 'bg-emerald-500' : 'bg-slate-400'
        }`}
      />
      {label}
    </span>
  );
}
