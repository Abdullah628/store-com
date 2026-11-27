import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Save,
  ArrowLeft,
  Store,
  Truck,
  Mail,
  MessageSquare,
  Code2,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchMyCompany,
  updateMyCompany,
  verifyEmailSmtp,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import MessagingChannelsSettings from '../components/MessagingChannelsSettings.jsx';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

const TABS = [
  { id: 'woo', label: 'WooCommerce', icon: Store },
  { id: 'wp', label: 'WordPress', icon: Code2 },
  { id: 'pathao', label: 'Pathao', icon: Truck },
  { id: 'steadfast', label: 'Steadfast', icon: Truck },
  { id: 'email', label: 'Email / SMTP', icon: Mail, hasToggle: true },
  // SMS, WhatsApp, Facebook Messenger and Instagram Direct all live under
  // this single tab — the embedded component renders one sub-tab per
  // channel with isolated saves and live status indicators.
  { id: 'messaging', label: 'Messaging', icon: MessageSquare, hasToggle: true },
  { id: 'ai', label: 'AI', icon: Sparkles },
];

// Per-tab connection status. Three states:
//   'live'  — fully configured AND (for toggleable integrations) enabled
//   'off'   — credentials present but the master toggle is off
//   'unset' — required credentials are missing
function getTabStatus(tabId, c) {
  if (!c) return 'unset';
  const has = (...keys) => keys.every((k) => !!c[k]);
  switch (tabId) {
    case 'woo':
      return has('wooUrl', 'wooConsumerKeySet', 'wooConsumerSecretSet')
        ? 'live'
        : 'unset';
    case 'wp':
      return has('wpUsername', 'wpAppPasswordSet') ? 'live' : 'unset';
    case 'pathao':
      return has(
        'pathaoClientIdSet',
        'pathaoClientSecretSet',
        'pathaoUsername',
        'pathaoPasswordSet',
      )
        ? 'live'
        : 'unset';
    case 'steadfast':
      return has('steadfastApiKeySet', 'steadfastSecretKeySet') ? 'live' : 'unset';
    case 'email': {
      const configured = has('smtpHost', 'smtpUser', 'smtpPasswordSet');
      if (!configured) return 'unset';
      return c.emailEnabled ? 'live' : 'off';
    }
    case 'messaging': {
      // Roll up the 4 channels: live if any is configured AND enabled,
      // off if any has creds but the toggle is off, otherwise unset.
      const channels = [
        {
          configured:
            !!c.smsProvider && (c.smsApiKeySet || c.smsApiSecretSet),
          enabled: c.smsEnabled,
        },
        {
          configured:
            c.whatsappPhoneNumberId && c.whatsappAccessTokenSet,
          enabled: c.whatsappEnabled,
        },
        {
          configured:
            c.facebookPageId && c.facebookPageAccessTokenSet,
          enabled: c.facebookEnabled,
        },
        {
          configured:
            c.instagramAccountId && c.instagramAccessTokenSet,
          enabled: c.instagramEnabled,
        },
      ];
      if (channels.some((ch) => ch.configured && ch.enabled)) return 'live';
      if (channels.some((ch) => ch.configured || ch.enabled)) return 'off';
      return 'unset';
    }
    default:
      return 'unset';
  }
}

