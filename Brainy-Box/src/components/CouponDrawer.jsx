import { useEffect, useState } from 'react';
import { X, Save, Trash2 } from 'lucide-react';
import Spinner from './Spinner.jsx';
import TagSelect from './TagSelect.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import DateInputDMY from './DateInputDMY.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import {
  createCoupon,
  updateCoupon,
  deleteCoupon,
  fetchCustomers,
  fetchCustomerSettings,
  fetchCouponRedemptions,
  fetchCouponGeneratedCodes,
} from '../api/client.js';

// Same built-in tags + segment options AutomationFlowBuilder.jsx's audience
// editor uses — kept in sync manually since there's no shared constants
// module for them today.
const COMMON_TAGS = [
  { value: 'vip', label: 'vip', description: 'Top spender / platinum' },
  { value: 'repeat', label: 'repeat', description: '2+ completed orders' },
  { value: 'new', label: 'new', description: 'First-time customer' },
  { value: 'at_risk', label: 'at_risk', description: 'No order in 90 days' },
  { value: 'high_cancel', label: 'high_cancel', description: 'Cancel rate ≥ 30%' },
  { value: 'fraud', label: 'fraud', description: 'Manual fraud flag' },
  { value: 'high_value', label: 'high_value', description: 'AOV in top quartile' },
];
const SEGMENT_OPTIONS = [
  { value: 'bronze', label: 'Bronze', description: 'Default segment' },
  { value: 'silver', label: 'Silver', description: 'Spend tier 1' },
  { value: 'gold', label: 'Gold', description: 'Spend tier 2' },
  { value: 'platinum', label: 'Platinum', description: 'Top tier / VIP' },
];

const EMPTY_AUDIENCE = {
  segments: [],
  includeTags: [],
  excludeTags: [],
  minStarRating: 0,
  minLifetimeOrders: 0,
  includeBlocked: false,
  includeDeleted: false,
};

function emptyForm() {
  return {
    code: '',
    type: 'percentage',
    value: 10,
    description: '',
    internalNote: '',
    audience: { ...EMPTY_AUDIENCE },
    minOrderAmount: 0,
    maxLifetimeOrders: '',
    requireEmail: false,
    requirePhone: false,
    redemptionMode: 'unlimited',
    usageLimitTotalInput: '100',
    usageLimitPerCustomer: 1,
    startsAt: '',
    endsAt: '',
    assignedCustomerId: '',
    isPopupOffer: false,
    popupCodeMode: 'shared',
    isActive: true,
  };
}

// Derive the portal's 3-way redemption choice from the raw usageLimitTotal
// the backend stores — the inverse of buildPayload()'s mapping below.
function fromCoupon(c) {
  if (!c) return emptyForm();
  let redemptionMode = 'unlimited';
  let usageLimitTotalInput = '100';
  if (c.usageLimitTotal === 1) {
    redemptionMode = 'onetime';
  } else if (c.usageLimitTotal != null) {
    redemptionMode = 'limited';
    usageLimitTotalInput = String(c.usageLimitTotal);
  }
  return {
    code: c.code || '',
    type: c.type || 'percentage',
    value: c.value ?? 0,
    description: c.description || '',
    internalNote: c.internalNote || '',
    audience: { ...EMPTY_AUDIENCE, ...(c.audience || {}) },
    minOrderAmount: c.minOrderAmount || 0,
    maxLifetimeOrders: c.maxLifetimeOrders == null ? '' : String(c.maxLifetimeOrders),
    requireEmail: !!c.requireEmail,
    requirePhone: !!c.requirePhone,
    redemptionMode,
    usageLimitTotalInput,
    usageLimitPerCustomer: c.usageLimitPerCustomer ?? 1,
    startsAt: (c.startsAt || '').slice(0, 10),
    endsAt: (c.endsAt || '').slice(0, 10),
    assignedCustomerId: c.assignedCustomerId || '',
    isPopupOffer: !!c.isPopupOffer,
    popupCodeMode: c.popupCodeMode === 'unique' ? 'unique' : 'shared',
    isActive: c.isActive !== false,
  };
}

function buildPayload(form) {
  const usageLimitTotal =
    form.redemptionMode === 'onetime'
      ? 1
      : form.redemptionMode === 'limited'
        ? Math.max(1, Number(form.usageLimitTotalInput) || 1)
        : null;
  return {
    code: form.code.trim(),
    type: form.type,
    value: Number(form.value) || 0,
    description: form.description,
    internalNote: form.internalNote,
    audience: form.audience,
    minOrderAmount: Number(form.minOrderAmount) || 0,
    maxLifetimeOrders: form.maxLifetimeOrders === '' ? null : Number(form.maxLifetimeOrders),
    requireEmail: form.requireEmail,
    requirePhone: form.requirePhone,
    usageLimitTotal,
    usageLimitPerCustomer: Number(form.usageLimitPerCustomer) || 1,
    startsAt: form.startsAt || null,
    endsAt: form.endsAt || null,
    assignedCustomerId: form.assignedCustomerId || null,
    isPopupOffer: form.isPopupOffer,
    popupCodeMode: form.popupCodeMode,
    isActive: form.isActive,
  };
}

