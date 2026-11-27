import { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Phone,
  Facebook,
  Instagram,
  Save,
  TestTube2,
  Send,
  CheckCircle2,
  CircleAlert,
  CircleOff,
  Eye,
  EyeOff,
  ExternalLink,
  Info,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchMessagingSettings,
  updateMessagingSettings,
  probeMessagingChannel,
  sendMessageManual,
} from '../api/client.js';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';
import CountryPhoneInput, {
  combineE164,
  DEFAULT_COUNTRY_ISO,
} from './CountryPhoneInput.jsx';
import FacebookAdsPanel from './FacebookAdsPanel.jsx';

// ─── Channel definitions ───────────────────────────────────────────────
// Single source of truth for: which form fields belong to which channel,
// which fields are secrets, what the channel's "enabled" + "configured"
// indicators look like, and what to render for that channel's body.
//
// Each channel owns its own slice of the form so the Save button can
// post only that channel's fields, and the per-tab status indicator can
// reason about that channel in isolation.
const CHANNELS = [
  {
    id: 'sms',
    label: 'SMS',
    icon: Phone,
    enabledField: 'smsEnabled',
    plainFields: [
      'smsProvider',
      'smsApiBaseUrl',
      'smsSenderId',
      'smsFromNumber',
    ],
    secretFields: ['smsApiKey', 'smsApiSecret'],
    isConfigured: (f) =>
      !!f.smsProvider && (!!f.smsApiKey || f.smsApiKeySet),
    testRecipient: {
      label: 'Test phone number',
      placeholder: '+8801xxxxxxxxx',
      hint: 'Use full international format (E.164). A test SMS will be recorded in the Log.',
    },
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    icon: MessageSquare,
    enabledField: 'whatsappEnabled',
    plainFields: [
      'whatsappProvider',
      'whatsappPhoneNumberId',
      'whatsappBusinessAccountId',
      'whatsappFromNumber',
    ],
    secretFields: ['whatsappAccessToken'],
    isConfigured: (f) =>
      !!f.whatsappProvider &&
      !!f.whatsappPhoneNumberId &&
      (!!f.whatsappAccessToken || f.whatsappAccessTokenSet),
    testRecipient: {
      label: 'Test WhatsApp number',
      placeholder: '+8801xxxxxxxxx',
      hint: 'WhatsApp Cloud API only accepts business-initiated messages to numbers that opted in within the 24h window or via approved template.',
    },
  },
  {
    id: 'facebook',
    label: 'Facebook',
    icon: Facebook,
    enabledField: 'facebookEnabled',
    plainFields: ['facebookPageId', 'facebookAppId'],
    secretFields: ['facebookPageAccessToken', 'facebookAppSecret'],
    isConfigured: (f) =>
      !!f.facebookPageId &&
      (!!f.facebookPageAccessToken || f.facebookPageAccessTokenSet),
    testRecipient: {
      label: 'Page-scoped user id (PSID)',
      placeholder: 'e.g. 1234567890123456',
      hint: 'Facebook Messenger requires a PSID — you can only message users who first messaged your Page within 24h.',
    },
  },
  {
    id: 'instagram',
    label: 'Instagram',
    icon: Instagram,
    enabledField: 'instagramEnabled',
    plainFields: ['instagramAccountId', 'instagramLinkedPageId'],
    secretFields: ['instagramAccessToken'],
    isConfigured: (f) =>
      !!f.instagramAccountId &&
      (!!f.instagramAccessToken || f.instagramAccessTokenSet),
    testRecipient: {
      label: 'IG-scoped user id (IGSID)',
      placeholder: 'e.g. 17841405822304914',
      hint: 'Instagram Direct only accepts replies to users who first messaged your account within 24h.',
    },
  },
];

const SMS_PROVIDERS = [
  { value: '', label: 'Pick a provider…' },
  { value: 'bulksmsbd', label: 'BulkSMSBD (Bangladesh)' },
  { value: 'ssl_wireless', label: 'SSL Wireless (Bangladesh)' },
  { value: 'alpha_sms', label: 'Alpha SMS (Bangladesh)' },
  { value: 'twilio', label: 'Twilio' },
  { value: 'custom_http', label: 'Custom HTTP gateway' },
];

const WHATSAPP_PROVIDERS = [
  { value: '', label: 'Pick a provider…' },
  { value: 'meta_cloud', label: 'Meta WhatsApp Cloud API' },
  { value: 'twilio', label: 'Twilio WhatsApp' },
];

/**
 * Per-company channel settings. One tab per channel; each tab saves on
 * its own so changing SMS doesn't risk overwriting an in-progress
 * WhatsApp edit, and the API call only carries the active channel's
 * fields. The tab header shows live "configured / not configured /
 * disabled" status for each channel.
 *
 * Used inside:
 *   - Messaging page → Settings tab (embedded={false})
 *   - Company Profile → Messaging integrations card (embedded={true})
 */