const STATUS_META = {
  live: {
    label: 'Connected',
    dotClass: 'bg-emerald-500 ring-emerald-500/30',
    pillClass:
      'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  },
  off: {
    label: 'Disabled',
    dotClass: 'bg-amber-500 ring-amber-500/30',
    pillClass:
      'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  },
  unset: {
    label: 'Not configured',
    dotClass: 'bg-slate-400 ring-slate-400/30',
    pillClass:
      'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
  },
};

// Full-page settings — vertical-tab nav on the left, form on the right.
// Backs /api/company/me so owner+manager+master can edit their own company.
export default function Settings() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const { user, company: ctxCompany, refreshCompany } = useAuth();
  const canEdit = ['master', 'owner', 'manager'].includes(user?.role);

  const [company, setCompany] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const tab = TABS.find((t) => t.id === params.get('tab'))?.id || 'woo';
  const setTab = (id) => setParams({ tab: id }, { replace: true });

  useEffect(() => {
    if (!ctxCompany) return;
    fetchMyCompany()
      .then((c) => {
        setCompany(c);
        setForm(buildForm(c));
      })
      .catch((err) => toast.error(err.response?.data?.error || err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxCompany?.id]);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (e) => {
    e?.preventDefault?.();
    if (!canEdit) return;
    setBusy(true);
    try {
      const payload = { ...form };
      // Empty encrypted fields mean "leave unchanged" — strip so the backend
      // doesn't overwrite stored secrets with blanks.
      for (const k of [
        'wooConsumerKey',
        'wooConsumerSecret',
        'wpAppPassword',
        'pathaoClientId',
        'pathaoClientSecret',
        'pathaoPassword',
        'steadfastApiKey',
        'steadfastSecretKey',
        'smtpPassword',
        'anthropicApiKey',
        'groqApiKey',
        'pagespeedApiKey',
      ]) {
        if (!payload[k]) delete payload[k];
      }
      const updated = await updateMyCompany(payload);
      setCompany(updated);
      setForm(buildForm(updated));
      refreshCompany(updated);
      toast.success('Settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const verifySmtp = async () => {
    if (!canEdit) return;
    setVerifying(true);
    try {
      await save();
      const r = await verifyEmailSmtp();
      if (r.ok) toast.success('SMTP connection verified');
      else toast.error(r.error || 'Verification failed');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setVerifying(false);
    }
  };

  if (!ctxCompany) {
    return (
      <>
        <TopBar title="Settings" subtitle="No active company" />
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          You don't have an active company yet. Use the company switcher in
          the top bar to pick one before opening settings.
        </div>
      </>
    );
  }

  if (user?.role === 'staff') {
    return (
      <>
        <TopBar title="Settings" subtitle="Restricted" />
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          Settings are owner / manager only.
        </div>
      </>
    );
  }

  return (
    <form onSubmit={save}>
      <TopBar
        title="Settings"
        subtitle={`Integrations and credentials for ${company?.name || ctxCompany.name} — secrets are encrypted at rest`}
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
                Save settings
              </button>
            )}
          </>
        }
      />

      {!company || !form ? (
        <div className="space-y-4">
          <Skeleton height="h-12" />
          <Skeleton height="h-64" />
        </div>
      ) : (
        <>
          {/* Top tab strip — each tab carries a live/off/unset status dot */}
          <nav className="glass mb-5 rounded-2xl p-1.5 shadow-sm">
            <div className="flex gap-1 overflow-x-auto">
              {TABS.map((t) => (
                <TabButton
                  key={t.id}
                  tab={t}
                  active={tab === t.id}
                  status={getTabStatus(t.id, company)}
                  onClick={() => setTab(t.id)}
                />
              ))}
            </div>
          </nav>

          {/* Body — single column under the tab strip */}
          <div className="min-w-0 space-y-5">
            {!canEdit && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <Lock size={11} className="-mt-0.5 mr-1 inline" />
                You can view settings but only owners or managers can edit them.
              </div>
            )}
            {/* Messaging tab renders per-channel status inside its own
                card — skip the top banner to avoid duplication. */}
            {tab !== 'messaging' && (
              <StatusBanner status={getTabStatus(tab, company)} tabId={tab} />
            )}
            {tab === 'woo' && (
              <WooSection form={form} setField={setField} company={company} canEdit={canEdit} />
            )}
            {tab === 'wp' && (
              <WpSection form={form} setField={setField} company={company} canEdit={canEdit} />
            )}
            {tab === 'pathao' && (
              <PathaoSection form={form} setField={setField} company={company} canEdit={canEdit} />
            )}
            {tab === 'steadfast' && (
              <SteadfastSection form={form} setField={setField} company={company} canEdit={canEdit} />
            )}
            {tab === 'email' && (
              <EmailSection
                form={form}
                setField={setField}
                company={company}
                canEdit={canEdit}
                onVerify={verifySmtp}
                verifying={verifying}
              />
            )}
            {tab === 'messaging' && (
              // Self-contained — fetches /messaging/settings on mount,
              // saves per-channel. The page's top-level "Save settings"
              // button does NOT touch messaging fields; each channel's
              // own Save button posts only that channel's payload.
              <div className="rounded-2xl border border-slate-200 bg-white/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                <p className="mb-3 text-xs text-slate-500">
                  Configure SMS, WhatsApp, Facebook Messenger and Instagram
                  Direct. Each channel has its own credentials and Save
                  button. Tokens are encrypted at rest.
                </p>
                <MessagingChannelsSettings embedded />
              </div>
            )}
            {tab === 'ai' && (
              <AiSection
                form={form}
                setField={setField}
                company={company}
                canEdit={canEdit}
              />
            )}
          </div>
        </>
      )}
    </form>
  );
}

function AiSection({ form, setField, company, canEdit }) {
  return (
    <div className="space-y-4">
      <Section
        title="AI provider keys"
        hint="Powers AI SEO suggestions + business analysis. You bring your own key, so AI usage is billed to you. Keys are encrypted at rest."
      >
        <Field
          label="Anthropic API key (Claude — recommended)"
          hint={
            company.anthropicApiKeySet
              ? 'Stored — leave blank to keep'
              : 'Starts with sk-ant-… — from console.anthropic.com'
          }
        >
          <SecretInput
            value={form.anthropicApiKey}
            onChange={(e) => setField('anthropicApiKey', e.target.value)}
            placeholder={company.anthropicApiKeySet ? '••••••••' : 'sk-ant-…'}
            disabled={!canEdit}
          />
        </Field>

        <Field
          label="Groq API key (free alternative)"
          hint={
            company.groqApiKeySet
              ? 'Stored — leave blank to keep'
              : 'Used when no Anthropic key is set. Free to generate.'
          }
        >
          <SecretInput
            value={form.groqApiKey}
            onChange={(e) => setField('groqApiKey', e.target.value)}
            placeholder={company.groqApiKeySet ? '••••••••' : 'gsk_…'}
            disabled={!canEdit}
          />
        </Field>
        <a
          href="https://console.groq.com/keys"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
        >
          <ExternalLink size={13} /> Get a free Groq API key
        </a>

        <Field
          label="AI model (optional)"
          hint="Leave blank for the default (claude-sonnet-4-6 on Claude, openai/gpt-oss-120b on Groq). If the model set here isn't available for your key, an available one is picked automatically. Examples: claude-sonnet-4-6, claude-haiku-4-5, claude-opus-4-8, or a Groq model such as openai/gpt-oss-120b."
        >
          <Input
            value={form.aiModel}
            onChange={(e) => setField('aiModel', e.target.value)}
            placeholder="claude-sonnet-4-6"
            disabled={!canEdit}
          />
        </Field>
      </Section>

      <Section
        title="SEO context"
        hint="Helps the AI tailor keywords + meta to your market and measure page speed."
      >
        <Field
          label="Primary market / location"
          hint="e.g. “Dhaka, Bangladesh” — used for local SEO suggestions."
        >
          <Input
            value={form.seoLocation}
            onChange={(e) => setField('seoLocation', e.target.value)}
            placeholder="Dhaka, Bangladesh"
            disabled={!canEdit}
          />
        </Field>
        <Field
          label="Google PageSpeed API key (optional)"
          hint={
            company.pagespeedApiKeySet
              ? 'Stored — leave blank to keep'
              : 'Optional — raises speed-test rate limits. Free from Google Cloud.'
          }
        >
          <SecretInput
            value={form.pagespeedApiKey}
            onChange={(e) => setField('pagespeedApiKey', e.target.value)}
            placeholder={company.pagespeedApiKeySet ? '••••••••' : ''}
            disabled={!canEdit}
          />
        </Field>
      </Section>
    </div>
  );
}

function buildForm(c) {
  return {
    // Woo
    wooUrl: c.wooUrl || '',
    wooVersion: c.wooVersion || 'wc/v3',
    wooConsumerKey: '',
    wooConsumerSecret: '',
    costMetaKey: c.costMetaKey || '_wc_cog_cost',
    pathaoConsignmentMetaKey: c.pathaoConsignmentMetaKey || '_pathao_consignment_id',
    // WP
    wpUsername: c.wpUsername || '',
    wpAppPassword: '',
    // Pathao
    pathaoBaseUrl: c.pathaoBaseUrl || 'https://api-hermes.pathao.com',
    pathaoClientId: '',
    pathaoClientSecret: '',
    pathaoUsername: c.pathaoUsername || '',
    pathaoPassword: '',
    pathaoStoreId: c.pathaoStoreId || '',
    // Steadfast
    steadfastBaseUrl: c.steadfastBaseUrl || 'https://portal.packzy.com/api/v1',
    steadfastApiKey: '',
    steadfastSecretKey: '',
    // Default courier — used to pre-select the OrderDrawer ship form.
    defaultCourier: c.defaultCourier || '',
    // Email
    emailEnabled: c.emailEnabled || false,
    smtpHost: c.smtpHost || '',
    smtpPort: c.smtpPort || 587,
    smtpSecure: c.smtpSecure || false,
    smtpUser: c.smtpUser || '',
    smtpPassword: '',
    emailFromName: c.emailFromName || '',
    emailFromAddress: c.emailFromAddress || '',
    emailReplyTo: c.emailReplyTo || '',
    // AI providers
    anthropicApiKey: '',
    groqApiKey: '',
    pagespeedApiKey: '',
    aiModel: c.aiModel || '',
    seoLocation: c.seoLocation || '',
    // Messaging channels (SMS / WhatsApp / Facebook / Instagram) live in
    // the embedded MessagingChannelsSettings component, which owns its
    // own form state and round-trips against /api/messaging/settings.
  };
}

// ─── Sections ──────────────────────────────────────────────────────────────

function WooSection({ form, setField, company, canEdit }) {
  return (
    <Section
      title="WooCommerce REST API"
      hint='WooCommerce → Settings → Advanced → REST API. Use a key with Read/Write scope.'
    >
      <Field label="Store URL" required>
        <Input
          value={form.wooUrl}
          onChange={(e) => setField('wooUrl', e.target.value)}
          placeholder="https://yourstore.com"
          disabled={!canEdit}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label="Consumer key"
          hint={company.wooConsumerKeySet ? 'Stored — leave blank to keep' : 'Required on first save'}
        >
          <SecretInput
            value={form.wooConsumerKey}
            onChange={(e) => setField('wooConsumerKey', e.target.value)}
            placeholder={company.wooConsumerKeySet ? '••••••••' : 'ck_...'}
            disabled={!canEdit}
          />
        </Field>
        <Field
          label="Consumer secret"
          hint={company.wooConsumerSecretSet ? 'Stored — leave blank to keep' : 'Required on first save'}
        >
          <SecretInput
            value={form.wooConsumerSecret}
            onChange={(e) => setField('wooConsumerSecret', e.target.value)}
            placeholder={company.wooConsumerSecretSet ? '••••••••' : 'cs_...'}
            disabled={!canEdit}
          />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field label="API version">
          <Input
            value={form.wooVersion}
            onChange={(e) => setField('wooVersion', e.target.value)}
            placeholder="wc/v3"
            disabled={!canEdit}
          />
        </Field>
        <Field label="Cost meta key" hint="Cost-of-Goods plugin key. Default: _wc_cog_cost.">
          <Input
            value={form.costMetaKey}
            onChange={(e) => setField('costMetaKey', e.target.value)}
            disabled={!canEdit}
          />
        </Field>
        <Field
          label="Pathao consignment meta key"
          hint="Key your Woo↔Pathao plugin stamps on orders."
        >
          <Input
            value={form.pathaoConsignmentMetaKey}
            onChange={(e) => setField('pathaoConsignmentMetaKey', e.target.value)}
            disabled={!canEdit}
          />
        </Field>
      </div>
    </Section>
  );
}

function WpSection({ form, setField, company, canEdit }) {
  return (
    <Section
      title="WordPress (image uploads)"
      hint="Required only if you upload product images from this portal. Generate an Application Password in WP Admin → Users → Application Passwords."
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="WP username">
          <Input
            value={form.wpUsername}
            onChange={(e) => setField('wpUsername', e.target.value)}
            placeholder="admin"
            disabled={!canEdit}
          />
        </Field>
        <Field
          label="Application password"
          hint={
            company.wpAppPasswordSet
              ? 'Stored — leave blank to keep'
              : 'Format: xxxx xxxx xxxx xxxx xxxx xxxx'
          }
        >
          <SecretInput
            value={form.wpAppPassword}
            onChange={(e) => setField('wpAppPassword', e.target.value)}
            placeholder={company.wpAppPasswordSet ? '••••••••' : ''}
            disabled={!canEdit}
          />
        </Field>
      </div>
    </Section>
  );
}

function PathaoSection({ form, setField, company, canEdit }) {
  return (
    <Section
      title="Pathao Merchant API (Aladdin)"
      hint="Credentials from your Pathao merchant panel. The same client ID + secret + merchant login is used."
    >
      <Field label="Base URL">
        <Input
          value={form.pathaoBaseUrl}
          onChange={(e) => setField('pathaoBaseUrl', e.target.value)}
          placeholder="https://api-hermes.pathao.com"
          disabled={!canEdit}
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Client ID" hint={company.pathaoClientIdSet ? 'Stored — leave blank to keep' : ''}>
          <SecretInput
            value={form.pathaoClientId}
            onChange={(e) => setField('pathaoClientId', e.target.value)}
            placeholder={company.pathaoClientIdSet ? '••••••••' : ''}
            disabled={!canEdit}
          />
        </Field>
        <Field label="Client secret" hint={company.pathaoClientSecretSet ? 'Stored — leave blank to keep' : ''}>
          <SecretInput
            value={form.pathaoClientSecret}
            onChange={(e) => setField('pathaoClientSecret', e.target.value)}
            placeholder={company.pathaoClientSecretSet ? '••••••••' : ''}
            disabled={!canEdit}
          />
        </Field>
        <Field label="Merchant email/username">
          <Input
            value={form.pathaoUsername}
            onChange={(e) => setField('pathaoUsername', e.target.value)}
            disabled={!canEdit}
          />
        </Field>
        <Field
          label="Merchant password"
          hint={company.pathaoPasswordSet ? 'Stored — leave blank to keep' : ''}
        >
          <SecretInput
            value={form.pathaoPassword}
            onChange={(e) => setField('pathaoPassword', e.target.value)}
            placeholder={company.pathaoPasswordSet ? '••••••••' : ''}
            disabled={!canEdit}
          />
        </Field>
        <Field label="Default store ID" hint="Used for shipment creation when no store is picked.">
          <Input
            value={form.pathaoStoreId}
            onChange={(e) => setField('pathaoStoreId', e.target.value)}
            disabled={!canEdit}
          />
        </Field>
      </div>
    </Section>
  );
}

function SteadfastSection({ form, setField, company, canEdit }) {
  const pathaoReady = company.pathaoClientIdSet && company.pathaoClientSecretSet;
  const steadfastReady = company.steadfastApiKeySet && company.steadfastSecretKeySet;
  return (
    <div className="space-y-4">
      <Section
        title="Steadfast Courier API"
        hint="API key + secret key from your Steadfast merchant panel (Settings → API)."
      >
        <Field label="Base URL">
          <Input
            value={form.steadfastBaseUrl}
            onChange={(e) => setField('steadfastBaseUrl', e.target.value)}
            placeholder="https://portal.packzy.com/api/v1"
            disabled={!canEdit}
          />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="API key" hint={company.steadfastApiKeySet ? 'Stored — leave blank to keep' : ''}>
            <SecretInput
              value={form.steadfastApiKey}
              onChange={(e) => setField('steadfastApiKey', e.target.value)}
              placeholder={company.steadfastApiKeySet ? '••••••••' : ''}
              disabled={!canEdit}
            />
          </Field>
          <Field label="Secret key" hint={company.steadfastSecretKeySet ? 'Stored — leave blank to keep' : ''}>
            <SecretInput
              value={form.steadfastSecretKey}
              onChange={(e) => setField('steadfastSecretKey', e.target.value)}
              placeholder={company.steadfastSecretKeySet ? '••••••••' : ''}
              disabled={!canEdit}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="Default courier"
        hint="Pre-selects the courier when shipping an order. You can always override per-order."
      >
        <div className="flex flex-wrap gap-2">
          {[
            { value: 'pathao', label: 'Pathao', ready: pathaoReady },
            { value: 'steadfast', label: 'Steadfast', ready: steadfastReady },
          ].map((opt) => {
            const selected = form.defaultCourier === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={!canEdit || !opt.ready}
                onClick={() => setField('defaultCourier', opt.value)}
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                  selected
                    ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200',
                )}
              >
                {selected && <CheckCircle2 size={13} />}
                {opt.label}
                {!opt.ready && ' (not configured)'}
              </button>
            );
          })}
        </div>
        {!pathaoReady && !steadfastReady && (
          <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
            Configure at least one courier's credentials before choosing a default.
          </p>
        )}
      </Section>
    </div>
  );
}

