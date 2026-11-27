import { useEffect, useRef, useState } from 'react';
import { X, Save, Eye, EyeOff, Upload, Trash2, Image as ImageIcon } from 'lucide-react';
import {
  createCompany as apiCreate,
  updateCompany as apiUpdate,
  uploadCompanyBranding,
  resolveAssetUrl,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';

const ENCRYPTED_FIELDS = [
  'wooConsumerKey',
  'wooConsumerSecret',
  'wpAppPassword',
  'pathaoClientId',
  'pathaoClientSecret',
  'pathaoPassword',
];

const FIELD_LABEL = {
  wooConsumerKey: 'Consumer Key',
  wooConsumerSecret: 'Consumer Secret',
  wpAppPassword: 'WP App Password',
  pathaoClientId: 'Pathao Client ID',
  pathaoClientSecret: 'Pathao Client Secret',
  pathaoPassword: 'Pathao Password',
};

function emptyForm() {
  return {
    name: '',
    slug: '',
    logoUrl: '',
    faviconUrl: '',
    isActive: true,
    wooUrl: '',
    wooVersion: 'wc/v3',
    wpUsername: '',
    pathaoBaseUrl: 'https://api-hermes.pathao.com',
    pathaoUsername: '',
    pathaoStoreId: '',
    costMetaKey: '_wc_cog_cost',
    pathaoConsignmentMetaKey: '_pathao_consignment_id',
    lowStockThreshold: 5,
    // Encrypted fields default to empty — backend treats empty strings as
    // "no change" on update.
    wooConsumerKey: '',
    wooConsumerSecret: '',
    wpAppPassword: '',
    pathaoClientId: '',
    pathaoClientSecret: '',
    pathaoPassword: '',
  };
}

function fromCompany(c) {
  return {
    name: c.name || '',
    slug: c.slug || '',
    logoUrl: c.logoUrl || '',
    faviconUrl: c.faviconUrl || '',
    isActive: c.isActive !== false,
    wooUrl: c.wooUrl || '',
    wooVersion: c.wooVersion || 'wc/v3',
    wpUsername: c.wpUsername || '',
    pathaoBaseUrl: c.pathaoBaseUrl || 'https://api-hermes.pathao.com',
    pathaoUsername: c.pathaoUsername || '',
    pathaoStoreId: c.pathaoStoreId || '',
    costMetaKey: c.costMetaKey || '_wc_cog_cost',
    pathaoConsignmentMetaKey: c.pathaoConsignmentMetaKey || '_pathao_consignment_id',
    lowStockThreshold: c.lowStockThreshold ?? 5,
    wooConsumerKey: '',
    wooConsumerSecret: '',
    wpAppPassword: '',
    pathaoClientId: '',
    pathaoClientSecret: '',
    pathaoPassword: '',
  };
}

export default function CompanyForm({ company, onClose, onSaved }) {
  const editing = !!company;
  const [form, setForm] = useState(() =>
    editing ? fromCompany(company) : emptyForm(),
  );
  const [saving, setSaving] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setForm(editing ? fromCompany(company) : emptyForm());
  }, [company, editing]);

  const set = (k) => (e) =>
    setForm((f) => ({
      ...f,
      [k]: e?.target?.type === 'checkbox' ? e.target.checked : e?.target?.value,
    }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.slug.trim()) {
      toast.error('Name and slug are required');
      return;
    }
    setSaving(true);
    try {
      const payload = { ...form };
      // Drop empty encrypted fields when editing — backend leaves them
      // unchanged. On create we must send them all (still allowed empty).
      if (editing) {
        for (const f of ENCRYPTED_FIELDS) {
          if (!payload[f]) delete payload[f];
        }
      }
      if (editing) {
        const updated = await apiUpdate(company.id, payload);
        toast.success(`Updated ${updated.name}`);
        onSaved?.(updated);
      } else {
        const created = await apiCreate(payload);
        toast.success(`Created ${created.name}`);
        onSaved?.(created);
      }
      onClose?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setSaving(false);
    }
  };

  const isFieldSet = (f) => editing && company?.[`${f}Set`];

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto px-4 py-10">
      <div
        className="fixed inset-0 bg-slate-950/45 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <form
        onSubmit={submit}
        className="relative w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4 dark:border-slate-800/70">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {editing ? `Edit ${company.name}` : 'New company'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Each company has its own WooCommerce + Pathao + WordPress
              credentials. Secrets are encrypted at rest.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-5 px-5 py-4">
          <Section title="Basics">
            <Field label="Name" required>
              <Input value={form.name} onChange={set('name')} />
            </Field>
            <Field label="Slug" required hint="lowercase, no spaces (e.g. brainybox)">
              <Input value={form.slug} onChange={set('slug')} />
            </Field>
            <Field label="Logo">
              <BrandingUploader
                kind="logo"
                companyId={editing ? company.id : null}
                value={form.logoUrl}
                onUploaded={(url) =>
                  setForm((f) => ({ ...f, logoUrl: url }))
                }
                onClear={() =>
                  setForm((f) => ({ ...f, logoUrl: '' }))
                }
              />
            </Field>
            <Field label="Favicon">
              <BrandingUploader
                kind="favicon"
                companyId={editing ? company.id : null}
                value={form.faviconUrl}
                onUploaded={(url) =>
                  setForm((f) => ({ ...f, faviconUrl: url }))
                }
                onClear={() =>
                  setForm((f) => ({ ...f, faviconUrl: '' }))
                }
              />
            </Field>
            <Field label="Active">
              <label className="inline-flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={set('isActive')}
                />
                <span className="text-slate-600 dark:text-slate-300">
                  Users in this company can log in
                </span>
              </label>
            </Field>
            <Field label="Low-stock threshold">
              <Input
                type="number"
                value={form.lowStockThreshold}
                onChange={set('lowStockThreshold')}
              />
            </Field>
          </Section>

          <SectionHeader
            title="Secrets"
            right={
              <button
                type="button"
                onClick={() => setShowSecrets((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                {showSecrets ? <EyeOff size={12} /> : <Eye size={12} />}
                {showSecrets ? 'Hide' : 'Show'} input
              </button>
            }
          />

          <Section title="WooCommerce">
            <Field label="Store URL">
              <Input
                placeholder="https://yourstore.com"
                value={form.wooUrl}
                onChange={set('wooUrl')}
              />
            </Field>
            <Field label="API Version">
              <Input value={form.wooVersion} onChange={set('wooVersion')} />
            </Field>
            <SecretField
              label={FIELD_LABEL.wooConsumerKey}
              isSet={isFieldSet('wooConsumerKey')}
              show={showSecrets}
              value={form.wooConsumerKey}
              onChange={set('wooConsumerKey')}
            />
            <SecretField
              label={FIELD_LABEL.wooConsumerSecret}
              isSet={isFieldSet('wooConsumerSecret')}
              show={showSecrets}
              value={form.wooConsumerSecret}
              onChange={set('wooConsumerSecret')}
            />
            <Field label="Cost Meta Key" hint="e.g. _wc_cog_cost">
              <Input value={form.costMetaKey} onChange={set('costMetaKey')} />
            </Field>
            <Field label="Pathao Consignment Meta Key">
              <Input
                value={form.pathaoConsignmentMetaKey}
                onChange={set('pathaoConsignmentMetaKey')}
              />
            </Field>
          </Section>

          <Section title="WordPress (image uploads)">
            <Field label="WP Username">
              <Input value={form.wpUsername} onChange={set('wpUsername')} />
            </Field>
            <SecretField
              label={FIELD_LABEL.wpAppPassword}
              isSet={isFieldSet('wpAppPassword')}
              show={showSecrets}
              value={form.wpAppPassword}
              onChange={set('wpAppPassword')}
              hint="WP Admin → Users → Application Passwords"
            />
          </Section>

          <Section title="Pathao">
            <Field label="Base URL">
              <Input
                value={form.pathaoBaseUrl}
                onChange={set('pathaoBaseUrl')}
              />
            </Field>
            <Field label="Username (merchant email)">
              <Input
                value={form.pathaoUsername}
                onChange={set('pathaoUsername')}
              />
            </Field>
            <SecretField
              label={FIELD_LABEL.pathaoPassword}
              isSet={isFieldSet('pathaoPassword')}
              show={showSecrets}
              value={form.pathaoPassword}
              onChange={set('pathaoPassword')}
            />
            <SecretField
              label={FIELD_LABEL.pathaoClientId}
              isSet={isFieldSet('pathaoClientId')}
              show={showSecrets}
              value={form.pathaoClientId}
              onChange={set('pathaoClientId')}
            />
            <SecretField
              label={FIELD_LABEL.pathaoClientSecret}
              isSet={isFieldSet('pathaoClientSecret')}
              show={showSecrets}
              value={form.pathaoClientSecret}
              onChange={set('pathaoClientSecret')}
            />
            <Field label="Default Store ID">
              <Input
                value={form.pathaoStoreId}
                onChange={set('pathaoStoreId')}
              />
            </Field>
          </Section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 transition hover:shadow-emerald-500/40 disabled:opacity-60"
          >
            <Save size={14} />
            {saving ? 'Saving…' : editing ? 'Save changes' : 'Create company'}
          </button>
        </div>
      </form>
    </div>
  );
}

function SectionHeader({ title, right }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-200/70 pb-1 dark:border-slate-800/70">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </div>
      {right}
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="space-y-3">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function Field({ label, required, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
      {hint && (
        <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
          {hint}
        </span>
      )}
    </label>
  );
}

function SecretField({ label, isSet, show, value, onChange, hint }) {
  return (
    <Field
      label={label}
      hint={hint || (isSet ? 'Currently set — leave blank to keep' : undefined)}
    >
      <Input
        type={show ? 'text' : 'password'}
        placeholder={isSet ? '••••••••' : ''}
        value={value}
        onChange={onChange}
        autoComplete="off"
      />
    </Field>
  );
}

function Input({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      {...rest}
    />
  );
}

const KIND_HINT = {
  logo: 'PNG / SVG / WebP — used in the sidebar and on invoices.',
  favicon: 'PNG / ICO / SVG — shown in the browser tab.',
};

function BrandingUploader({ kind, companyId, value, onUploaded, onClear }) {
  const fileRef = useRef(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const previewSrc = value ? resolveAssetUrl(value) : '';

  const onPick = async (file) => {
    if (!file) return;
    if (!companyId) {
      toast.error('Save the company first, then upload branding.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File must be under 5 MB');
      return;
    }
    setBusy(true);
    try {
      const updated = await uploadCompanyBranding(companyId, kind, file);
      const url = kind === 'logo' ? updated.logoUrl : updated.faviconUrl;
      onUploaded?.(url);
      toast.success(`${kind === 'logo' ? 'Logo' : 'Favicon'} uploaded`);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white/40 p-2.5 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
          {previewSrc ? (
            // eslint-disable-next-line jsx-a11y/alt-text
            <img src={previewSrc} className="h-full w-full object-contain" />
          ) : (
            <ImageIcon size={18} className="text-slate-400" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
            {KIND_HINT[kind]}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={busy || !companyId}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              title={
                companyId
                  ? `Upload a new ${kind}`
                  : 'Save the company first, then upload'
              }
            >
              {busy ? <Spinner size={11} /> : <Upload size={11} />}
              {previewSrc ? 'Replace' : 'Upload'}
            </button>
            {previewSrc && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/30"
              >
                <Trash2 size={11} />
                Clear
              </button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={
          kind === 'favicon'
            ? '.png,.ico,.svg,.webp,image/png,image/x-icon,image/svg+xml,image/webp'
            : 'image/*'
        }
        className="hidden"
        onChange={(e) => onPick(e.target.files?.[0])}
      />
    </div>
  );
}