export default function MessagingChannelsSettings({ embedded = false }) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(null);
  const [sendingTest, setSendingTest] = useState(null);
  const [form, setForm] = useState(null);
  const [show, setShow] = useState({});
  // Defaults to the "channel" query param so a redirect back from an
  // OAuth flow (Facebook Ads connect) can land directly on that tab
  // instead of always opening on SMS.
  const [active, setActive] = useState(
    () => new URLSearchParams(window.location.search).get('channel') || 'sms',
  );
  // Per-channel test inputs (recipient + body) so flipping between tabs
  // doesn't lose what the operator typed for another channel's test.
  // For phone-based channels (sms / whatsapp) the recipient is split into
  // a country ISO + national number; we combine to E.164 at send time.
  // For FB / IG the recipient stays as a raw PSID/IGSID string.
  const [testRecipients, setTestRecipients] = useState({});
  const [testBodies, setTestBodies] = useState({});
  const [testCountries, setTestCountries] = useState({
    sms: DEFAULT_COUNTRY_ISO,
    whatsapp: DEFAULT_COUNTRY_ISO,
  });
  // WhatsApp-only knobs for the Send Test panel — pick "text" or
  // "template" mode and (for templates) which template + language.
  const [waTestMode, setWaTestMode] = useState('template');
  const [waTestTemplate, setWaTestTemplate] = useState('hello_world');
  const [waTestLanguage, setWaTestLanguage] = useState('en_US');

  const load = async () => {
    setLoading(true);
    try {
      const s = await fetchMessagingSettings();
      setForm({
        // SMS
        smsEnabled: !!s.smsEnabled,
        smsProvider: s.smsProvider || '',
        smsApiBaseUrl: s.smsApiBaseUrl || '',
        smsApiKey: '',
        smsApiSecret: '',
        smsApiKeySet: !!s.smsApiKeySet,
        smsApiSecretSet: !!s.smsApiSecretSet,
        smsSenderId: s.smsSenderId || '',
        smsFromNumber: s.smsFromNumber || '',
        // WhatsApp
        whatsappEnabled: !!s.whatsappEnabled,
        whatsappProvider: s.whatsappProvider || '',
        whatsappPhoneNumberId: s.whatsappPhoneNumberId || '',
        whatsappAccessToken: '',
        whatsappAccessTokenSet: !!s.whatsappAccessTokenSet,
        whatsappBusinessAccountId: s.whatsappBusinessAccountId || '',
        whatsappFromNumber: s.whatsappFromNumber || '',
        // Facebook
        facebookEnabled: !!s.facebookEnabled,
        facebookPageId: s.facebookPageId || '',
        facebookPageAccessToken: '',
        facebookPageAccessTokenSet: !!s.facebookPageAccessTokenSet,
        facebookAppId: s.facebookAppId || '',
        facebookAppSecret: '',
        facebookAppSecretSet: !!s.facebookAppSecretSet,
        // Instagram
        instagramEnabled: !!s.instagramEnabled,
        instagramAccountId: s.instagramAccountId || '',
        instagramAccessToken: '',
        instagramAccessTokenSet: !!s.instagramAccessTokenSet,
        instagramLinkedPageId: s.instagramLinkedPageId || '',
      });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // Per-channel save — only carries the active channel's fields so an
  // in-progress edit on another tab can't accidentally get clobbered.
  // Backend's PUT does partial updates field-by-field already.
  const saveActive = async () => {
    if (!form) return;
    const ch = CHANNELS.find((c) => c.id === active);
    if (!ch) return;
    const payload = { [ch.enabledField]: form[ch.enabledField] };
    for (const f of ch.plainFields) payload[f] = form[f];
    for (const f of ch.secretFields) {
      // Only send a secret when the operator typed something — empty
      // string would clear the stored credential, rarely the intent.
      if (form[f]) payload[f] = form[f];
    }
    setSaving(true);
    try {
      await updateMessagingSettings(payload);
      toast.success(`${ch.label} settings saved`);
      load();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const probe = async (channel) => {
    setProbing(channel);
    try {
      const r = await probeMessagingChannel(channel);
      const label = CHANNELS.find((c) => c.id === channel)?.label || channel;
      if (r.configured) toast.success(r.note, { title: `${label} configured` });
      else toast.info(r.note, { title: `${label} not fully configured` });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setProbing(null);
    }
  };

  // Actually deliver (or scaffold) a test message to a recipient the
  // operator types in. Uses /api/messaging/send under the hood so the
  // attempt lands in the Message Log just like a real send would —
  // making it easy to verify end-to-end before going live.
  //
  // For WhatsApp, the operator can pick text-vs-template mode in the
  // panel below. Template mode is what works end-to-end on a fresh
  // setup (hello_world ships built-in and skips the 24h window rule).
  const sendTest = async (channel) => {
    // Phone-based channels feed E.164 (combined from country picker +
    // number). PSID/IGSID-based channels (fb / ig) pass through raw.
    const isPhoneChannel = channel === 'sms' || channel === 'whatsapp';
    const rawRecipient = (testRecipients[channel] || '').trim();
    const to = isPhoneChannel
      ? combineE164(testCountries[channel] || DEFAULT_COUNTRY_ISO, rawRecipient)
      : rawRecipient;
    if (!to) {
      toast.error('Enter a recipient first.');
      return;
    }
    const companyName = form?.smsSenderId || ''; // optional flavour only
    const defaultBody =
      `Test message from ${companyName || 'your messaging settings'} · ` +
      new Date().toLocaleString();
    const body = (testBodies[channel] || '').trim() || defaultBody;

    const payload = { channel, to };
    if (channel === 'whatsapp' && waTestMode === 'template') {
      payload.whatsappTemplate = {
        name: (waTestTemplate || 'hello_world').trim(),
        languageCode: (waTestLanguage || 'en_US').trim(),
      };
      // Body is informational only for template sends — the actual
      // copy ships from the approved template on Meta's side. We still
      // include a body string so the log preview is meaningful.
      payload.body = `[template:${payload.whatsappTemplate.name}/${payload.whatsappTemplate.languageCode}]`;
    } else {
      payload.body = body;
    }

    setSendingTest(channel);
    try {
      const out = await sendMessageManual(payload);
      const label = CHANNELS.find((c) => c.id === channel)?.label || channel;
      if (out.log?.status === 'scaffolded') {
        toast.info(
          'Recorded in scaffold mode — channel credentials are not yet configured, so nothing left the server.',
          { title: `${label} test logged` },
        );
      } else if (out.log?.status === 'failed') {
        // Decorate the most common Meta error codes with actionable
        // hints so the operator knows exactly what to do next.
        const raw = out.log.error || 'The send was recorded with a failed status.';
        let hint = '';
        if (/132001/.test(raw)) {
          hint =
            ' · Tip: the template name must be lowercase + underscores ' +
            'AND already approved in WhatsApp Manager. Use `hello_world` ' +
            'until you have a custom template approved.';
        } else if (/131030/.test(raw)) {
          hint =
            ' · Tip: recipient is not in your test number\'s allow-list. ' +
            'Add them on Meta\'s API Setup page first.';
        } else if (/131047/.test(raw)) {
          hint =
            ' · Tip: recipient hasn\'t messaged you in 24h. Switch to ' +
            'template mode (above) instead of free text.';
        } else if (/code 190|access token/i.test(raw)) {
          hint =
            ' · Tip: access token is expired or invalid. Regenerate it ' +
            'under Business Settings → System Users and paste the new one.';
        }
        toast.error(raw + hint, { title: `${label} test failed` });
      } else {
        toast.success(`Sent to ${to}`, { title: `${label} test sent` });
      }
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSendingTest(null);
    }
  };

  // Derived status per channel for the tab header.
  const statusByChannel = useMemo(() => {
    if (!form) return {};
    const out = {};
    for (const ch of CHANNELS) {
      const enabled = !!form[ch.enabledField];
      const configured = ch.isConfigured(form);
      out[ch.id] = {
        enabled,
        configured,
        // "live" = enabled AND configured. The dot turns green only when
        // both hold; amber when configured-but-disabled or enabled-
        // but-not-configured; gray when neither.
        state: enabled && configured ? 'live' : enabled || configured ? 'partial' : 'off',
      };
    }
    return out;
  }, [form]);

  if (loading || !form) {
    return (
      <div className="flex items-center justify-center py-10">
        <Spinner size={16} />
      </div>
    );
  }

  const activeChannel = CHANNELS.find((c) => c.id === active);

  return (
    <div className={clsx('space-y-3', !embedded && 'mt-2')}>
      {!embedded && (
        <p className="text-xs text-slate-500">
          Connect one channel at a time. Tokens are encrypted at rest. Sends
          without a configured provider are recorded as "scaffolded" in the
          Messaging log so you can audit them before going live.
        </p>
      )}

      {/* Tab strip */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200/70 bg-slate-50/50 p-1 dark:border-slate-800 dark:bg-slate-900/40">
        {CHANNELS.map((c) => {
          const s = statusByChannel[c.id] || {};
          const isActive = c.id === active;
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setActive(c.id)}
              className={clsx(
                'group inline-flex flex-1 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition',
                isActive
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200',
              )}
            >
              <StatusDot state={s.state} />
              <Icon size={14} className="shrink-0 opacity-80" />
              <span className="truncate">{c.label}</span>
              <StatusChip state={s.state} className="ml-auto hidden sm:inline-flex" />
            </button>
          );
        })}
      </div>

      {/* Active channel form */}
      <div className="rounded-2xl border border-slate-200 bg-white/60 p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/40">
        <ChannelHeader
          channel={activeChannel}
          status={statusByChannel[active]}
          enabled={!!form[activeChannel.enabledField]}
          onToggleEnabled={(v) => set({ [activeChannel.enabledField]: v })}
          onProbe={() => probe(active)}
          probing={probing === active}
        />

        <div className="mt-4 space-y-3">
          {active === 'sms' && (
            <SmsForm form={form} set={set} show={show} setShow={setShow} />
          )}
          {active === 'whatsapp' && (
            <WhatsappForm form={form} set={set} show={show} setShow={setShow} />
          )}
          {active === 'facebook' && (
            <>
              <FacebookForm form={form} set={set} show={show} setShow={setShow} />
              <FacebookAdsPanel />
            </>
          )}
          {active === 'instagram' && (
            <InstagramForm
              form={form}
              set={set}
              show={show}
              setShow={setShow}
            />
          )}
        </div>

        <SendTestPanel
          channel={activeChannel}
          recipient={testRecipients[active] || ''}
          body={testBodies[active] || ''}
          country={testCountries[active] || DEFAULT_COUNTRY_ISO}
          onCountryChange={(iso) =>
            setTestCountries((c) => ({ ...c, [active]: iso }))
          }
          onRecipientChange={(v) =>
            setTestRecipients((r) => ({ ...r, [active]: v }))
          }
          onBodyChange={(v) =>
            setTestBodies((b) => ({ ...b, [active]: v }))
          }
          onSend={() => sendTest(active)}
          sending={sendingTest === active}
          waTestMode={waTestMode}
          setWaTestMode={setWaTestMode}
          waTestTemplate={waTestTemplate}
          setWaTestTemplate={setWaTestTemplate}
          waTestLanguage={waTestLanguage}
          setWaTestLanguage={setWaTestLanguage}
        />

        <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <button
            onClick={saveActive}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-500/30 hover:from-emerald-600 hover:to-teal-700 disabled:opacity-60"
          >
            {saving ? <Spinner size={13} /> : <Save size={13} />}
            Save {activeChannel.label} settings
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Status indicators ─────────────────────────────────────────────────
function StatusDot({ state }) {
  const cls = {
    live: 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,0.18)]',
    partial: 'bg-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.18)]',
    off: 'bg-slate-300 dark:bg-slate-600',
  }[state || 'off'];
  return <span className={clsx('h-2 w-2 shrink-0 rounded-full', cls)} />;
}

function StatusChip({ state, className }) {
  const map = {
    live: {
      icon: CheckCircle2,
      label: 'Live',
      cls: 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    },
    partial: {
      icon: CircleAlert,
      label: 'Setup',
      cls: 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    },
    off: {
      icon: CircleOff,
      label: 'Off',
      cls: 'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
    },
  };
  const m = map[state || 'off'];
  const Icon = m.icon;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1',
        m.cls,
        className,
      )}
    >
      <Icon size={10} />
      {m.label}
    </span>
  );
}