function EmailSection({ form, setField, company, canEdit, onVerify, verifying }) {
  return (
    <>
      <Section
        title="Email"
        hint="Master switch + SMTP server credentials. Templates and the sent log live on the Email page."
      >
        <Toggle
          label="Email is enabled"
          hint="When off, every send (manual or automation) is rejected."
          value={form.emailEnabled}
          onChange={(v) => setField('emailEnabled', v)}
          disabled={!canEdit}
        />
      </Section>

      <Section title="SMTP server">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Host" required>
            <Input
              value={form.smtpHost}
              onChange={(e) => setField('smtpHost', e.target.value)}
              placeholder="smtp.gmail.com"
              disabled={!canEdit}
            />
          </Field>
          <Field label="Port" required>
            <Input
              type="number"
              value={form.smtpPort}
              onChange={(e) => setField('smtpPort', Number(e.target.value) || 0)}
              placeholder="587"
              disabled={!canEdit}
            />
          </Field>
          <Field label="SSL/TLS" hint="SSL/TLS = port 465. STARTTLS = port 587.">
            <Toggle
              compact
              label="Use SSL/TLS"
              value={form.smtpSecure}
              onChange={(v) => setField('smtpSecure', v)}
              disabled={!canEdit}
            />
          </Field>
          <Field label="Username (login)" required>
            <Input
              value={form.smtpUser}
              onChange={(e) => setField('smtpUser', e.target.value)}
              placeholder="you@example.com"
              disabled={!canEdit}
            />
          </Field>
          <Field
            label="Password"
            hint={
              company.smtpPasswordSet
                ? 'Stored — leave blank to keep'
                : 'Required on first save'
            }
          >
            <SecretInput
              value={form.smtpPassword}
              onChange={(e) => setField('smtpPassword', e.target.value)}
              placeholder={company.smtpPasswordSet ? '••••••••' : ''}
              disabled={!canEdit}
            />
          </Field>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={onVerify}
            disabled={verifying}
            className="mt-3 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {verifying ? <Spinner size={14} /> : <CheckCircle2 size={14} />}
            Save & verify SMTP
          </button>
        )}
      </Section>

      <Section title="Sender identity">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="From name">
            <Input
              value={form.emailFromName}
              onChange={(e) => setField('emailFromName', e.target.value)}
              placeholder="BrainyBox"
              disabled={!canEdit}
            />
          </Field>
          <Field label="From address" required>
            <Input
              value={form.emailFromAddress}
              onChange={(e) => setField('emailFromAddress', e.target.value)}
              placeholder="hello@brainyboxbd.com"
              disabled={!canEdit}
            />
          </Field>
          <Field label="Reply-To (optional)">
            <Input
              value={form.emailReplyTo}
              onChange={(e) => setField('emailReplyTo', e.target.value)}
              disabled={!canEdit}
            />
          </Field>
        </div>
      </Section>
    </>
  );
}

