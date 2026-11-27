import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Plus,
  KeyRound,
  ShieldCheck,
  ShieldOff,
  LogIn,
  Trash2,
  UserCog,
  Crown,
  Briefcase,
  Save,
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
} from '../api/client.js';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

// Drawer for the Companies page. Master picks a company, opens this, sees
// owners + managers, and can add/manage/impersonate without leaving the page.
export default function CompanyUsersDrawer({ company, onClose }) {
  const { user: actor, startImpersonation } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const dialog = useDialog();

  const [owners, setOwners] = useState([]);
  const [managers, setManagers] = useState([]);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(null); // 'owner' | 'manager' | 'staff' | null

  const reload = async () => {
    setLoading(true);
    try {
      const r = await fetchUsers({ companyId: company.id });
      const o = [];
      const m = [];
      const s = [];
      for (const u of r.items || []) {
        if (u.role === 'owner') o.push(u);
        else if (u.role === 'manager') m.push(u);
        else if (u.role === 'staff') s.push(u);
      }
      setOwners(o);
      setManagers(m);
      setStaff(s);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (company) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id]);

  const onImpersonate = async (u) => {
    const ok = await dialog.confirm({
      title: `Log in as ${u.name || u.email}?`,
      message:
        'You will see exactly what this user sees. All actions during the session are logged against them, with you recorded as the impersonator. Click "Stop impersonating" to return.',
      confirmLabel: 'Continue',
    });
    if (!ok) return;
    try {
      await startImpersonation(u.id);
      toast.success(`Now acting as ${u.email}`);
      onClose?.();
      navigate('/dashboard');
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onToggleActive = async (u) => {
    try {
      await updateUser(u.id, { isActive: !u.isActive });
      toast.success(u.isActive ? `${u.email} deactivated` : `${u.email} activated`);
      reload();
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
      message: 'This permanently removes the account.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteUser(u.id);
      toast.success('Deleted');
      reload();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  if (!company) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="min-w-0">
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {company.name}
            </div>
            <div className="text-xs text-slate-500">
              Manage owners, managers, and staff for this company.
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {loading ? (
            <Spinner.Block label="Loading users…" />
          ) : (
            <>
              <Section
                icon={Crown}
                title="Owners"
                hint="Approve purchases, manage capital, run finance."
                count={owners.length}
                onAdd={() => setCreating('owner')}
                addLabel="Add owner"
              >
                <UserList
                  users={owners}
                  actorId={actor?.id}
                  onImpersonate={onImpersonate}
                  onResetPassword={onResetPassword}
                  onToggleActive={onToggleActive}
                  onDelete={onDelete}
                  emptyHint="No owner yet — add one to enable Finance + approval flows."
                />
              </Section>

              <Section
                icon={Briefcase}
                title="Managers"
                hint="Create purchase requests, manage products, orders, deliveries."
                count={managers.length}
                onAdd={() => setCreating('manager')}
                addLabel="Add manager"
              >
                <UserList
                  users={managers}
                  actorId={actor?.id}
                  onImpersonate={onImpersonate}
                  onResetPassword={onResetPassword}
                  onToggleActive={onToggleActive}
                  onDelete={onDelete}
                  emptyHint="No manager yet — add one to handle day-to-day operations."
                />
              </Section>

              <Section
                icon={UserCog}
                title="Staff"
                hint="Read-mostly access. Add only if you need it."
                count={staff.length}
                onAdd={() => setCreating('staff')}
                addLabel="Add staff"
                collapsible
                defaultOpen={staff.length > 0}
              >
                <UserList
                  users={staff}
                  actorId={actor?.id}
                  onImpersonate={onImpersonate}
                  onResetPassword={onResetPassword}
                  onToggleActive={onToggleActive}
                  onDelete={onDelete}
                  emptyHint="No staff users."
                />
              </Section>
            </>
          )}
        </div>
      </div>

      {creating && (
        <CreateUserMini
          companyId={company.id}
          companyName={company.name}
          role={creating}
          onClose={() => setCreating(null)}
          onSaved={() => {
            setCreating(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  hint,
  count,
  onAdd,
  addLabel,
  children,
  collapsible = false,
  defaultOpen = true,
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          disabled={!collapsible}
          onClick={() => collapsible && setOpen((v) => !v)}
          className={clsx(
            'flex items-center gap-2 text-left',
            collapsible && 'hover:opacity-80',
          )}
        >
          <Icon size={14} className="text-emerald-500" />
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {title}{' '}
              <span className="ml-1 rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                {count}
              </span>
            </div>
            <div className="text-[11px] text-slate-500">{hint}</div>
          </div>
        </button>
        <button
          onClick={onAdd}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus size={11} />
          {addLabel}
        </button>
      </div>
      {(!collapsible || open) && children}
    </div>
  );
}

function UserList({
  users,
  actorId,
  onImpersonate,
  onResetPassword,
  onToggleActive,
  onDelete,
  emptyHint,
}) {
  if (users.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
        {emptyHint}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-slate-200/60 rounded-xl border border-slate-200 dark:divide-slate-800/60 dark:border-slate-800">
      {users.map((u) => {
        const self = u.id === actorId;
        return (
          <li key={u.id} className="flex items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-900 dark:text-white">
                {u.name || u.email}
              </div>
              <div className="text-[11px] text-slate-500">{u.email}</div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span
                  className={clsx(
                    'rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1',
                    u.isActive
                      ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                      : 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
                  )}
                >
                  {u.isActive ? 'Active' : 'Deactivated'}
                </span>
                {u.lastLoginAt && (
                  <span className="text-[10px] text-slate-500">
                    Last login {new Date(u.lastLoginAt).toLocaleDateString()}
                  </span>
                )}
                {u.passwordResetByAdmin && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400">
                    pwd reset
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {!self && (
                <IconButton
                  title="Login as"
                  onClick={() => onImpersonate(u)}
                  disabled={!u.isActive}
                  tone="emerald"
                >
                  <LogIn size={13} />
                </IconButton>
              )}
              <IconButton
                title="Reset password"
                onClick={() => onResetPassword(u)}
                disabled={self}
                tone="amber"
              >
                <KeyRound size={13} />
              </IconButton>
              <IconButton
                title={u.isActive ? 'Deactivate' : 'Activate'}
                onClick={() => onToggleActive(u)}
                disabled={self}
                tone={u.isActive ? 'rose' : 'emerald'}
              >
                {u.isActive ? <ShieldOff size={13} /> : <ShieldCheck size={13} />}
              </IconButton>
              <IconButton
                title="Delete"
                onClick={() => onDelete(u)}
                disabled={self}
                tone="rose"
              >
                <Trash2 size={13} />
              </IconButton>
            </div>
          </li>
        );
      })}
    </ul>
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

const ROLE_TITLE = {
  owner: 'Add owner',
  manager: 'Add manager',
  staff: 'Add staff',
};

function CreateUserMini({ companyId, companyName, role, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    email: '',
    name: '',
    password: '',
  });
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.email.trim() || !form.password || form.password.length < 8) {
      toast.error('Email + password (8+ chars) required');
      return;
    }
    setBusy(true);
    try {
      await createUser({
        email: form.email.trim().toLowerCase(),
        name: form.name.trim(),
        password: form.password,
        role,
        companyId,
      });
      toast.success(`${role} added to ${companyName}`);
      onSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <form
        onSubmit={submit}
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {ROLE_TITLE[role] || 'Add user'}
            </h2>
            <p className="text-xs text-slate-500">
              For <strong>{companyName}</strong>
            </p>
          </div>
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
            Create
          </button>
        </div>
      </form>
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