export default function CouponDrawer({ coupon, onClose, onSaved, onDeleted }) {
  const editing = !!coupon?.id;
  const toast = useToast();
  const dialog = useDialog();
  const [form, setForm] = useState(() => fromCoupon(coupon));
  const [saving, setSaving] = useState(false);
  const [customTags, setCustomTags] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [redemptions, setRedemptions] = useState(null); // null = not loaded yet
  const [redemptionsLoading, setRedemptionsLoading] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState(null); // null = not loaded yet
  const [generatedCodesLoading, setGeneratedCodesLoading] = useState(false);

  useEffect(() => {
    fetchCustomerSettings()
      .then((r) => {
        const tags = Array.isArray(r?.settings?.customTags) ? r.settings.customTags : [];
        setCustomTags(tags.map((t) => ({ value: t.name, label: t.name, description: t.description || '' })));
      })
      .catch(() => {});
    fetchCustomers({ perPage: 200 })
      .then((r) => setCustomers(r.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!editing) return;
    setRedemptionsLoading(true);
    fetchCouponRedemptions(coupon.id)
      .then((r) => setRedemptions(r))
      .catch(() => setRedemptions({ items: [], summary: null }))
      .finally(() => setRedemptionsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, coupon?.id]);

  // Only a 'unique'-mode coupon ever spawns per-customer clones — skip the
  // call entirely for a 'shared' one, which can never have any.
  useEffect(() => {
    if (!editing || coupon?.popupCodeMode !== 'unique') return;
    setGeneratedCodesLoading(true);
    fetchCouponGeneratedCodes(coupon.id)
      .then((r) => setGeneratedCodes(r))
      .catch(() => setGeneratedCodes({ items: [] }))
      .finally(() => setGeneratedCodesLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, coupon?.id, coupon?.popupCodeMode]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setAudience = (key, value) =>
    setForm((f) => ({ ...f, audience: { ...f.audience, [key]: value } }));

  const handleSave = async () => {
    if (!form.code.trim()) {
      toast.error('A coupon code is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload(form);
      const saved = editing
        ? await updateCoupon(coupon.id, payload)
        : await createCoupon(payload);
      toast.success(editing ? `Coupon "${saved.code}" updated` : `Coupon "${saved.code}" created`);
      onSaved?.(saved);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await dialog.confirm({
      title: 'Delete coupon?',
      message: `"${coupon.code}" will stop working immediately. This can't be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCoupon(coupon.id);
      toast.success('Coupon deleted.');
      onDeleted?.(coupon.id);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Delete failed.');
    }
  };

  const customerOptions = customers.map((c) => ({
    value: c.id,
    label: `${c.name || c.phone || 'Unnamed'} · ${c.phone || ''}`,
  }));

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="text-lg font-bold text-slate-900 dark:text-white">
            {editing ? `Edit Coupon — ${coupon.code}` : 'New Coupon'}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <Section title="Basics">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Code" required>
                <Input
                  value={form.code}
                  onChange={(e) => set('code', e.target.value.toUpperCase())}
                  placeholder="WELCOME10"
                />
              </Field>
              <Field label="Type">
                <select
                  value={form.type}
                  onChange={(e) => set('type', e.target.value)}
                  className={inputCls}
                >
                  <option value="percentage">Percentage off</option>
                  <option value="fixed">Fixed amount off</option>
                  <option value="free_shipping">Free shipping</option>
                </select>
              </Field>
            </div>
            {form.type !== 'free_shipping' && (
              <Field label={form.type === 'percentage' ? 'Percent off' : 'Amount off (৳)'}>
                <Input
                  type="number"
                  min="0"
                  value={form.value}
                  onChange={(e) => set('value', e.target.value)}
                />
              </Field>
            )}
            <Field label="Description" hint="Optional — shown nowhere yet, for your own reference.">
              <Input value={form.description} onChange={(e) => set('description', e.target.value)} />
            </Field>
          </Section>

          <Section title="Eligibility">
            <p className="mb-2 text-[11px] text-slate-500">
              Leave everything below empty/off for &ldquo;anyone can use this.&rdquo;
              Every condition you set must ALL be true for a shopper to apply it.
            </p>
            <Field label="Segments">
              <TagSelect
                value={form.audience.segments}
                onChange={(v) => setAudience('segments', v)}
                options={SEGMENT_OPTIONS}
                placeholder="Any segment"
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Must have all tags">
                <TagSelect
                  value={form.audience.includeTags}
                  onChange={(v) => setAudience('includeTags', v)}
                  options={[...COMMON_TAGS, ...customTags]}
                  creatable
                  placeholder="Search or type…"
                />
              </Field>
              <Field label="Must NOT have any of">
                <TagSelect
                  value={form.audience.excludeTags}
                  onChange={(v) => setAudience('excludeTags', v)}
                  options={[...COMMON_TAGS, ...customTags]}
                  creatable
                  placeholder="Search or type…"
                  accent="rose"
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Min order amount (৳)">
                <Input
                  type="number"
                  min="0"
                  value={form.minOrderAmount}
                  onChange={(e) => set('minOrderAmount', e.target.value)}
                />
              </Field>
              <Field label="Min lifetime orders" hint="Loyal customers only">
                <Input
                  type="number"
                  min="0"
                  value={form.audience.minLifetimeOrders}
                  onChange={(e) => setAudience('minLifetimeOrders', Number(e.target.value) || 0)}
                />
              </Field>
              <Field label="Max lifetime orders" hint="Blank = no cap. 0 = new customers only">
                <Input
                  type="number"
                  min="0"
                  value={form.maxLifetimeOrders}
                  onChange={(e) => set('maxLifetimeOrders', e.target.value)}
                />
              </Field>
            </div>
            <div className="flex flex-wrap gap-4">
              <Checkbox
                checked={form.requireEmail}
                onChange={(v) => set('requireEmail', v)}
                label="Requires an email on the order"
              />
              <Checkbox
                checked={form.requirePhone}
                onChange={(v) => set('requirePhone', v)}
                label="Requires a phone on the order"
              />
            </div>
          </Section>

          <Section title="Redemption">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'onetime', label: 'One-time', hint: 'Used once, ever' },
                { id: 'limited', label: 'Limited', hint: 'Cap the total uses' },
                { id: 'unlimited', label: 'Unlimited', hint: 'No total cap' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => set('redemptionMode', opt.id)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                    form.redemptionMode === opt.id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="font-semibold">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.hint}</div>
                </button>
              ))}
            </div>
            {form.redemptionMode === 'limited' && (
              <Field label="Total redemptions allowed">
                <Input
                  type="number"
                  min="1"
                  value={form.usageLimitTotalInput}
                  onChange={(e) => set('usageLimitTotalInput', e.target.value)}
                />
              </Field>
            )}
            <Field label="Max uses per customer">
              <Input
                type="number"
                min="1"
                value={form.usageLimitPerCustomer}
                onChange={(e) => set('usageLimitPerCustomer', e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Starts (optional)">
                <DateInputDMY
                  value={form.startsAt}
                  onChange={(e) => set('startsAt', e.target.value)}
                />
              </Field>
              <Field label="Ends (optional)">
                <DateInputDMY value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
              </Field>
            </div>
          </Section>

          <Section title="Assignment">
            <Field label="Assign to one customer" hint="Only that customer can use this code.">
              <SearchableSelect
                options={customerOptions}
                value={form.assignedCustomerId}
                onChange={(v) => set('assignedCustomerId', v)}
                placeholder="Search customers…"
              />
            </Field>
            <Checkbox
              checked={form.isPopupOffer}
              onChange={(v) => set('isPopupOffer', v)}
              label="Eligible to be used as a cart-popup campaign's offer"
            />
            {form.isPopupOffer && (
              <div className="ml-6 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  {
                    id: 'shared',
                    label: 'One shared code for everyone',
                    hint: 'Simple — this code IS the redemption count.',
                  },
                  {
                    id: 'unique',
                    label: 'A unique code per person',
                    hint: "Anti-sharing — can't be posted/leaked and reused by strangers.",
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => set('popupCodeMode', opt.id)}
                    className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                      form.popupCodeMode === opt.id
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-semibold">{opt.label}</div>
                    <div className="text-[10px] opacity-75">{opt.hint}</div>
                  </button>
                ))}
              </div>
            )}
            <Checkbox checked={form.isActive} onChange={(v) => set('isActive', v)} label="Active" />
          </Section>

          {editing && coupon?.popupCodeMode === 'unique' && (
            <Section title="Generated codes">
              <p className="mb-2 text-[11px] text-slate-500">
                Every personal code this template has issued — each is its own
                one-time, single-customer coupon cloned from {coupon.code}.
              </p>
              {generatedCodesLoading ? (
                <div className="flex justify-center py-4">
                  <Spinner size={16} />
                </div>
              ) : (
                <GeneratedCodesPanel items={generatedCodes?.items} />
              )}
            </Section>
          )}

          {editing && (
            <Section title="Redemptions">
              {coupon?.popupCodeMode === 'unique' && (
                <p className="mb-2 text-[11px] text-slate-500">
                  Unique-code mode: {fmt(coupon.clonesIssued || 0)} personal code
                  {coupon.clonesIssued === 1 ? '' : 's'} issued so far — totals below cover
                  redemptions across all of them, not just this template.
                </p>
              )}
              {redemptionsLoading ? (
                <div className="flex justify-center py-4">
                  <Spinner size={16} />
                </div>
              ) : (
                <RedemptionsPanel data={redemptions} />
              )}
            </Section>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-200/70 bg-white/80 px-5 py-3 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          {editing ? (
            <button
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:hover:bg-rose-950/30"
            >
              <Trash2 size={14} /> Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
            >
              {saving ? <Spinner size={14} /> : <Save size={14} />}
              {editing ? 'Save changes' : 'Create coupon'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mb-5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-3 text-[11px] font-bold uppercase tracking-widest text-slate-500">
        {title}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, required, hint, children }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </label>
      {children}
      {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

function Checkbox({ checked, onChange, label }) {
  return (
    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-emerald-500"
      />
      {label}
    </label>
  );
}

const inputCls =
  'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

function Input({ type = 'text', className = '', ...rest }) {
  return <input type={type} className={`${inputCls} ${className}`} {...rest} />;
}

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(n) || 0);

function redemptionCustomerLabel(r) {
  const c = r.customerId;
  const name = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : '';
  return name || c?.phone || 'Guest';
}

// Who actually used this coupon, on which orders, and for how much —
// summary is server-computed over the FULL redemption set, not just the
// (capped) list of rows shown below.
function RedemptionsPanel({ data }) {
  const items = data?.items || [];
  const summary = data?.summary;

  if (!summary || summary.redemptions === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-slate-700">
        Not used yet.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label="Redemptions" value={fmt(summary.redemptions)} />
        <StatTile label="Total spent" value={`৳${fmt(summary.totalSpent)}`} />
        <StatTile label="Discount given" value={`৳${fmt(summary.totalDiscount)}`} />
        <StatTile label="Avg order" value={`৳${fmt(summary.averageOrderValue)}`} />
      </div>
      <div className="max-h-56 space-y-1.5 overflow-y-auto">
        {items.map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-800"
          >
            <div className="min-w-0">
              <div className="truncate font-medium text-slate-800 dark:text-slate-100">
                {redemptionCustomerLabel(r)}
              </div>
              <div className="text-[10px] text-slate-500">
                {r.orderNumber ? `#${r.orderNumber}` : r.orderId} ·{' '}
                {new Date(r.createdAt).toLocaleDateString()}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="font-mono font-semibold text-slate-900 dark:text-white">
                ৳{fmt(r.orderTotal)}
              </div>
              <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                −৳{fmt(r.discountAmount)}
              </div>
            </div>
          </div>
        ))}
        {items.length < summary.redemptions && (
          <p className="pt-1 text-center text-[10px] text-slate-400">
            Showing the {items.length} most recent of {summary.redemptions}.
          </p>
        )}
      </div>
    </div>
  );
}

// Same status rule Coupons.jsx's list uses (isActive → endsAt → usage cap),
// duplicated locally rather than shared/imported since it's a few lines and
// a page component importing back from here would run the wrong direction.
function generatedCodeStatus(c) {
  if (!c.isActive) return { label: 'Disabled', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
  if (c.endsAt && new Date(c.endsAt) < new Date()) {
    return { label: 'Expired', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' };
  }
  if (c.usageLimitTotal != null && c.usedCount >= c.usageLimitTotal) {
    return { label: 'Used', cls: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300' };
  }
  return { label: 'Active', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' };
}

function generatedCodeCustomerLabel(c) {
  const cust = c.assignedCustomerId;
  const name = cust ? `${cust.firstName || ''} ${cust.lastName || ''}`.trim() : '';
  return name || cust?.phone || 'Unclaimed';
}

// The personal codes a 'unique'-mode template has spawned — one row per
// person the popup issued a code to, each its own one-time coupon.
function GeneratedCodesPanel({ items }) {
  const list = items || [];
  if (list.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-slate-700">
        No codes issued yet.
      </p>
    );
  }
  return (
    <div className="max-h-56 space-y-1.5 overflow-y-auto">
      {list.map((c) => {
        const status = generatedCodeStatus(c);
        return (
          <div
            key={c.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-800"
          >
            <div className="min-w-0">
              <div className="truncate font-mono font-semibold text-slate-900 dark:text-white">
                {c.code}
              </div>
              <div className="truncate text-[10px] text-slate-500">
                {generatedCodeCustomerLabel(c)} ·{' '}
                {new Date(c.createdAt).toLocaleDateString()}
              </div>
            </div>
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${status.cls}`}
            >
              {status.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function StatTile({ label, value }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-900">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="font-mono text-sm font-bold text-slate-900 dark:text-white">{value}</div>
    </div>
  );
}