// WhatsApp + Facebook sections used to live here. They've been replaced
// by the unified MessagingChannelsSettings component which renders SMS,
// WhatsApp, Facebook Messenger and Instagram as per-channel sub-tabs
// inside the Messaging tab.

// ─── Shared atoms ──────────────────────────────────────────────────────────

function TabButton({ tab, active, status, onClick }) {
  const Icon = tab.icon;
  const meta = STATUS_META[status];
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${tab.label} — ${meta.label}`}
      className={clsx(
        'group inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-semibold transition',
        active
          ? 'bg-gradient-to-r from-emerald-500/15 to-teal-500/15 text-emerald-700 shadow-sm dark:text-emerald-300'
          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800/60',
      )}
    >
      <Icon size={14} className="shrink-0" />
      <span>{tab.label}</span>
      <span
        aria-label={meta.label}
        className={clsx(
          'inline-block h-2 w-2 shrink-0 rounded-full ring-2',
          meta.dotClass,
          // Soft pulse when "live" so connected tabs feel alive at a glance.
          status === 'live' && 'animate-pulse',
        )}
      />
    </button>
  );
}

function StatusBanner({ status, tabId }) {
  const meta = STATUS_META[status];
  const messages = {
    live: 'This integration is connected and active.',
    off: 'Credentials are saved, but the master toggle is off — enable it below to start sending.',
    unset: 'Fill in the credentials below to connect this integration.',
  };
  return (
    <div
      className={clsx(
        'inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold ring-1',
        meta.pillClass,
      )}
    >
      <span
        className={clsx(
          'inline-block h-2 w-2 rounded-full ring-2',
          meta.dotClass,
          status === 'live' && 'animate-pulse',
        )}
      />
      <span>{meta.label}</span>
      <span className="font-normal opacity-80">· {messages[status]}</span>
    </div>
  );
}

function Section({ title, hint, children }) {
  return (
    <section className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {title}
        </h3>
        {hint && (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {hint}
          </p>
        )}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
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

function SecretInput(props) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input type={show ? 'text' : 'password'} {...props} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
      >
        {show ? <EyeOff size={13} /> : <Eye size={13} />}
      </button>
    </div>
  );
}

function Toggle({ label, hint, value, onChange, disabled, compact }) {
  return (
    <div className={clsx('flex items-start', compact ? 'gap-2' : 'justify-between gap-4')}>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </div>
        {hint && (
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {hint}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => !disabled && onChange(!value)}
        disabled={disabled}
        className={clsx(
          'inline-flex h-7 w-14 shrink-0 items-center rounded-full transition',
          value ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700',
          disabled && 'opacity-50',
        )}
      >
        <span
          className={clsx(
            'h-6 w-6 rounded-full bg-white shadow transition',
            value ? 'translate-x-7' : 'translate-x-0.5',
          )}
        />
      </button>
    </div>
  );
}
