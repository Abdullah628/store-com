import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Save,
  Building2,
  Image as ImageIcon,
  Upload,
  Lock,
  ArrowLeft,
} from 'lucide-react';
import {
  fetchMyCompany,
  updateMyCompany,
  uploadMyCompanyBranding,
  resolveAssetUrl,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import MessagingChannelsSettings from '../components/MessagingChannelsSettings.jsx';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

// Full-page profile editor — branding + identity + default sender.
// For credentials and integrations, see /settings.
export default function CompanyProfile() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user, company: ctxCompany, refreshCompany } = useAuth();
  const canEdit = ['master', 'owner', 'manager'].includes(user?.role);

  const [company, setCompany] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(null); // 'logo' | 'favicon' | null
  const logoRef = useRef(null);
  const faviconRef = useRef(null);

  useEffect(() => {
    if (!ctxCompany) return;
    fetchMyCompany()
      .then((c) => {
        setCompany(c);
        setForm({
          name: c.name || '',
          emailFromName: c.emailFromName || '',
          emailFromAddress: c.emailFromAddress || '',
          lowStockThreshold: c.lowStockThreshold ?? 5,
          storeAddress: c.storeAddress || '',
          storePhone: c.storePhone || '',
          internalOrderAlertEmail: c.internalOrderAlertEmail || '',
        });
      })
      .catch((err) => toast.error(err.response?.data?.error || err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxCompany?.id]);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const uploadFile = async (kind, file) => {
    if (!file) return;
    setUploading(kind);
    try {
      const updated = await uploadMyCompanyBranding(kind, file);
      setCompany(updated);
      refreshCompany(updated);
      toast.success(`${kind === 'logo' ? 'Logo' : 'Favicon'} updated`);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setUploading(null);
    }
  };

  const save = async (e) => {
    e?.preventDefault?.();
    if (!canEdit) return;
    if (!form.name.trim()) {
      toast.error('Company name is required');
      return;
    }
    setBusy(true);
    try {
      const updated = await updateMyCompany(form);
      setCompany(updated);
      refreshCompany(updated);
      toast.success('Profile saved');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  // Master with no active company can't edit a profile — kick them to the
  // company picker. Same for users who somehow lost their company context.
  if (!ctxCompany) {
    return (
      <>
        <TopBar title="Company profile" subtitle="No active company" />
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          You don't have an active company yet. Use the company switcher in
          the top bar to pick one before editing the profile.
        </div>
      </>
    );
  }

  return (
    <form onSubmit={save}>
      <TopBar
        title="Company profile"
        subtitle={`Branding and basic identity for ${company?.name || ctxCompany.name}`}
        right={
          <>
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <ArrowLeft size={13} />
              Back
            </button>
            {canEdit && (
              <button
                type="submit"
                disabled={busy || !form}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
              >
                {busy ? <Spinner size={13} /> : <Save size={13} />}
                Save changes
              </button>
            )}
          </>
        }
      />

      {!company || !form ? (
        <div className="space-y-4">
          <Skeleton height="h-32" />
          <Skeleton height="h-64" />
        </div>
      ) : (
        <div className="mx-auto max-w-4xl space-y-5">
          {!canEdit && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <Lock size={11} className="-mt-0.5 mr-1 inline" />
              You can view the profile but only owners or managers can edit it.
            </div>
          )}

          {/* Branding */}
          <Card title="Branding" icon={Building2}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <BrandingTile
                label="Logo"
                hint="Shown in the sidebar and on invoices. PNG, JPG, WebP, SVG."
                url={company.logoUrl}
                uploading={uploading === 'logo'}
                disabled={!canEdit}
                onPick={() => logoRef.current?.click()}
              />
              <BrandingTile
                label="Favicon"
                hint="Browser tab icon. PNG, WebP, ICO, SVG."
                url={company.faviconUrl}
                uploading={uploading === 'favicon'}
                disabled={!canEdit}
                onPick={() => faviconRef.current?.click()}
                square
              />
            </div>
            <input
              ref={logoRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => uploadFile('logo', e.target.files?.[0])}
            />
            <input
              ref={faviconRef}
              type="file"
              accept="image/*,.ico"
              hidden
              onChange={(e) => uploadFile('favicon', e.target.files?.[0])}
            />
          </Card>

          {/* Identity */}
          <Card title="Identity">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Company name" required>
                <Input
                  value={form.name}
                  onChange={(e) => setField('name', e.target.value)}
                  disabled={!canEdit}
                />
              </Field>
              <Field
                label="Slug"
                hint="Only a master admin can change the slug."
              >
                <Input value={company.slug} disabled />
              </Field>
              <Field label="Status">
                <span
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                    company.isActive
                      ? 'bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300'
                      : 'bg-rose-500/10 text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      company.isActive ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                  />
                  {company.isActive ? 'Active' : 'Inactive'}
                </span>
              </Field>
              <Field
                label="Low-stock threshold"
                hint="Products at or below this stock level get a Low-Stock badge."
              >
                <Input
                  type="number"
                  min="0"
                  value={form.lowStockThreshold}
                  onChange={(e) =>
                    setField('lowStockThreshold', Number(e.target.value) || 0)
                  }
                  disabled={!canEdit}
                />
              </Field>
            </div>
          </Card>

          {/* Store contact — printed on the invoice header so the customer
              knows where the package was sent from. */}
          <Card title="Store contact (on invoices)">
            <p className="mb-3 text-xs text-slate-500">
              Shown in the invoice header above the items table. Leave
              blank to hide.
            </p>
            <div className="grid grid-cols-1 gap-3">
              <Field label="Store address">
                <Input
                  value={form.storeAddress || ''}
                  onChange={(e) => setField('storeAddress', e.target.value)}
                  placeholder="House 12, Road 7, Dhanmondi, Dhaka 1209"
                  disabled={!canEdit}
                />
              </Field>
              <Field label="Store phone">
                <Input
                  value={form.storePhone || ''}
                  onChange={(e) => setField('storePhone', e.target.value)}
                  placeholder="01XXXXXXXXX"
                  disabled={!canEdit}
                />
              </Field>
            </div>
          </Card>

          {/* Internal alert — every new order fires a rich summary email
              to this address. Leave blank to disable. */}
          <Card title="New-order alert email (internal)">
            <p className="mb-3 text-xs text-slate-500">
              Every new order (storefront or portal) sends a detailed
              summary to this address — order details, items with images,
              customer segment and history. Leave blank to disable.
            </p>
            <Field label="Send order alerts to">
              <Input
                type="email"
                value={form.internalOrderAlertEmail || ''}
                onChange={(e) =>
                  setField('internalOrderAlertEmail', e.target.value)
                }
                placeholder="support@brainyboxbd.com"
                disabled={!canEdit}
              />
            </Field>
          </Card>

          {/* Default sender */}
          <Card title="Default sender">
            <p className="mb-3 text-xs text-slate-500">
              These default to every automated email this company sends.
              Configure SMTP credentials under Settings → Email / SMTP.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="From name" hint="Display name on automated emails.">
                <Input
                  value={form.emailFromName}
                  onChange={(e) => setField('emailFromName', e.target.value)}
                  placeholder={company.name}
                  disabled={!canEdit}
                />
              </Field>
              <Field label="From address">
                <Input
                  type="email"
                  value={form.emailFromAddress}
                  onChange={(e) =>
                    setField('emailFromAddress', e.target.value)
                  }
                  disabled={!canEdit}
                />
              </Field>
            </div>
          </Card>

          {/* Messaging integrations — same component the Messaging page
              uses, surfaced here so the operator can manage every channel
              credential from the company profile. */}
          <Card title="Messaging integrations">
            <p className="mb-3 text-xs text-slate-500">
              Connect SMS, WhatsApp, Facebook Messenger and Instagram Direct.
              Tokens are encrypted at rest; sends without configured providers
              are recorded as "scaffolded" in the Messaging log.
            </p>
            <MessagingChannelsSettings embedded />
          </Card>

          {/* Metadata */}
          <Card title="Metadata">
            <div className="grid grid-cols-1 gap-2 text-xs text-slate-600 dark:text-slate-400 sm:grid-cols-2">
              <Meta label="Created">
                {company.createdAt
                  ? new Date(company.createdAt).toLocaleString()
                  : '—'}
              </Meta>
              <Meta label="Last updated">
                {company.updatedAt
                  ? new Date(company.updatedAt).toLocaleString()
                  : '—'}
              </Meta>
              <Meta label="WooCommerce">
                {company.wooConsumerKeySet ? 'Connected' : 'Not configured'}
              </Meta>
              <Meta label="Pathao">
                {company.pathaoClientIdSet ? 'Connected' : 'Not configured'}
              </Meta>
              <Meta label="WordPress">
                {company.wpAppPasswordSet ? 'Connected' : 'Not configured'}
              </Meta>
              <Meta label="Email">
                {company.emailEnabled ? 'Enabled' : 'Disabled'}
              </Meta>
            </div>
          </Card>
        </div>
      )}
    </form>
  );
}

function Card({ title, icon: Icon, children }) {
  return (
    <section className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        {Icon && <Icon size={14} className="text-slate-400" />}
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {title}
        </h3>
      </div>
      {children}
    </section>
  );
}

function BrandingTile({ label, hint, url, uploading, disabled, onPick, square }) {
  const resolved = resolveAssetUrl(url);
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </span>
        <button
          type="button"
          onClick={onPick}
          disabled={disabled || uploading}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {uploading ? <Spinner size={11} /> : <Upload size={11} />}
          {url ? 'Replace' : 'Upload'}
        </button>
      </div>
      <div
        className={`flex items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-slate-200/70 dark:bg-slate-950 dark:ring-slate-700/70 ${
          square ? 'h-20 w-20' : 'h-20 w-full'
        }`}
      >
        {resolved ? (
          <img
            src={resolved}
            alt={label}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <ImageIcon size={20} className="text-slate-300" />
        )}
      </div>
      <p className="mt-1.5 text-[10px] text-slate-500">{hint}</p>
    </div>
  );
}

function Field({ label, hint, required, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
      {hint && (
        <span className="text-[10px] font-normal text-slate-500">{hint}</span>
      )}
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

function Meta({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/60 bg-slate-50/40 px-3 py-2 dark:border-slate-800/60 dark:bg-slate-900/40">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {label}
      </span>
      <span className="truncate text-xs text-slate-700 dark:text-slate-300">
        {children}
      </span>
    </div>
  );
}
