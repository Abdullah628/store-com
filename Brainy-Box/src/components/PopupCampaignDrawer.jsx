import { useEffect, useState } from 'react';
import { X, Save, Trash2 } from 'lucide-react';
import Spinner from './Spinner.jsx';
import TagSelect from './TagSelect.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import DateInputDMY from './DateInputDMY.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import {
  createPopupCampaign,
  updatePopupCampaign,
  deletePopupCampaign,
  fetchCoupons,
  fetchCustomerSettings,
} from '../api/client.js';

// Same built-in tags + segment options CouponDrawer.jsx's audience editor
// uses — duplicated per that file's established convention (no shared
// constants module for them today).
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
    name: '',
    headline: '',
    subheadline: '',
    buttonLabel: '',
    successMessage: '',
    successNote: '',
    continueLabel: '',
    couponId: '',
    targetVisitor: 'both',
    audience: { ...EMPTY_AUDIENCE },
    triggerMode: 'add_to_cart',
    delaySeconds: '8',
    priority: 0,
    startsAt: '',
    endsAt: '',
    isActive: true,
  };
}

function fromCampaign(c) {
  if (!c) return emptyForm();
  return {
    name: c.name || '',
    headline: c.headline || '',
    subheadline: c.subheadline || '',
    buttonLabel: c.buttonLabel || '',
    successMessage: c.successMessage || '',
    successNote: c.successNote || '',
    continueLabel: c.continueLabel || '',
    // The API returns the coupon populated, keyed `_id` (the campaign's
    // toJSON doesn't run the coupon's own id mapping).
    couponId: c.couponId?.id || c.couponId?._id || c.couponId || '',
    targetVisitor: c.targetVisitor || 'both',
    audience: { ...EMPTY_AUDIENCE, ...(c.audience || {}) },
    triggerMode: c.trigger?.mode || 'add_to_cart',
    delaySeconds: String(c.trigger?.delaySeconds || 8),
    priority: c.priority || 0,
    startsAt: (c.startsAt || '').slice(0, 10),
    endsAt: (c.endsAt || '').slice(0, 10),
    isActive: c.isActive !== false,
  };
}

function buildPayload(form) {
  return {
    name: form.name.trim(),
    headline: form.headline,
    subheadline: form.subheadline,
    buttonLabel: form.buttonLabel,
    successMessage: form.successMessage,
    successNote: form.successNote,
    continueLabel: form.continueLabel,
    couponId: form.couponId || null,
    targetVisitor: form.targetVisitor,
    audience: form.targetVisitor === 'unregistered' ? { ...EMPTY_AUDIENCE } : form.audience,
    trigger: {
      mode: form.triggerMode,
      delaySeconds: Math.max(1, Number(form.delaySeconds) || 8),
    },
    priority: Number(form.priority) || 0,
    startsAt: form.startsAt || null,
    endsAt: form.endsAt || null,
    isActive: form.isActive,
  };
}

