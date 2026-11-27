import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  X,
  Save,
  Search,
  Trash2,
  KeyRound,
  UserCog,
  ShieldCheck,
  ShieldOff,
  LogIn,
  Activity,
  Building2,
  Eye,
  EyeOff,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchUsers,
  createUser,
  updateUser,
  resetUserPassword,
  deleteUser,
  fetchUserActivity,
  fetchCompanies,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { useNavigate } from 'react-router-dom';

const ROLE_TONE = {
  master: 'bg-fuchsia-500/15 text-fuchsia-700 ring-fuchsia-500/30 dark:text-fuchsia-300',
  owner: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  manager: 'bg-sky-500/15 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  staff: 'bg-slate-500/15 text-slate-700 ring-slate-500/30 dark:text-slate-300',
};

const ROLE_LABEL = {
  master: 'Master',
  owner: 'Owner',
  manager: 'Manager',
  staff: 'Staff',
};

export default function Users() {
  const { user: actor, isMaster, startImpersonation } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const dialog = useDialog();
  const [items, setItems] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [activityFor, setActivityFor] = useState(null);

  const load = async ({ refresh = false } = {}) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    try {
      const params = {};
      if (isMaster && companyFilter !== 'all') params.companyId = companyFilter;
      if (roleFilter !== 'all') params.role = roleFilter;
      if (query.trim()) params.q = query.trim();
      const r = await fetchUsers(params);
      setItems(r.items || []);
      if (isMaster && companies.length === 0) {
        try {
          const c = await fetchCompanies();
          setCompanies(c.items || c || []);
        } catch {
          // not critical
        }
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter, companyFilter]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => load({ refresh: true }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const onToggleActive = async (u) => {
    const next = !u.isActive;
    try {
      await updateUser(u.id, { isActive: next });
      toast.success(next ? `${u.email} activated` : `${u.email} deactivated`);
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onResetPassword = async (u) => {
    const pwd = await dialog.prompt({
      title: `Reset password for ${u.email}`,
      message: 'Enter the new password (8+ characters). Share it with the user securely.',
      placeholder: 'New password',
      confirmLabel: 'Reset',
      type: 'password',
    });
    if (!pwd) return;
    if (pwd.length < 8) {
      toast.error('Password must be at least 8 characters');
      return;
    }
    try {
      await resetUserPassword(u.id, pwd);
      toast.success(`Password reset for ${u.email}`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onDelete = async (u) => {
    const ok = await dialog.confirm({
      title: `Delete ${u.email}?`,
      message: 'This permanently removes the account. Activity log entries are preserved.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteUser(u.id);
      toast.success('Deleted');
      load({ refresh: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onImpersonate = async (u) => {
    const ok = await dialog.confirm({
      title: `Log in as ${u.name || u.email}?`,
      message:
        'You will be signed in as this user until you click "Stop impersonating". All actions during the session are logged against this user, with you recorded as the impersonator.',
      confirmLabel: 'Continue',
    });
    if (!ok) return;
    try {
      await startImpersonation(u.id);
      toast.success(`Now acting as ${u.email}`);
      navigate('/dashboard');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  return (
    <>
      <TopBar
        title="Users"
        subtitle={`${items.length} ${items.length === 1 ? 'user' : 'users'}`}
        right={
          <>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search email or name…"
                className="h-9 w-64 rounded-xl border border-slate-200 bg-white/70 pl-9 pr-3 text-sm backdrop-blur outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
            >
              <option value="all">All roles</option>
              {isMaster && <option value="master">Master</option>}
              <option value="owner">Owner</option>
              <option value="manager">Manager</option>
              <option value="staff">Staff</option>
            </select>
            {isMaster && (
              <select
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium backdrop-blur dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
              >
                <option value="all">All companies</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <RefreshButton onClick={() => load({ refresh: true })} spinning={refreshing} />
            <button
              onClick={() => setCreateOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/30"
            >
              <Plus size={13} />
              New user
            </button>
          </>
        }
      />

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height="h-16" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <UserCog size={32} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">No users match</div>
          <p className="mt-1 text-xs text-slate-500">Adjust filters or create a new user.</p>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  {isMaster && <th className="px-4 py-3">Company</th>}
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last login</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((u) => {
                  const isSelf = u.id === actor?.id;
                  return (
                    <tr
                      key={u.id}
                      className="border-b border-slate-100/60 transition last:border-0 hover:bg-slate-50/40 dark:border-slate-800/40 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {u.name || u.email}
                        </div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                            ROLE_TONE[u.role] || ROLE_TONE.staff,
                          )}
                        >
                          {ROLE_LABEL[u.role] || u.role}
                        </span>
                      </td>
                      {isMaster && (
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {u.company ? (
                            <span className="inline-flex items-center gap-1">
                              <Building2 size={10} />
                              {u.company.name}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                            u.isActive
                              ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                              : 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
                          )}
                        >
                          {u.isActive ? 'Active' : 'Deactivated'}
                        </span>
                        {u.passwordResetByAdmin && (
                          <div className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                            Password reset by admin
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <IconButton
                            onClick={() => setActivityFor(u)}
                            title="View activity"
                            tone="slate"
                          >
                            <Activity size={13} />
                          </IconButton>
                          {!isSelf && (
                            <IconButton
                              onClick={() => onImpersonate(u)}
                              title="Log in as this user"
                              tone="emerald"
                              disabled={!u.isActive || u.role === 'master'}
                            >
                              <LogIn size={13} />
                            </IconButton>
                          )}
                          <IconButton
                            onClick={() => onResetPassword(u)}
                            title="Reset password"
                            tone="amber"
                            disabled={isSelf}
                          >
                            <KeyRound size={13} />
                          </IconButton>
                          <IconButton
                            onClick={() => onToggleActive(u)}
                            title={u.isActive ? 'Deactivate' : 'Activate'}
                            tone={u.isActive ? 'rose' : 'emerald'}
                            disabled={isSelf}
                          >
                            {u.isActive ? <ShieldOff size={13} /> : <ShieldCheck size={13} />}
                          </IconButton>
                          <IconButton
                            onClick={() => onDelete(u)}
                            title="Delete"
                            tone="rose"
                            disabled={isSelf}
                          >
                            <Trash2 size={13} />
                          </IconButton>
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

      {createOpen && (
        <CreateUserModal
          isMaster={isMaster}
          companies={companies}
          actorCompanyId={actor?.companyId || null}
          onClose={() => setCreateOpen(false)}
          onSaved={() => {
            setCreateOpen(false);
            load({ refresh: true });
          }}
        />
      )}

      {activityFor && (
        <ActivityModal
          user={activityFor}
          onClose={() => setActivityFor(null)}
        />
      )}
    </>
  );
}

function IconButton({ children, tone = 'slate', disabled, ...rest }) {
  const tones = {
    slate: 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800',
    emerald: 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30',
    amber: 'text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-950/30',
    rose: 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30',
  };
  return (
    <button
      {...rest}
      disabled={disabled}
      className={clsx(
        'inline-flex h-8 w-8 items-center justify-center rounded-lg transition',
        tones[tone] || tones.slate,
        disabled && 'opacity-30 pointer-events-none',
      )}
    >
      {children}
    </button>
  );
}

function CreateUserModal({ isMaster, companies, actorCompanyId, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    email: '',
    name: '',
    password: '',
    role: 'manager',
    companyId: actorCompanyId || '',
  });
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.email.trim() || !form.password || form.password.length < 8) {
      toast.error('Email + password (8+ chars) required');
      return;
    }
    if (isMaster && form.role !== 'master' && !form.companyId) {
      toast.error('Pick a company for non-master roles');
      return;
    }
    setBusy(true);
    try {
      await createUser({
        email: form.email.trim().toLowerCase(),
        name: form.name.trim(),
        password: form.password,
        role: form.role,
        companyId: form.role === 'master' ? null : form.companyId || actorCompanyId,
      });
      toast.success('User created');
      onSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <form
        onSubmit={submit}
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">New user</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <Field label="Email">
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              required
            />
          </Field>
          <Field label="Name (optional)">
            <input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Field>
          <Field label="Initial password (8+ chars)">
            <div className="relative">
              <input
                type={showPwd ? 'text' : 'password'}
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 pr-9 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                required
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </Field>
          <Field label="Role">
            <select
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {isMaster && <option value="master">Master</option>}
              {isMaster && <option value="owner">Owner</option>}
              <option value="manager">Manager</option>
              <option value="staff">Staff</option>
            </select>
          </Field>
          {isMaster && form.role !== 'master' && (
            <Field label="Company">
              <select
                value={form.companyId}
                onChange={(e) => setForm((f) => ({ ...f, companyId: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                required
              >
                <option value="">— choose —</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Save size={14} />}
            Create user
          </button>
        </div>
      </form>
    </div>
  );
}

function ActivityModal({ user, onClose }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchUserActivity(user.id, { limit: 200 })
      .then((r) => setItems(r.items || []))
      .catch((e) => setError(e.response?.data?.error || e.message));
  }, [user.id]);

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Activity — {user.name || user.email}
            </h2>
            <p className="text-xs text-slate-500">Last 200 actions</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          ) : !items ? (
            <Spinner.Block label="Loading activity…" />
          ) : items.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">No activity recorded yet.</div>
          ) : (
            <ul className="space-y-1.5">
              {items.map((e) => (
                <li
                  key={e.id}
                  className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/40 p-2.5 text-xs dark:border-slate-800/60 dark:bg-slate-900/40"
                >
                  <div className="flex-1">
                    <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {e.action}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {e.method && (
                        <span className="font-mono">
                          {e.method} {e.path}
                        </span>
                      )}
                      {e.statusCode ? <span> · {e.statusCode}</span> : null}
                      {e.impersonatedById && (
                        <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          impersonated
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-slate-500">
                    {new Date(e.createdAt).toLocaleString()}
                    {e.ip && <div className="font-mono opacity-60">{e.ip}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>{label}</span>
      {children}
    </label>
  );
}
