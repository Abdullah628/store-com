import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Phone,
  Mail,
  MapPin,
  Save,
  Plus,
  Baby,
  ClipboardList,
  Tag,
  StickyNote,
  User,
  ExternalLink,
  Ban,
  CheckCircle2,
  Trash2,
  RotateCcw,
  Pencil,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchCustomer,
  updateCustomer,
  addCustomerChild,
  updateCustomerChild,
  deleteCustomerChild,
  deleteCustomerApi,
  restoreCustomerApi,
  fetchCustomerSettings,
} from '../api/client.js';
import Spinner from './Spinner.jsx';
import { CustomerHeader, TAG_TONE } from './CustomerChip.jsx';
import { useToast } from './Toast.jsx';
import { samePhone } from '../utils/phone.js';
import { useDialog } from './Dialog.jsx';
import { formatDMY } from '../utils/datetime.js';
import DateInputDMY from './DateInputDMY.jsx';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
    Number(n) || 0,
  );

const TABS = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'children', label: 'Children', icon: Baby },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'tags', label: 'Tags', icon: Tag },
  { id: 'notes', label: 'Notes', icon: StickyNote },
];

const COMMON_TAGS = ['fraud', 'vip', 'wholesale', 'priority'];

export default function CustomerDetail({ customerId, onClose, onChanged }) {
  const toast = useToast();
  const dialog = useDialog();
  const navigate = useNavigate();
  const [tab, setTab] = useState('profile');
  const [data, setData] = useState(null); // { customer, orders }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const reload = async () => {
    setError(null);
    try {
      const d = await fetchCustomer(customerId);
      setData(d);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    }
  };

  useEffect(() => {
    if (customerId) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  if (!customerId) return null;
  const c = data?.customer;

  const onDelete = async () => {
    if (!c) return;
    const ok = await dialog.confirm({
      title: `Delete ${c.firstName || c.phone}?`,
      message:
        "This soft-deletes the customer. Their orders stay in WooCommerce, but the customer record is hidden and won't be auto-recreated when new orders arrive. You can restore them later from the Archive view.",
      variant: 'danger',
      confirmLabel: 'Delete customer',
    });
    if (!ok) return;
    setBusy('delete');
    try {
      await deleteCustomerApi(c.id);
      toast.success('Customer deleted');
      onChanged?.();
      onClose?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onRestore = async () => {
    if (!c) return;
    setBusy('restore');
    try {
      await restoreCustomerApi(c.id);
      toast.success('Customer restored');
      reload();
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="flex items-center justify-between px-5 py-4">
            <div className="min-w-0">
              <div className="text-lg font-bold text-slate-900 dark:text-white">
                {c ? `${c.firstName} ${c.lastName}`.trim() || c.phone : 'Loading…'}
              </div>
              <div className="text-xs text-slate-500">{c?.phone}</div>
              <div className="mt-1.5">
                <CustomerHeader customer={c} />
              </div>
            </div>
            <div className="flex items-center gap-1">
              {c &&
                (c.isDeleted ? (
                  <button
                    onClick={onRestore}
                    disabled={busy === 'restore'}
                    title="Restore this customer — they'll re-appear in the list and auto-sync on new orders"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                  >
                    {busy === 'restore' ? <Spinner size={12} /> : <RotateCcw size={12} />}
                    Restore
                  </button>
                ) : (
                  <button
                    onClick={onDelete}
                    disabled={busy === 'delete'}
                    title="Delete this customer — they will NOT auto-sync back from new orders"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    {busy === 'delete' ? <Spinner size={12} /> : <Trash2 size={12} />}
                    Delete
                  </button>
                ))}
              <button
                onClick={onClose}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex gap-1 px-5">
            {TABS.map((t) => {
              const Icon = t.icon;
              const count =
                t.id === 'children'
                  ? c?.children?.length || 0
                  : t.id === 'orders'
                    ? data?.orders?.length || 0
                    : null;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={clsx(
                    'inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-xs font-semibold transition',
                    tab === t.id
                      ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white',
                  )}
                >
                  <Icon size={12} />
                  {t.label}
                  {count != null && (
                    <span className="rounded-md bg-slate-200/60 px-1 py-0.5 text-[9px] dark:bg-slate-800">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
          {!c ? (
            <Spinner.Block label="Loading customer…" />
          ) : tab === 'profile' ? (
            <ProfileTab customer={c} onChanged={() => { reload(); onChanged?.(); }} />
          ) : tab === 'children' ? (
            <ChildrenTab customer={c} onChanged={() => { reload(); onChanged?.(); }} />
          ) : tab === 'orders' ? (
            <OrdersTab
              orders={data?.orders || []}
              onOpenOrder={(id) => {
                onClose?.();
                navigate('/orders', { state: { openOrderId: id } });
              }}
            />
          ) : tab === 'tags' ? (
            <TagsTab customer={c} onChanged={() => { reload(); onChanged?.(); }} />
          ) : (
            <NotesTab customer={c} onChanged={() => { reload(); onChanged?.(); }} />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Profile ───────────────────────────────────────────────────────────────
function buildProfileForm(customer) {
  const a = customer.billingAddress || {};
  return {
    firstName: customer.firstName || '',
    lastName: customer.lastName || '',
    email: customer.email || '',
    phone: customer.phone || '',
    address_1: a.address_1 || '',
    address_2: a.address_2 || '',
    city: a.city || '',
    state: a.state || '',
    postcode: a.postcode || '',
    country: a.country || 'BD',
  };
}

function ProfileTab({ customer, onChanged }) {
  const toast = useToast();
  const dialog = useDialog();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(() => buildProfileForm(customer));
  const [busy, setBusy] = useState(false);

  // Reset draft when the customer changes (e.g. drawer navigates).
  useEffect(() => {
    setForm(buildProfileForm(customer));
    setEditing(false);
  }, [customer]);

  // "Did the operator change the phone?" — compare on the last-10-digit
  // key so reformatting (+88, country code, spaces) doesn't trip the
  // confirmation dialog. Only a REAL different phone should warn.
  const phoneChanged = !samePhone(form.phone, customer.phone);
  const set = (k) => (e) =>
    setForm((f) => ({ ...f, [k]: e?.target?.value ?? e }));

  const cancel = () => {
    setForm(buildProfileForm(customer));
    setEditing(false);
  };

  const save = async () => {
    if (phoneChanged) {
      const ok = await dialog.confirm({
        title: 'Change phone number?',
        message:
          `Phone is the customer's unique identity key. Changing from ${customer.phone} to ${form.phone} means future orders from the OLD number won't merge into this record — they'll create a new customer. Continue?`,
        variant: 'danger',
        confirmLabel: 'Change phone',
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      // Reuse existing address keys to preserve other fields (e.g. company)
      const merged = {
        ...(customer.billingAddress || {}),
        first_name: form.firstName,
        last_name: form.lastName,
        phone: form.phone,
        email: form.email,
        address_1: form.address_1,
        address_2: form.address_2,
        city: form.city,
        state: form.state,
        postcode: form.postcode,
        country: form.country,
      };
      await updateCustomer(customer.id, {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone,
        billingAddress: merged,
      });
      toast.success('Saved');
      setEditing(false);
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  const fullAddress = (() => {
    const a = customer.billingAddress || {};
    return [a.address_1, a.address_2, a.city, a.state, a.postcode]
      .filter(Boolean)
      .join(', ');
  })();

  return (
    <div className="space-y-4">
      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Orders" value={customer.stats?.totalOrders || 0} />
        <Stat
          label="Total spent"
          value={`৳ ${fmt(customer.stats?.totalSpent)}`}
        />
        <Stat
          label="Avg order"
          value={`৳ ${fmt(customer.stats?.averageOrderValue)}`}
        />
        <Stat
          label="Cancel rate"
          value={`${Math.round((customer.stats?.cancelRate || 0) * 100)}%`}
          tone={
            customer.stats?.cancelRate >= 0.3
              ? 'rose'
              : customer.stats?.cancelRate >= 0.1
                ? 'amber'
                : 'emerald'
          }
        />
      </div>

      {editing ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="First name">
              <Input value={form.firstName} onChange={set('firstName')} />
            </Field>
            <Field label="Last name">
              <Input value={form.lastName} onChange={set('lastName')} />
            </Field>
            <Field label="Email">
              <Input type="email" value={form.email} onChange={set('email')} />
            </Field>
            <Field
              label={
                phoneChanged
                  ? 'Phone (identity key — changing)'
                  : 'Phone (identity key)'
              }
            >
              <Input
                value={form.phone}
                onChange={set('phone')}
                {...(phoneChanged
                  ? {
                      className:
                        'h-9 w-full rounded-lg border border-amber-400 bg-amber-50/40 px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-amber-400/40 dark:border-amber-700 dark:bg-amber-950/30 dark:text-slate-100',
                    }
                  : {})}
              />
              {phoneChanged && (
                <span className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                  Changing this rewrites the customer's identity key. Future
                  orders from the old number won't merge into this record.
                </span>
              )}
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="mb-2 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <MapPin size={11} /> Address
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field label="Street address">
                  <Input value={form.address_1} onChange={set('address_1')} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Address line 2 (optional)">
                  <Input value={form.address_2} onChange={set('address_2')} />
                </Field>
              </div>
              <Field label="City">
                <Input value={form.city} onChange={set('city')} />
              </Field>
              <Field label="District code">
                <Input
                  value={form.state}
                  onChange={set('state')}
                  placeholder="e.g. BD-13"
                />
              </Field>
              <Field label="Postcode">
                <Input value={form.postcode} onChange={set('postcode')} />
              </Field>
              <Field label="Country">
                <Input value={form.country} onChange={set('country')} />
              </Field>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
            >
              {busy ? <Spinner size={14} /> : <Save size={14} />}
              Save profile
            </button>
            <button
              onClick={cancel}
              disabled={busy}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          {/* Read-only view */}
          <div className="rounded-xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-2">
                <ReadRow icon={User} label="Name">
                  {`${customer.firstName || ''} ${customer.lastName || ''}`.trim() ||
                    '—'}
                </ReadRow>
                <ReadRow icon={Phone} label="Phone">
                  <span className="font-mono">{customer.phone}</span>
                  <span className="ml-1 text-[10px] text-slate-500">
                    · identity key
                  </span>
                </ReadRow>
                <ReadRow icon={Mail} label="Email">
                  {customer.email || (
                    <span className="text-slate-400">—</span>
                  )}
                </ReadRow>
                <ReadRow icon={MapPin} label="Address">
                  {fullAddress || (
                    <span className="text-slate-400">No address on file</span>
                  )}
                </ReadRow>
              </div>
              <button
                onClick={() => setEditing(true)}
                title="Edit profile and address"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil size={12} />
                Edit
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ReadRow({ icon: Icon, label, children }) {
  return (
    <div className="flex items-start gap-2 text-sm">
      <Icon size={13} className="mt-0.5 shrink-0 text-slate-400" />
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          {label}
        </div>
        <div className="text-slate-900 dark:text-white">{children}</div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = 'slate' }) {
  const toneCls = {
    slate: 'text-slate-900 dark:text-white',
    emerald: 'text-emerald-700 dark:text-emerald-300',
    amber: 'text-amber-700 dark:text-amber-300',
    rose: 'text-rose-700 dark:text-rose-300',
  }[tone];
  return (
    <div className="rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
      <div className={clsx('mt-0.5 text-base font-bold', toneCls)}>{value}</div>
    </div>
  );
}

// ─── Children ──────────────────────────────────────────────────────────────
function ChildrenTab({ customer, onChanged }) {
  const toast = useToast();
  const dialog = useDialog();
  const [editing, setEditing] = useState(null); // null | 'new' | child

  const onDelete = async (child) => {
    const ok = await dialog.confirm({
      title: `Remove ${child.name}?`,
      message: 'This is reversible — re-sync from WC orders to re-add the child if needed.',
      variant: 'danger',
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      await deleteCustomerChild(customer.id, child._id || child.id);
      toast.success('Removed');
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-end">
        <button
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white shadow-sm"
        >
          <Plus size={12} /> Add child
        </button>
      </div>
      {customer.children?.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
          No children yet.
        </div>
      ) : (
        <ul className="space-y-2">
          {customer.children.map((child) => (
            <li
              key={child._id || child.id}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300">
                <Baby size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-slate-900 dark:text-white">{child.name}</div>
                <div className="text-[11px] text-slate-500">
                  {child.gender || '—'}
                  {child.dob && ` · ${formatDMY(child.dob)}`}
                  {child.sourceOrderId && ' · auto from order'}
                </div>
                {child.notes && (
                  <div className="mt-0.5 text-[11px] italic text-slate-600 dark:text-slate-400">
                    {child.notes}
                  </div>
                )}
              </div>
              <button
                onClick={() => setEditing(child)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Save size={12} />
              </button>
              <button
                onClick={() => onDelete(child)}
                className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ChildModal
          customer={customer}
          child={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

function ChildModal({ customer, child, onClose, onSaved }) {
  const toast = useToast();
  const editing = !!child;
  const [form, setForm] = useState({
    name: child?.name || '',
    gender: child?.gender || '',
    dob: child?.dob ? new Date(child.dob).toISOString().slice(0, 10) : '',
    notes: child?.notes || '',
  });
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Name is required');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await updateCustomerChild(customer.id, child._id || child.id, form);
      } else {
        await addCustomerChild(customer.id, form);
      }
      onSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={save}
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {editing ? `Edit ${child.name}` : 'Add child'}
          </h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={16} />
          </button>
        </div>
        <div className="space-y-3 px-5 py-4">
          <Field label="Name" required>
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Gender">
              <select
                value={form.gender}
                onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">—</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Date of birth">
              <DateInputDMY
                value={form.dob}
                onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="Notes">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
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
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Save size={14} />}
            {editing ? 'Save' : 'Add child'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Orders ────────────────────────────────────────────────────────────────
function OrdersTab({ orders, onOpenOrder }) {
  if (!orders.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
        No orders found.
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {orders.map((o) => (
        <li
          key={o.id}
          className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/40 p-3 dark:border-slate-800 dark:bg-slate-900/40"
        >
          <div className="min-w-0 flex-1">
            <div className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
              #{o.number || o.id}
            </div>
            <div className="text-[11px] text-slate-500">
              {new Date(o.date_created).toLocaleDateString()} · {o.status}
            </div>
          </div>
          <div className="text-right">
            <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">
              ৳ {fmt(o.total)}
            </div>
          </div>
          <button
            onClick={() => onOpenOrder(o.id)}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ExternalLink size={12} />
          </button>
        </li>
      ))}
    </ul>
  );
}

// ─── Tags ──────────────────────────────────────────────────────────────────
function TagsTab({ customer, onChanged }) {
  const toast = useToast();
  const [manualTags, setManualTags] = useState(customer.manualTags || []);
  const [draft, setDraft] = useState('');
  const [isBlocked, setIsBlocked] = useState(customer.isBlocked || false);
  const [busy, setBusy] = useState(false);
  const [customTags, setCustomTags] = useState([]);

  // Pull company's operator-defined custom tags so we can show them as
  // quick-apply chips alongside the built-in common ones.
  useEffect(() => {
    fetchCustomerSettings()
      .then((r) => setCustomTags(r.settings?.customTags || []))
      .catch(() => {});
  }, []);

  const addTag = (raw) => {
    const t = raw.trim().toLowerCase().replace(/\s+/g, '_');
    if (!t) return;
    if (manualTags.includes(t)) return;
    setManualTags((arr) => [...arr, t]);
    setDraft('');
  };
  const removeTag = (t) =>
    setManualTags((arr) => arr.filter((x) => x !== t));

  const save = async () => {
    setBusy(true);
    try {
      await updateCustomer(customer.id, { manualTags, isBlocked });
      toast.success('Saved');
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Manual tags
        </div>
        <div className="mb-2 flex flex-wrap gap-1">
          {manualTags.length === 0 ? (
            <span className="text-xs text-slate-400">No manual tags yet</span>
          ) : (
            manualTags.map((t) => (
              <button
                key={t}
                onClick={() => removeTag(t)}
                title="Click to remove"
                className={clsx(
                  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                  TAG_TONE[t] ||
                    'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
                )}
              >
                {t}
                <X size={9} />
              </button>
            ))
          )}
        </div>
        <div className="flex items-center gap-1">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addTag(draft);
              }
            }}
            placeholder="Type a tag and press Enter"
            className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            onClick={() => addTag(draft)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Add
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          <span className="text-[10px] text-slate-500">Quick add:</span>
          {COMMON_TAGS.filter((t) => !manualTags.includes(t)).map((t) => (
            <button
              key={t}
              onClick={() => addTag(t)}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              + {t}
            </button>
          ))}
        </div>
        {customTags.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <span className="text-[10px] text-slate-500">Custom:</span>
            {customTags
              .filter((ct) => !manualTags.includes(ct.name))
              .map((ct) => (
                <button
                  key={ct.name}
                  onClick={() => addTag(ct.name)}
                  title={ct.description || ct.name}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  <span
                    className={clsx(
                      'inline-block h-1.5 w-1.5 rounded-full',
                      {
                        slate: 'bg-slate-500',
                        rose: 'bg-rose-500',
                        amber: 'bg-amber-500',
                        emerald: 'bg-emerald-500',
                        sky: 'bg-sky-500',
                        indigo: 'bg-indigo-500',
                        violet: 'bg-violet-500',
                        fuchsia: 'bg-fuchsia-500',
                        teal: 'bg-teal-500',
                      }[ct.color] || 'bg-slate-500',
                    )}
                  />
                  + {ct.name}
                </button>
              ))}
          </div>
        )}
        <p className="mt-2 text-[11px] text-slate-500">
          Tagging a customer as <strong>fraud</strong> drops their star rating
          to 1 and surfaces a Ban badge on every order they place.
        </p>
      </div>

      <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 dark:border-rose-900/60 dark:bg-rose-950/30">
        <label className="inline-flex items-center gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300">
          <input
            type="checkbox"
            checked={isBlocked}
            onChange={(e) => setIsBlocked(e.target.checked)}
            className="h-4 w-4 accent-rose-500"
          />
          <Ban size={14} />
          Block this customer
        </label>
        <p className="mt-1 text-[11px] text-rose-700/80 dark:text-rose-400/80">
          Blocked customers are flagged on every order they place. Future
          phases can use this to auto-reject orders or hide them from the
          shipping queue.
        </p>
      </div>

      <button
        onClick={save}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
      >
        {busy ? <Spinner size={14} /> : <Save size={14} />}
        Save tags
      </button>

      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/40">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Auto-applied tags
        </div>
        <div className="flex flex-wrap gap-1">
          {(customer.tags || [])
            .filter((t) => !manualTags.includes(t))
            .map((t) => (
              <span
                key={t}
                className={clsx(
                  'inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ring-1',
                  TAG_TONE[t] ||
                    'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
                )}
              >
                {t}
              </span>
            ))}
          {(customer.tags || []).filter((t) => !manualTags.includes(t)).length ===
            0 && (
            <span className="text-[10px] text-slate-400">
              No auto-tags yet. They appear after the next sync based on
              order history.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Notes ─────────────────────────────────────────────────────────────────
function NotesTab({ customer, onChanged }) {
  const toast = useToast();
  const [notes, setNotes] = useState(customer.notes || '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await updateCustomer(customer.id, { notes });
      toast.success('Saved');
      onChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <textarea
        rows={10}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Internal notes about this customer (never shown to them)…"
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      />
      <button
        onClick={save}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-500/30 disabled:opacity-60"
      >
        {busy ? <Spinner size={14} /> : <Save size={14} />}
        Save notes
      </button>
    </div>
  );
}

// ─── Atoms ─────────────────────────────────────────────────────────────────
function Field({ label, required, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
    </label>
  );
}

function Input({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      {...rest}
    />
  );
}