function ChannelHeader({
  channel,
  status,
  enabled,
  onToggleEnabled,
  onProbe,
  probing,
}) {
  const Icon = channel.icon;
  const stateBlurb = {
    live: 'Channel is configured and enabled — sends route through it.',
    partial: enabled
      ? 'Channel is enabled but credentials are incomplete. Sends will be recorded as scaffolded until configured.'
      : 'Credentials look good. Toggle "Enabled" to start routing sends here.',
    off: 'Channel is disabled and not configured.',
  }[status?.state || 'off'];

  return (
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
        <Icon size={16} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {channel.label}
          </h3>
          <StatusChip state={status?.state} />
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500">{stateBlurb}</p>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={onProbe}
          disabled={probing}
          title="Verify configuration"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {probing ? <Spinner size={11} /> : <TestTube2 size={11} />}
          Test
        </button>
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
          <Toggle on={enabled} onChange={onToggleEnabled} />
          {enabled ? 'Enabled' : 'Disabled'}
        </label>
      </div>
    </div>
  );
}

// ─── Per-channel form bodies ───────────────────────────────────────────
function SmsForm({ form, set, show, setShow }) {
  return (
    <>
      <Field label="Provider">
        <select
          value={form.smsProvider}
          onChange={(e) => set({ smsProvider: e.target.value })}
          className={inputCls}
        >
          {SMS_PROVIDERS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
      {form.smsProvider === 'custom_http' && (
        <Field label="API base URL">
          <input
            value={form.smsApiBaseUrl}
            onChange={(e) => set({ smsApiBaseUrl: e.target.value })}
            placeholder="https://gateway.example.com/api"
            className={inputCls}
          />
        </Field>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SecretField
          label="API key / username"
          value={form.smsApiKey}
          isSet={form.smsApiKeySet}
          visible={show.smsApiKey}
          onToggle={() => setShow((s) => ({ ...s, smsApiKey: !s.smsApiKey }))}
          onChange={(v) => set({ smsApiKey: v })}
        />
        <SecretField
          label="API secret / password"
          value={form.smsApiSecret}
          isSet={form.smsApiSecretSet}
          visible={show.smsApiSecret}
          onToggle={() => setShow((s) => ({ ...s, smsApiSecret: !s.smsApiSecret }))}
          onChange={(v) => set({ smsApiSecret: v })}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Sender ID / brand name">
          <input
            value={form.smsSenderId}
            onChange={(e) => set({ smsSenderId: e.target.value })}
            placeholder="BRAINYBOX"
            className={inputCls}
          />
        </Field>
        <Field label="From number (E.164)">
          <input
            value={form.smsFromNumber}
            onChange={(e) => set({ smsFromNumber: e.target.value })}
            placeholder="+8801xxxxxxxxx"
            className={inputCls}
          />
        </Field>
      </div>
    </>
  );
}

function WhatsappForm({ form, set, show, setShow }) {
  return (
    <>
      <WhatsappHelpPanel />

      <Field label="Provider">
        <select
          value={form.whatsappProvider}
          onChange={(e) => set({ whatsappProvider: e.target.value })}
          className={inputCls}
        >
          {WHATSAPP_PROVIDERS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          label="Phone Number ID"
          hint="From Meta → your app → WhatsApp → API Setup."
        >
          <input
            value={form.whatsappPhoneNumberId}
            onChange={(e) => set({ whatsappPhoneNumberId: e.target.value })}
            placeholder="123456789012345"
            className={inputCls}
          />
        </Field>
        <Field
          label="WhatsApp Business Account ID"
          hint="WABA id — same screen as the Phone Number ID."
        >
          <input
            value={form.whatsappBusinessAccountId}
            onChange={(e) => set({ whatsappBusinessAccountId: e.target.value })}
            placeholder="WABA id"
            className={inputCls}
          />
        </Field>
      </div>
      <SecretField
        label="Access token"
        value={form.whatsappAccessToken}
        isSet={form.whatsappAccessTokenSet}
        visible={show.whatsappAccessToken}
        onToggle={() => setShow((s) => ({ ...s, whatsappAccessToken: !s.whatsappAccessToken }))}
        onChange={(v) => set({ whatsappAccessToken: v })}
        placeholder="Permanent System User token (whatsapp_business_messaging + whatsapp_business_management)"
      />
      <Field
        label="Display / from number"
        hint="Cosmetic label only — the actual sender is bound to the Phone Number ID."
      >
        <input
          value={form.whatsappFromNumber}
          onChange={(e) => set({ whatsappFromNumber: e.target.value })}
          placeholder="+8801xxxxxxxxx"
          className={inputCls}
        />
      </Field>
    </>
  );
}

// Inline 5-step setup walkthrough for the WhatsApp Cloud API. Each step
// links to the exact Meta page where the value comes from so the
// operator doesn't have to hunt around.
function WhatsappHelpPanel() {
  return (
    <details className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
      <summary className="flex cursor-pointer items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-emerald-700 dark:text-emerald-400">
        <Info size={12} />
        How to configure WhatsApp Cloud API · 5 steps
      </summary>
      <ol className="mt-3 space-y-3 text-xs text-slate-700 dark:text-slate-300">
        <HelpStep
          n={1}
          title="Create a Meta Business account"
          href="https://business.facebook.com"
          hrefLabel="business.facebook.com"
        >
          Set up your business on Meta if you haven't already. This is the
          umbrella account that owns your WhatsApp Business Account (WABA),
          Facebook Page, and Instagram account.
        </HelpStep>

        <HelpStep
          n={2}
          title="Create a Meta for Developers app (Business type)"
          href="https://developers.facebook.com/apps/"
          hrefLabel="developers.facebook.com/apps"
        >
          Click <strong>Create app</strong> → choose <strong>Business</strong>
          {' '}as the use case → fill in app details. Inside the app, click
          {' '}<strong>Add product</strong> and pick <strong>WhatsApp</strong>.
        </HelpStep>

        <HelpStep
          n={3}
          title="Copy the Phone Number ID and WABA ID"
          href="https://developers.facebook.com/apps/"
          hrefLabel="developers.facebook.com/apps → WhatsApp → API Setup"
        >
          On the <strong>API Setup</strong> page you'll see a test phone
          number with two ids beside it:
          <ul className="ml-4 mt-1 list-disc space-y-0.5">
            <li>
              <code className="rounded bg-slate-200 px-1 text-[10px] dark:bg-slate-800">
                Phone number ID
              </code>{' '}
              → paste into the <em>Phone Number ID</em> field above.
            </li>
            <li>
              <code className="rounded bg-slate-200 px-1 text-[10px] dark:bg-slate-800">
                WhatsApp Business Account ID
              </code>{' '}
              → paste into the <em>WABA</em> field above.
            </li>
          </ul>
          A 24h temporary access token is also visible here — use it only
          for the first manual test. For automated sends from BrainyBox,
          continue to step 4.
        </HelpStep>

        <HelpStep
          n={4}
          title="Generate a permanent access token (System User)"
          href="https://business.facebook.com/settings/system-users"
          hrefLabel="business.facebook.com → Business Settings → System Users"
        >
          Click <strong>Add</strong> → create a System User with the{' '}
          <strong>Admin</strong> role → click <strong>Generate new token</strong>.
          Pick your app, set expiration to <strong>Never</strong>, and grant:
          <ul className="ml-4 mt-1 list-disc space-y-0.5">
            <li><code className="rounded bg-slate-200 px-1 text-[10px] dark:bg-slate-800">whatsapp_business_messaging</code></li>
            <li><code className="rounded bg-slate-200 px-1 text-[10px] dark:bg-slate-800">whatsapp_business_management</code></li>
          </ul>
          Copy the token into <em>Access token</em> above. Then assign the
          System User to your WABA under <strong>Assets → WhatsApp accounts</strong>{' '}
          with <strong>Full control</strong>.
        </HelpStep>

        <HelpStep
          n={5}
          title="(Optional) Approve message templates"
          href="https://business.facebook.com/wa/manage/message-templates"
          hrefLabel="business.facebook.com/wa/manage/message-templates"
        >
          Outside the <strong>24-hour customer-service window</strong>{' '}
          (i.e. when you're sending the first message, not replying),
          WhatsApp requires a <em>pre-approved template</em>. The{' '}
          <code className="rounded bg-slate-200 px-1 text-[10px] dark:bg-slate-800">hello_world</code>{' '}
          template is built-in and works immediately — pick it from the
          test panel below to verify the integration end-to-end.
        </HelpStep>

        <li className="rounded-lg border border-emerald-300/60 bg-white/60 p-2 text-[11px] dark:border-emerald-900/60 dark:bg-slate-900/60">
          After step 4: toggle <strong>Enabled</strong> on this card, click{' '}
          <strong>Test</strong> in the header to verify creds against Meta,
          then use <strong>Send a test WhatsApp</strong> below — start with
          the <em>hello_world template</em> option, since it works without
          template approval and without a prior message from the recipient.
        </li>
      </ol>
      <div className="mt-3 border-t border-emerald-200/70 pt-2 text-[10px] text-slate-500 dark:border-emerald-900/40">
        Full reference:{' '}
        <ExtLink href="https://developers.facebook.com/docs/whatsapp/cloud-api/get-started">
          Cloud API getting started
        </ExtLink>
        {' · '}
        <ExtLink href="https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages">
          Send messages
        </ExtLink>
        {' · '}
        <ExtLink href="https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes">
          Error codes
        </ExtLink>
      </div>
    </details>
  );
}

function HelpStep({ n, title, href, hrefLabel, children }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-[11px] font-bold text-white">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-semibold text-slate-900 dark:text-white">
          {title}
        </div>
        {href && (
          <div className="mt-0.5 text-[11px]">
            <ExtLink href={href}>{hrefLabel || href}</ExtLink>
          </div>
        )}
        <div className="mt-1 leading-relaxed">{children}</div>
      </div>
    </li>
  );
}

function ExtLink({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-300"
    >
      {children}
      <ExternalLink size={10} className="opacity-70" />
    </a>
  );
}

function FacebookForm({ form, set, show, setShow }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Page ID">
          <input
            value={form.facebookPageId}
            onChange={(e) => set({ facebookPageId: e.target.value })}
            placeholder="123456789012345"
            className={inputCls}
          />
        </Field>
        <Field label="App ID (optional)">
          <input
            value={form.facebookAppId}
            onChange={(e) => set({ facebookAppId: e.target.value })}
            className={inputCls}
          />
        </Field>
      </div>
      <SecretField
        label="Page access token"
        value={form.facebookPageAccessToken}
        isSet={form.facebookPageAccessTokenSet}
        visible={show.facebookPageAccessToken}
        onToggle={() => setShow((s) => ({ ...s, facebookPageAccessToken: !s.facebookPageAccessToken }))}
        onChange={(v) => set({ facebookPageAccessToken: v })}
        placeholder="EAAG…"
      />
      <SecretField
        label="App secret (optional)"
        value={form.facebookAppSecret}
        isSet={form.facebookAppSecretSet}
        visible={show.facebookAppSecret}
        onToggle={() => setShow((s) => ({ ...s, facebookAppSecret: !s.facebookAppSecret }))}
        onChange={(v) => set({ facebookAppSecret: v })}
      />
    </>
  );
}

function InstagramForm({ form, set, show, setShow }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="IG Business Account ID">
          <input
            value={form.instagramAccountId}
            onChange={(e) => set({ instagramAccountId: e.target.value })}
            className={inputCls}
          />
        </Field>
        <Field label="Linked Facebook Page ID">
          <input
            value={form.instagramLinkedPageId}
            onChange={(e) => set({ instagramLinkedPageId: e.target.value })}
            className={inputCls}
          />
        </Field>
      </div>
      <SecretField
        label="Access token"
        value={form.instagramAccessToken}
        isSet={form.instagramAccessTokenSet}
        visible={show.instagramAccessToken}
        onToggle={() => setShow((s) => ({ ...s, instagramAccessToken: !s.instagramAccessToken }))}
        onChange={(v) => set({ instagramAccessToken: v })}
        placeholder="Long-lived page access token"
      />
    </>
  );
}

// ─── Send-test panel ───────────────────────────────────────────────────
// Lets the operator deliver (or scaffold) a real test message to a
// recipient of their choice — separate from the config-probe "Test"
// button in the channel header. The send goes through the same
// /api/messaging/send endpoint a manual compose uses, so the attempt
// shows up in the Messaging → Log tab and matches production behaviour.
function SendTestPanel({
  channel,
  recipient,
  body,
  country,
  onCountryChange,
  onRecipientChange,
  onBodyChange,
  onSend,
  sending,
  waTestMode,
  setWaTestMode,
  waTestTemplate,
  setWaTestTemplate,
  waTestLanguage,
  setWaTestLanguage,
}) {
  const Icon = channel.icon;
  const tr = channel.testRecipient || {
    label: 'Recipient',
    placeholder: '',
    hint: '',
  };
  const isWhatsApp = channel.id === 'whatsapp';
  const isTemplateMode = isWhatsApp && waTestMode === 'template';
  // SMS + WhatsApp use a phone number; FB + IG use PSID/IGSID, which is
  // a raw string — those skip the country picker.
  const isPhoneChannel = channel.id === 'sms' || channel.id === 'whatsapp';
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-900/60 dark:bg-amber-950/15">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
        <Send size={11} />
        Send a test {channel.label}
      </div>

      {/* WhatsApp mode picker — text vs template. Template mode is the
          path that works without a prior message from the recipient. */}
      {isWhatsApp && (
        <div className="mb-3 flex flex-wrap gap-1.5 rounded-lg border border-amber-200 bg-white/60 p-1 dark:border-amber-900/60 dark:bg-slate-900/40">
          <ModeChip
            active={waTestMode === 'template'}
            onClick={() => setWaTestMode('template')}
            label="Template (recommended)"
            sublabel="hello_world · works anytime"
          />
          <ModeChip
            active={waTestMode === 'text'}
            onClick={() => setWaTestMode('text')}
            label="Free text"
            sublabel="needs reply within 24h"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label={tr.label}>
          {isPhoneChannel ? (
            <CountryPhoneInput
              country={country}
              number={recipient}
              onCountryChange={onCountryChange}
              onNumberChange={onRecipientChange}
              placeholder={tr.placeholder.replace(/^\+?\d+/, '').replace(/^x+/, '') || 'national number'}
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <Icon size={13} className="shrink-0 text-amber-700/70 dark:text-amber-400/70" />
              <input
                value={recipient}
                onChange={(e) => onRecipientChange(e.target.value)}
                placeholder={tr.placeholder}
                className="h-9 w-full rounded-lg border border-amber-200 bg-white px-3 text-sm dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}
        </Field>
        <button
          type="button"
          onClick={onSend}
          disabled={sending || !recipient.trim()}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-white shadow-sm hover:bg-amber-600 disabled:opacity-60"
        >
          {sending ? <Spinner size={12} /> : <Send size={12} />}
          Send test
        </button>
      </div>

      {/* WhatsApp template fields — only visible in template mode. */}
      {isTemplateMode && (
        <>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Template name">
              <input
                value={waTestTemplate}
                onChange={(e) =>
                  // Auto-normalise: lowercase + spaces → underscores +
                  // strip anything outside [a-z0-9_]. Saves the operator
                  // from typing a display name and getting error 132001.
                  setWaTestTemplate(
                    e.target.value
                      .toLowerCase()
                      .replace(/\s+/g, '_')
                      .replace(/[^a-z0-9_]/g, ''),
                  )
                }
                placeholder="hello_world"
                className="h-9 w-full rounded-lg border border-amber-200 bg-white px-3 font-mono text-sm dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-100"
              />
            </Field>
            <Field label="Language code">
              <input
                value={waTestLanguage}
                onChange={(e) => setWaTestLanguage(e.target.value)}
                placeholder="en_US"
                className="h-9 w-full rounded-lg border border-amber-200 bg-white px-3 font-mono text-sm dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-100"
              />
            </Field>
          </div>
          <p className="mt-1.5 text-[10px] text-amber-700/80 dark:text-amber-400/80">
            Template <strong>name</strong> is a slug — lowercase, underscores
            only — and must already be{' '}
            <a
              href="https://business.facebook.com/wa/manage/message-templates"
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 hover:underline"
            >
              created &amp; approved in WhatsApp Manager
            </a>
            . Display copy lives inside the approved template, not here.{' '}
            <code className="rounded bg-amber-100 px-1 dark:bg-amber-950/40">
              hello_world
            </code>{' '}
            is the only one that works on a fresh WABA without approval.
          </p>
        </>
      )}

      {!isTemplateMode && (
        <details className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
          <summary className="cursor-pointer select-none">
            Custom test message (optional)
          </summary>
          <textarea
            value={body}
            onChange={(e) => onBodyChange(e.target.value)}
            rows={2}
            placeholder="Leave blank to send a default 'Test message from … · timestamp' body."
            className="mt-1.5 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm dark:border-amber-900/60 dark:bg-slate-900 dark:text-slate-100"
          />
        </details>
      )}

      {/* Mode-specific explainer. Template hint covers the API call +
          why hello_world is special; Free-text hint explains the 24h
          customer-service window rule that trips everyone up. */}
      {isWhatsApp && isTemplateMode && (
        <p className="mt-1.5 text-[10px] text-amber-700/80 dark:text-amber-400/80">
          Template mode uses{' '}
          <code className="rounded bg-amber-100/60 px-1 dark:bg-amber-950/40">POST graph.facebook.com/v25.0/&lt;phone-number-id&gt;/messages</code>{' '}
          with <code className="rounded bg-amber-100/60 px-1 dark:bg-amber-950/40">type=template</code>.
          The body shown to the customer comes from the approved
          template, not from this panel.{' '}
          <code className="rounded bg-amber-100/60 px-1 dark:bg-amber-950/40">{waTestTemplate || 'hello_world'}</code>{' '}
          must already be approved on your WABA —{' '}
          <code className="rounded bg-amber-100/60 px-1 dark:bg-amber-950/40">hello_world</code>{' '}
          ships built-in.
        </p>
      )}
      {isWhatsApp && !isTemplateMode && (
        <div className="mt-2 rounded-lg border border-amber-300/70 bg-white/60 p-2.5 text-[11px] leading-relaxed text-slate-700 dark:border-amber-900/60 dark:bg-slate-900/60 dark:text-slate-300">
          <div className="mb-1 font-semibold text-amber-700 dark:text-amber-400">
            What is "Free text" mode?
          </div>
          <p>
            Sends a plain text message — whatever you type in the body
            box, no template required. The API call is{' '}
            <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">type=text</code>{' '}
            (vs <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">type=template</code>{' '}
            for template mode).
          </p>
          <p className="mt-1.5">
            <strong>It only works inside Meta's 24-hour customer-service window</strong>
            {' '}— i.e. the recipient must have messaged your WhatsApp
            Business number sometime in the last 24 hours. After that
            window closes, Meta rejects free-text sends with error{' '}
            <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">131047</code>{' '}
            and you have to use an approved template instead.
          </p>
          <p className="mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            Good for: live customer support replies, follow-ups to
            ongoing conversations, anything triggered by an inbound
            message.{' '}
            <br />
            Bad for: cold outreach, first-touch marketing, scheduled
            broadcasts — use template mode instead.
          </p>
        </div>
      )}
      {!isWhatsApp && (
        <p className="mt-1.5 text-[10px] text-amber-700/80 dark:text-amber-400/80">
          {tr.hint}
        </p>
      )}
    </div>
  );
}

function ModeChip({ active, onClick, label, sublabel }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'flex-1 rounded-md px-2.5 py-1.5 text-left text-[11px] transition',
        active
          ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
          : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-200',
      )}
    >
      <div className="font-semibold">{label}</div>
      <div className="text-[10px] opacity-70">{sublabel}</div>
    </button>
  );
}

// ─── Shared inputs ─────────────────────────────────────────────────────
const inputCls =
  'h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

function Field({ label, children }) {
  return (
    <label className="block">
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      {children}
    </label>
  );
}

function SecretField({
  label,
  value,
  isSet,
  visible,
  onToggle,
  onChange,
  placeholder,
}) {
  return (
    <Field label={label}>
      <div className="relative">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={isSet ? '•••• (saved — leave blank to keep)' : placeholder || ''}
          className={clsx(inputCls, 'pr-10')}
          autoComplete="off"
        />
        <button
          type="button"
          onClick={onToggle}
          tabIndex={-1}
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          {visible ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
      </div>
    </Field>
  );
}

function Toggle({ on, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={clsx(
        'relative h-5 w-9 shrink-0 rounded-full transition',
        on ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700',
      )}
    >
      <span
        className={clsx(
          'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition',
          on ? 'left-[18px]' : 'left-0.5',
        )}
      />
    </button>
  );
}