export default function PopupCampaignDrawer({ campaign, onClose, onSaved, onDeleted }) {
  const editing = !!campaign?.id;
  const toast = useToast();
  const dialog = useDialog();
  const [form, setForm] = useState(() => fromCampaign(campaign));
  const [saving, setSaving] = useState(false);
  const [customTags, setCustomTags] = useState([]);
  const [coupons, setCoupons] = useState([]);

  useEffect(() => {
    fetchCustomerSettings()
      .then((r) => {
        const tags = Array.isArray(r?.settings?.customTags) ? r.settings.customTags : [];
        setCustomTags(tags.map((t) => ({ value: t.name, label: t.name, description: t.description || '' })));
      })
      .catch(() => {});
    fetchCoupons({ active: 'true' })
      .then((r) => setCoupons(r.items || []))
      .catch(() => {});
  }, []);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setAudience = (key, value) =>
    setForm((f) => ({ ...f, audience: { ...f.audience, [key]: value } }));

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('A campaign name is required.');
      return;
    }
    if (!form.couponId) {
      toast.error('Pick a coupon for this campaign to offer.');
      return;
    }
    setSaving(true);
    try {
      const payload = buildPayload(form);
      const saved = editing
        ? await updatePopupCampaign(campaign.id, payload)
        : await createPopupCampaign(payload);
      toast.success(editing ? `Campaign "${saved.name}" updated` : `Campaign "${saved.name}" created`);
      onSaved?.(saved);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await dialog.confirm({
      title: 'Delete campaign?',
      message: `"${campaign.name}" will stop showing immediately. This can't be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deletePopupCampaign(campaign.id);
      toast.success('Campaign deleted.');
      onDeleted?.(campaign.id);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Delete failed.');
    }
  };

  // The picker only lists active coupons; an edited campaign may still
  // point at an inactive one, which the campaign itself carries populated.
  const attached = campaign?.couponId;
  const selectedCoupon =
    coupons.find((c) => c.id === form.couponId) ||
    (attached?.type && (attached.id || attached._id) === form.couponId ? attached : null);
  const offerText = selectedCoupon ? offerLabel(selectedCoupon) : '';

  const couponOptions = coupons.map((c) => ({
    value: c.id,
    label: `${c.code} — ${c.type === 'free_shipping' ? 'Free shipping' : c.type === 'percentage' ? `${c.value}% off` : `৳${c.value} off`}`,
  }));

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="text-lg font-bold text-slate-900 dark:text-white">
            {editing ? `Edit Campaign — ${campaign.name}` : 'New Popup Campaign'}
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
            <Field label="Internal name" required hint="For your own reference — not shown to shoppers.">
              <Input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Welcome offer — everyone" />
            </Field>
            <Field label="Coupon to offer" required hint="The discount value/code shoppers get from this campaign.">
              <SearchableSelect
                options={couponOptions}
                value={form.couponId}
                onChange={(v) => set('couponId', v)}
                placeholder="Search coupons…"
              />
            </Field>
          </Section>

          <Section title="Popup text">
            <p className="text-[11px] text-slate-500">
              Leave a box blank to keep the built-in wording — shoppers then see it in their own
              language (Bangla or English). Anything you type is shown exactly as written. Type{' '}
              <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{offer}'}</code> to
              insert the coupon&apos;s value, e.g. &ldquo;Get {'{offer}'} on your first order&rdquo;.
            </p>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_260px]">
              <div className="space-y-3">
                <Field label="Headline" hint={`Blank shows the discount itself — "${offerText || '10% OFF'}".`}>
                  <Input
                    value={form.headline}
                    maxLength={150}
                    onChange={(e) => set('headline', e.target.value)}
                    placeholder={offerText || '10% OFF'}
                  />
                </Field>
                <Field label="Subheadline">
                  <Input
                    value={form.subheadline}
                    maxLength={250}
                    onChange={(e) => set('subheadline', e.target.value)}
                    placeholder={COPY_DEFAULTS.subheadline}
                  />
                </Field>
                <Field label="Button text">
                  <Input
                    value={form.buttonLabel}
                    maxLength={40}
                    onChange={(e) => set('buttonLabel', e.target.value)}
                    placeholder={COPY_DEFAULTS.buttonLabel}
                  />
                </Field>
                <div className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  After they submit
                </div>
                <Field label="Message above the code">
                  <Input
                    value={form.successMessage}
                    maxLength={150}
                    onChange={(e) => set('successMessage', e.target.value)}
                    placeholder={COPY_DEFAULTS.successMessage}
                  />
                </Field>
                <Field label="Note under the code">
                  <Input
                    value={form.successNote}
                    maxLength={200}
                    onChange={(e) => set('successNote', e.target.value)}
                    placeholder={COPY_DEFAULTS.successNote}
                  />
                </Field>
                <Field label="Close button text">
                  <Input
                    value={form.continueLabel}
                    maxLength={40}
                    onChange={(e) => set('continueLabel', e.target.value)}
                    placeholder={COPY_DEFAULTS.continueLabel}
                  />
                </Field>
              </div>
              <PopupPreview form={form} offerText={offerText} />
            </div>
          </Section>

          <Section title="Who sees this">
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'both', label: 'Everyone', hint: 'Registered + unregistered' },
                { id: 'unregistered', label: 'Unregistered only', hint: 'First-time / not recognized' },
                { id: 'registered', label: 'Registered only', hint: 'Recognized returning visitors' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => set('targetVisitor', opt.id)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                    form.targetVisitor === opt.id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="font-semibold">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.hint}</div>
                </button>
              ))}
            </div>

            {form.targetVisitor !== 'unregistered' ? (
              <div className="mt-3">
                <p className="mb-2 text-[11px] text-slate-500">
                  Audience narrows WHICH registered visitors see this campaign — leave empty for
                  &ldquo;any recognized visitor.&rdquo; Not evaluated for unregistered visitors
                  (no profile to check yet).
                </p>
                <Field label="Segments">
                  <TagSelect
                    value={form.audience.segments}
                    onChange={(v) => setAudience('segments', v)}
                    options={SEGMENT_OPTIONS}
                    placeholder="Any segment"
                  />
                </Field>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <Field label="Min lifetime orders" hint="Loyal customers only" className="mt-3">
                  <Input
                    type="number"
                    min="0"
                    value={form.audience.minLifetimeOrders}
                    onChange={(e) => setAudience('minLifetimeOrders', Number(e.target.value) || 0)}
                  />
                </Field>
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-slate-500">
                Unregistered visitors have no profile yet, so audience targeting doesn&apos;t apply
                here — this campaign shows to any first-time/unrecognized shopper.
              </p>
            )}
          </Section>

          <Section title="When it shows">
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'add_to_cart', label: 'On add to cart', hint: 'First item added to cart' },
                { id: 'delay', label: 'After a delay', hint: 'N seconds on the page' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => set('triggerMode', opt.id)}
                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${
                    form.triggerMode === opt.id
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="font-semibold">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.hint}</div>
                </button>
              ))}
            </div>
            {form.triggerMode === 'delay' && (
              <Field label="Delay (seconds)">
                <Input
                  type="number"
                  min="1"
                  max="300"
                  value={form.delaySeconds}
                  onChange={(e) => set('delaySeconds', e.target.value)}
                />
              </Field>
            )}
          </Section>

          <Section title="Priority & scheduling">
            <Field
              label="Priority"
              hint="When more than one campaign matches the same visitor, the highest priority wins."
            >
              <Input type="number" value={form.priority} onChange={(e) => set('priority', e.target.value)} />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Starts (optional)">
                <DateInputDMY value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
              </Field>
              <Field label="Ends (optional)">
                <DateInputDMY value={form.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
              </Field>
            </div>
            <Checkbox checked={form.isActive} onChange={(v) => set('isActive', v)} label="Active" />
          </Section>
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
              {editing ? 'Save changes' : 'Create campaign'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// The storefront's built-in popup wording (English; shoppers browsing in
// Bangla get the Bangla version). Shown as placeholders so a blank box
// says what the shopper will actually read.
const COPY_DEFAULTS = {
  subheadline: 'Unlock this offer — just tell us where to send it',
  buttonLabel: 'Get my discount',
  successMessage: "Here's your code:",
  successNote: 'We also emailed it to you.',
  continueLabel: 'Continue Shopping',
};

// Same wording the storefront uses for the coupon's value.
function offerLabel(coupon) {
  if (coupon.type === 'percentage') return `${coupon.value}% OFF`;
  if (coupon.type === 'fixed') return `৳${coupon.value} OFF`;
  return 'FREE SHIPPING';
}

function fillOffer(text, offerText) {
  return text.replace(/\{offer\}/gi, offerText || '10% OFF').trim();
}

// A small, faithful sketch of the storefront popup, so the merchant sees
// their wording in place before saving. Toggle between the form and the
// screen shown after the shopper submits.
function PopupPreview({ form, offerText }) {
  const [after, setAfter] = useState(false);
  const title = form.headline.trim() ? fillOffer(form.headline, offerText) : offerText || '10% OFF';
  const subtitle = form.subheadline.trim()
    ? fillOffer(form.subheadline, offerText)
    : COPY_DEFAULTS.subheadline;
  const pill =
    'flex h-7 items-center rounded-full border border-slate-200 bg-white px-3 text-[10px] text-slate-400';
  return (
    <div>
      <div className="mb-2 flex gap-1 rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold dark:bg-slate-800">
        {[
          [false, 'Form'],
          [true, 'After submit'],
        ].map(([value, label]) => (
          <button
            key={label}
            type="button"
            onClick={() => setAfter(value)}
            className={`flex-1 rounded-md px-2 py-1 transition ${
              after === value
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rounded-[20px] bg-[#F3F3F4] px-4 pb-4 pt-6 text-center">
        <div className="mx-auto mb-3 h-10 w-10 rounded-xl bg-gradient-to-br from-rose-400 to-amber-300" />
        <div
          className={`break-words font-extrabold leading-tight text-slate-700 ${
            title.length > 22 ? 'text-base' : 'text-xl'
          }`}
        >
          {title}
        </div>
        <div className="mt-1.5 break-words text-[10px] font-medium text-black">{subtitle}</div>
        {after ? (
          <>
            <div className="mt-3 break-words text-[11px] font-semibold text-slate-800">
              {form.successMessage.trim() || COPY_DEFAULTS.successMessage}
            </div>
            <div className="mt-2 flex h-8 items-center justify-center rounded-lg border-2 border-dashed border-[#3D9B7C] bg-white text-xs font-bold text-[#197A90]">
              WELCOME-7K2Q
            </div>
            <div className="mt-1.5 break-words text-[10px] text-slate-500">
              {form.successNote.trim() || COPY_DEFAULTS.successNote}
            </div>
            <div className="mt-3 flex h-7 items-center justify-center rounded-full bg-[#111] px-2 text-[10px] font-semibold text-white">
              <span className="truncate">{form.continueLabel.trim() || COPY_DEFAULTS.continueLabel}</span>
            </div>
          </>
        ) : (
          <div className="mt-3 space-y-1.5">
            <div className={pill}>Your name</div>
            <div className={pill}>Email address</div>
            <div className={pill}>Phone number</div>
            <div className="flex h-7 items-center justify-center rounded-full bg-[#111] px-2 text-[10px] font-semibold text-white">
              <span className="truncate">{form.buttonLabel.trim() || COPY_DEFAULTS.buttonLabel}</span>
            </div>
          </div>
        )}
      </div>
      <p className="mt-1.5 text-center text-[10px] text-slate-400">
        Preview · the code is an example
      </p>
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

function Field({ label, required, hint, className = '', children }) {
  return (
    <div className={className}>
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
