import { useEffect, useState } from 'react';
import {
  Save,
  Tags,
  CheckCircle2,
  ExternalLink,
  Facebook,
  ShieldCheck,
  Fingerprint,
  ServerCog,
  Eye,
  EyeOff,
  Wand2,
  Circle,
  AlertCircle,
  ChevronDown,
  Braces,
  Copy,
  Check,
} from 'lucide-react';
import { fetchMyCompany, updateMyCompany } from '../api/client.js';
import Skeleton from './Skeleton.jsx';
import { useToast } from './Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import TrackingSetupGuide from './TrackingSetupGuide.jsx';

// Fields the setup-guide/AI modal can fill that live in the SECRET
// server-side credentials group (top-level Company fields) rather than
// the storefrontTracking pixel-id group — used to route extracted
// key/value pairs to the right piece of local state.
const SERVER_SIDE_FIELD_KEYS = new Set([
  'ga4MeasurementId',
  'ga4ApiSecret',
  'metaCapiAccessToken',
  'tiktokEventsApiAccessToken',
]);

// GA4 ecommerce events the storefront can send — toggle any of them off
// without touching the GTM container ID. One toggle applies to GA4 AND
// the Meta/TikTok pixels for that same moment. Keep this list in sync
// with GA4_EVENT_NAMES in storefront/lib/ga4.ts and the Company model's
// storefrontTracking.events sub-schema (backend/src/models/company.model.js).
const GA4_EVENTS = [
  { key: 'page_view', desc: 'Every page the shopper visits.' },
  { key: 'view_item_list', desc: 'Shop grid, category pages, search results, home page product rails.' },
  { key: 'view_item', desc: 'A product detail page loads.' },
  { key: 'add_to_cart', desc: 'Add to Cart, Buy Now, quantity increases, reorder, wishlist add.' },
  { key: 'remove_from_cart', desc: 'Removing a line or decreasing its quantity.' },
  { key: 'view_cart', desc: 'The cart page loads with items in it.' },
  { key: 'begin_checkout', desc: 'The checkout page loads with items to buy.' },
  { key: 'add_payment_info', desc: 'The shopper selects a payment method.' },
  { key: 'purchase', desc: 'An order is successfully placed — includes order total, items, shipping.' },
];

// Example dataLayer payload per event — mirrors the EXACT shape pushed by
// storefront/lib/ga4.ts, kept in sync manually. Shown to the merchant/dev
// so GTM triggers + variables can be built against the real field names
// without needing to place a live test order. `item_id` is always the
// product's own unique id (never SKU) — see productToItem()/cartLineToItem().
const GA4_EVENT_PAYLOADS = {
  page_view: {
    event: 'page_view',
    page_path: '/products/wooden-train-set',
    page_title: 'Wooden Train Set — BrainyBox',
  },
  view_item_list: {
    event: 'view_item_list',
    ecommerce: {
      item_list_id: 'shop',
      item_list_name: 'Shop',
      items: [
        {
          item_id: '4821',
          item_name: 'Wooden Train Set',
          price: 1490,
          item_category: 'Toys',
          item_list_id: 'shop',
          item_list_name: 'Shop',
          index: 0,
        },
      ],
    },
  },
  view_item: {
    event: 'view_item',
    ecommerce: {
      currency: 'BDT',
      value: 1490,
      items: [
        {
          item_id: '4821',
          item_name: 'Wooden Train Set',
          price: 1490,
          quantity: 1,
          item_category: 'Toys',
        },
      ],
    },
  },
  add_to_cart: {
    event: 'add_to_cart',
    ecommerce: {
      currency: 'BDT',
      value: 1490,
      items: [
        {
          item_id: '4821',
          item_name: 'Wooden Train Set',
          price: 1490,
          quantity: 1,
          item_category: 'Toys',
          item_variant: 'Blue',
        },
      ],
    },
  },
  remove_from_cart: {
    event: 'remove_from_cart',
    ecommerce: {
      currency: 'BDT',
      value: 1490,
      items: [
        { item_id: '4821', item_name: 'Wooden Train Set', price: 1490, quantity: 1 },
      ],
    },
  },
  view_cart: {
    event: 'view_cart',
    ecommerce: {
      currency: 'BDT',
      value: 2980,
      items: [
        { item_id: '4821', item_name: 'Wooden Train Set', price: 1490, quantity: 2 },
      ],
    },
  },
  begin_checkout: {
    event: 'begin_checkout',
    ecommerce: {
      currency: 'BDT',
      value: 2980,
      items: [
        { item_id: '4821', item_name: 'Wooden Train Set', price: 1490, quantity: 2 },
      ],
    },
  },
  add_payment_info: {
    event: 'add_payment_info',
    ecommerce: {
      currency: 'BDT',
      value: 3060,
      payment_type: 'cod',
      items: [
        { item_id: '4821', item_name: 'Wooden Train Set', price: 1490, quantity: 2 },
      ],
    },
  },
  purchase: {
    event: 'purchase',
    ecommerce: {
      transaction_id: 'L14019',
      currency: 'BDT',
      value: 3060,
      shipping: 80,
      tax: 0,
      items: [
        { item_id: '4821', item_name: 'Wooden Train Set', price: 1490, quantity: 2 },
      ],
    },
    // Sent only when the customer's data + Enhanced Conversions toggle
    // (below) allow it. email/first_name/last_name are plain-text mirrors
    // sent alongside the hashes — Google's Enhanced Conversions tag only
    // reads the *_hash fields.
    user_data: {
      email_hash: 'dda9f003d00999200a37c4c1f9175eb801974574123b2ec1e9504abf763b4019',
      phone_hash: '012569d5d7011d9aaa73db6f812880646791b8826aca7b59c989f4a89bf96047',
      first_name_hash: '34550715062af006ac4fab288de67ecb44793c3a05c475227241535f6ef7a81b',
      last_name_hash: '96d9632f363564cc3032521409cf22a852f2032eec099ed5967c0d000cec607a',
      email: 'shopper@example.com',
      first_name: 'Michael',
      last_name: 'John',
    },
    // Our own Mongo identifiers — not part of the GA4 spec, custom fields
    // for cross-referencing this event back to the exact order/customer.
    customer_id: '6710f2a1c9b8e4a1d2c3b4a5',
    mongo_order_id: '6710f2a1c9b8e4a1d2c3b4a6',
  },
};

const DEFAULT_EVENTS = Object.fromEntries(GA4_EVENTS.map((e) => [e.key, true]));

const DEFAULT_STATE = {
  googleTagManagerId: '',
  metaPixelId: '',
  tiktokPixelId: '',
  events: DEFAULT_EVENTS,
  consent: {
    bannerEnabled: true,
    defaultAnalyticsStorage: 'granted',
    defaultAdStorage: 'denied',
  },
  enhancedConversions: false,
};

// Server-side conversion credentials — TOP-LEVEL Company fields (not
// nested under storefrontTracking), same as Woo/Pathao credentials:
// encrypted at rest, never echoed back to the browser after save (only
// a `*Set` boolean says whether one is stored). Blank on save = "leave
// unchanged", matching every other secret field in the portal.
const DEFAULT_SERVER_SIDE = {
  ga4MeasurementId: '',
  ga4ApiSecret: '',
  metaCapiAccessToken: '',
  tiktokEventsApiAccessToken: '',
};

export default function TrackingSettings() {
  const toast = useToast();
  const { user } = useAuth();
  const canEdit = ['master', 'owner', 'manager'].includes(user?.role);
  const [state, setState] = useState(DEFAULT_STATE);
  const [serverSide, setServerSide] = useState(DEFAULT_SERVER_SIDE);
  const [secretsSet, setSecretsSet] = useState({
    ga4ApiSecretSet: false,
    metaCapiAccessTokenSet: false,
    tiktokEventsApiAccessTokenSet: false,
  });
  // Snapshot of the plain-text ID fields EXACTLY as last persisted on the
  // server (as opposed to `state`/`serverSide`, which track what's typed
  // right now). Comparing against this is how each field's "Saved" /
  // "Unsaved changes" / "Not set" badge is derived — the secret fields
  // don't need this since the server never echoes their value back, only
  // a `*Set` boolean (handled separately, above).
  const [savedIds, setSavedIds] = useState({
    googleTagManagerId: '',
    metaPixelId: '',
    tiktokPixelId: '',
    ga4MeasurementId: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMyCompany()
      .then((c) => {
        if (cancelled) return;
        const t = c.storefrontTracking || {};
        const gtmId = t.googleTagManagerId || c.storefrontSeo?.googleTagManagerId || '';
        setState({
          googleTagManagerId: gtmId,
          metaPixelId: t.metaPixelId || '',
          tiktokPixelId: t.tiktokPixelId || '',
          // A key absent from the saved doc (new company, or added after
          // this company was created) defaults ON — matches the backend
          // schema's own per-event default(true).
          events: { ...DEFAULT_EVENTS, ...(t.events || {}) },
          consent: { ...DEFAULT_STATE.consent, ...(t.consent || {}) },
          enhancedConversions: !!t.enhancedConversions,
        });
        setServerSide({
          ...DEFAULT_SERVER_SIDE,
          ga4MeasurementId: c.ga4MeasurementId || '',
        });
        setSecretsSet({
          ga4ApiSecretSet: !!c.ga4ApiSecretSet,
          metaCapiAccessTokenSet: !!c.metaCapiAccessTokenSet,
          tiktokEventsApiAccessTokenSet: !!c.tiktokEventsApiAccessTokenSet,
        });
        setSavedIds({
          googleTagManagerId: gtmId,
          metaPixelId: t.metaPixelId || '',
          tiktokPixelId: t.tiktokPixelId || '',
          ga4MeasurementId: c.ga4MeasurementId || '',
        });
      })
      .catch((err) =>
        toast.error(err.response?.data?.error || 'Could not load tracking settings.'),
      )
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateMyCompany({
        storefrontTracking: {
          ...state,
          googleTagManagerId: state.googleTagManagerId.trim(),
          metaPixelId: state.metaPixelId.trim(),
          tiktokPixelId: state.tiktokPixelId.trim(),
        },
        // Top-level fields — ga4MeasurementId is plain text (always
        // sent); the three secrets are only sent when non-empty, so a
        // blank field means "leave the stored value unchanged" (same
        // rule the backend applies to every other secret field).
        ga4MeasurementId: serverSide.ga4MeasurementId.trim(),
        ...(serverSide.ga4ApiSecret.trim()
          ? { ga4ApiSecret: serverSide.ga4ApiSecret.trim() }
          : {}),
        ...(serverSide.metaCapiAccessToken.trim()
          ? { metaCapiAccessToken: serverSide.metaCapiAccessToken.trim() }
          : {}),
        ...(serverSide.tiktokEventsApiAccessToken.trim()
          ? {
              tiktokEventsApiAccessToken:
                serverSide.tiktokEventsApiAccessToken.trim(),
            }
          : {}),
      });
      const t = updated.storefrontTracking || {};
      setState({
        googleTagManagerId: t.googleTagManagerId || '',
        metaPixelId: t.metaPixelId || '',
        tiktokPixelId: t.tiktokPixelId || '',
        events: { ...DEFAULT_EVENTS, ...(t.events || {}) },
        consent: { ...DEFAULT_STATE.consent, ...(t.consent || {}) },
        enhancedConversions: !!t.enhancedConversions,
      });
      setServerSide({
        ...DEFAULT_SERVER_SIDE,
        ga4MeasurementId: updated.ga4MeasurementId || '',
      });
      setSecretsSet({
        ga4ApiSecretSet: !!updated.ga4ApiSecretSet,
        metaCapiAccessTokenSet: !!updated.metaCapiAccessTokenSet,
        tiktokEventsApiAccessTokenSet: !!updated.tiktokEventsApiAccessTokenSet,
      });
      setSavedIds({
        googleTagManagerId: t.googleTagManagerId || '',
        metaPixelId: t.metaPixelId || '',
        tiktokPixelId: t.tiktokPixelId || '',
        ga4MeasurementId: updated.ga4MeasurementId || '',
      });
      toast.success('Tracking settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save tracking settings.');
    } finally {
      setSaving(false);
    }
  }

  function setField(key, value) {
    setState((prev) => ({ ...prev, [key]: value }));
  }

  function setServerSideField(key, value) {
    setServerSide((prev) => ({ ...prev, [key]: value }));
  }

  function setConsentField(key, value) {
    setState((prev) => ({ ...prev, consent: { ...prev.consent, [key]: value } }));
  }

  // Applies a partial { fieldKey: value } map from the setup-guide/AI
  // modal — routes each key to whichever state slice actually owns it
  // (pixel/GTM ids live in `state`, server-side secrets live in
  // `serverSide`) so the merchant just clicks "Use this" and the right
  // field fills in, wherever it lives on this page.
  function applyExtractedFields(fields) {
    const forState = {};
    const forServerSide = {};
    for (const [key, value] of Object.entries(fields)) {
      if (SERVER_SIDE_FIELD_KEYS.has(key)) forServerSide[key] = value;
      else forState[key] = value;
    }
    if (Object.keys(forState).length) {
      setState((prev) => ({ ...prev, ...forState }));
    }
    if (Object.keys(forServerSide).length) {
      setServerSide((prev) => ({ ...prev, ...forServerSide }));
    }
  }

  function toggleEvent(key) {
    setState((prev) => ({ ...prev, events: { ...prev.events, [key]: !prev.events[key] } }));
  }

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <form onSubmit={save} className="space-y-4 pb-12">
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-500/5 p-4 text-left transition hover:bg-emerald-500/10 dark:border-emerald-500/30 dark:bg-emerald-500/10"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white">
            <Wand2 size={16} />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 dark:text-white">
              New to this? Open the setup guide
            </div>
            <div className="text-xs text-slate-500">
              Step-by-step instructions for every ID/secret below, plus an
              AI helper — paste a script and it fills the fields for you.
            </div>
          </div>
        </div>
        <span className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white">
          Open guide
        </span>
      </button>

      {showGuide && (
        <TrackingSetupGuide
          onApplyFields={applyExtractedFields}
          onClose={() => setShowGuide(false)}
        />
      )}

      <PlatformStatusSummary savedIds={savedIds} secretsSet={secretsSet} />

      <Section
        icon={Tags}
        title="Google Tag Manager"
        subtitle="Your storefront's GA4 tags load through GTM — set your container ID here and every enabled event below fires automatically."
      >
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
          <span className="mb-1.5 block">GTM container ID</span>
          <input
            value={state.googleTagManagerId}
            onChange={(e) => setField('googleTagManagerId', e.target.value)}
            placeholder="GTM-XXXXXXX"
            disabled={!canEdit}
            className="h-10 w-full max-w-xs rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <FieldStatus
            isSaved={!!savedIds.googleTagManagerId}
            isDirty={state.googleTagManagerId.trim() !== savedIds.googleTagManagerId.trim()}
          />
        </label>
        <p className="mt-2 text-[11px] text-slate-500">
          Find this in your{' '}
          <a
            href="https://tagmanager.google.com/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Google Tag Manager account <ExternalLink size={10} />
          </a>{' '}
          — it looks like <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">GTM-XXXXXXX</code>.
          Leave blank to disable GTM/GA4 on this storefront.
        </p>
      </Section>

      <Section
        icon={Facebook}
        title="Meta &amp; TikTok Pixel"
        subtitle="Loaded directly (not through GTM), so retargeting keeps working even if your GTM container is misconfigured. Same events as GA4 above, translated to each platform's own format."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="mb-1.5 block">Meta Pixel ID</span>
            <input
              value={state.metaPixelId}
              onChange={(e) => setField('metaPixelId', e.target.value)}
              placeholder="123456789012345"
              disabled={!canEdit}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <FieldStatus
              isSaved={!!savedIds.metaPixelId}
              isDirty={state.metaPixelId.trim() !== savedIds.metaPixelId.trim()}
            />
          </label>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="mb-1.5 block">TikTok Pixel ID</span>
            <input
              value={state.tiktokPixelId}
              onChange={(e) => setField('tiktokPixelId', e.target.value)}
              placeholder="CXXXXXXXXXXXXXXXXXXX"
              disabled={!canEdit}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <FieldStatus
              isSaved={!!savedIds.tiktokPixelId}
              isDirty={state.tiktokPixelId.trim() !== savedIds.tiktokPixelId.trim()}
            />
          </label>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Meta:{' '}
          <a
            href="https://business.facebook.com/events_manager2"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Events Manager <ExternalLink size={10} />
          </a>{' '}
          · TikTok:{' '}
          <a
            href="https://ads.tiktok.com/i18n/events_manager"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Events Manager <ExternalLink size={10} />
          </a>
          . Leave either blank to skip that platform.
        </p>
      </Section>

      <Section
        icon={CheckCircle2}
        title="Ecommerce events"
        subtitle="All on by default. Turn any of these off to stop it firing on GA4, Meta, and TikTok alike — build matching tags/triggers on each platform's side to complete the wiring."
      >
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {GA4_EVENTS.map((ev) => (
            <EventRow
              key={ev.key}
              event={ev}
              checked={state.events[ev.key] !== false}
              onToggle={() => toggleEvent(ev.key)}
              canEdit={canEdit}
            />
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-slate-500">
          Reference:{' '}
          <a
            href="https://developers.google.com/analytics/devguides/collection/ga4/set-up-ecommerce"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            GA4 ecommerce setup guide <ExternalLink size={10} />
          </a>
        </p>
      </Section>

      <Section
        icon={ShieldCheck}
        title="Cookie consent (Consent Mode v2)"
        subtitle="Shows a small accept/decline banner to visitors. Declining keeps basic analytics working but blocks ad-personalization signals to Google/Meta/TikTok."
      >
        <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
          <input
            type="checkbox"
            checked={state.consent.bannerEnabled}
            onChange={(e) => setConsentField('bannerEnabled', e.target.checked)}
            disabled={!canEdit}
            className="h-4 w-4 shrink-0 accent-emerald-500"
          />
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              Show the cookie consent banner
            </div>
            <div className="text-[11px] text-slate-500">
              Off = tracking runs using the defaults below with no banner
              shown — fine for most Bangladesh stores; consider turning
              this on if you advertise to EU visitors.
            </div>
          </div>
        </label>
      </Section>

      <Section
        icon={Fingerprint}
        title="Enhanced Conversions"
        subtitle="Sends the customer's SHA-256 hashed email + phone with the purchase event, so Google Ads / Meta can match orders to ad clicks more accurately — especially as browsers restrict third-party tracking. Never sent in plain text."
      >
        <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
          <input
            type="checkbox"
            checked={state.enhancedConversions}
            onChange={(e) => setField('enhancedConversions', e.target.checked)}
            disabled={!canEdit}
            className="h-4 w-4 shrink-0 accent-emerald-500"
          />
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              Enable Enhanced Conversions on purchase
            </div>
            <div className="text-[11px] text-slate-500">
              Off by default — an extra data-sharing step you should
              opt into deliberately, not something enabled just by
              pasting a GTM/Pixel ID.
            </div>
          </div>
        </label>
      </Section>

      <Section
        icon={ServerCog}
        title="Server-side conversion tracking"
        subtitle="Fires the purchase event directly from the backend right after an order is placed — the reliability backstop for the client-side pixel above, catching sales that a closed tab, ad blocker, or slow network would otherwise hide from your ad accounts. Deduplicated against the client-side event automatically."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            <span className="mb-1.5 block">GA4 Measurement ID</span>
            <input
              value={serverSide.ga4MeasurementId}
              onChange={(e) => setServerSideField('ga4MeasurementId', e.target.value)}
              placeholder="G-XXXXXXXXXX"
              disabled={!canEdit}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <FieldStatus
              isSaved={!!savedIds.ga4MeasurementId}
              isDirty={serverSide.ga4MeasurementId.trim() !== savedIds.ga4MeasurementId.trim()}
            />
          </label>
          <SecretField
            label="GA4 API secret"
            value={serverSide.ga4ApiSecret}
            onChange={(v) => setServerSideField('ga4ApiSecret', v)}
            isSet={secretsSet.ga4ApiSecretSet}
            disabled={!canEdit}
          />
          <SecretField
            label="Meta Conversions API access token"
            value={serverSide.metaCapiAccessToken}
            onChange={(v) => setServerSideField('metaCapiAccessToken', v)}
            isSet={secretsSet.metaCapiAccessTokenSet}
            disabled={!canEdit}
          />
          <SecretField
            label="TikTok Events API access token"
            value={serverSide.tiktokEventsApiAccessToken}
            onChange={(v) => setServerSideField('tiktokEventsApiAccessToken', v)}
            isSet={secretsSet.tiktokEventsApiAccessTokenSet}
            disabled={!canEdit}
          />
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          GA4:{' '}
          <a
            href="https://developers.google.com/analytics/devguides/collection/protocol/ga4"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Measurement Protocol docs <ExternalLink size={10} />
          </a>{' '}
          (API secret: GA4 Admin → Data Streams → your stream → Measurement
          Protocol API secrets) · Meta:{' '}
          <a
            href="https://developers.facebook.com/docs/marketing-api/conversions-api/get-started"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Conversions API docs <ExternalLink size={10} />
          </a>{' '}
          · TikTok:{' '}
          <a
            href="https://ads.tiktok.com/marketing_api/docs?id=1771101186666498"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 text-emerald-600 hover:underline dark:text-emerald-400"
          >
            Events API docs <ExternalLink size={10} />
          </a>
          . Each platform is independent — set only the ones you use.
        </p>
      </Section>

      {canEdit && (
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
        >
          <Save size={13} />
          {saving ? 'Saving…' : 'Save'}
        </button>
      )}
    </form>
  );
}

// At-a-glance strip: which platforms actually have a key saved right
// now, without scrolling through every section below. Answers exactly
// "is the key saved or not" for each platform in one place.
function PlatformStatusSummary({ savedIds, secretsSet }) {
  const platforms = [
    { label: 'GTM', connected: !!savedIds.googleTagManagerId },
    {
      label: 'GA4',
      connected: !!savedIds.ga4MeasurementId || secretsSet.ga4ApiSecretSet,
    },
    {
      label: 'Meta',
      connected: !!savedIds.metaPixelId || secretsSet.metaCapiAccessTokenSet,
    },
    {
      label: 'TikTok',
      connected: !!savedIds.tiktokPixelId || secretsSet.tiktokEventsApiAccessTokenSet,
    },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
        Status
      </span>
      {platforms.map((p) => (
        <span
          key={p.label}
          className={
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ' +
            (p.connected
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400')
          }
        >
          {p.connected ? <CheckCircle2 size={12} /> : <Circle size={9} />}
          {p.label}
          <span className="font-normal opacity-80">
            {p.connected ? 'saved' : 'not set'}
          </span>
        </span>
      ))}
    </div>
  );
}

// One row in the "Ecommerce events" list — the on/off toggle plus an
// expandable payload preview showing the exact dataLayer shape GTM
// receives for this event (see GA4_EVENT_PAYLOADS above).
function EventRow({ event, checked, onToggle, canEdit }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const payload = GA4_EVENT_PAYLOADS[event.key];
  const json = payload ? JSON.stringify(payload, null, 2) : '';

  const copyPayload = (e) => {
    e.stopPropagation();
    if (!json) return;
    navigator.clipboard
      .writeText(json)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {});
  };

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <label className="flex flex-1 items-center gap-3">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            disabled={!canEdit}
            className="h-4 w-4 shrink-0 accent-emerald-500"
          />
          <div>
            <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
              {event.key}
            </div>
            <div className="text-[11px] text-slate-500">{event.desc}</div>
          </div>
        </label>
        {payload && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Braces size={11} />
            Payload
            <ChevronDown
              size={11}
              className={`transition-transform ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>
      {expanded && payload && (
        <div className="relative mt-2 ml-7">
          <button
            type="button"
            onClick={copyPayload}
            title="Copy payload"
            className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-800/80 px-1.5 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
          </button>
          <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-relaxed text-slate-200">
            <code>{json}</code>
          </pre>
        </div>
      )}
    </li>
  );
}

function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-3 flex items-start gap-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
          <Icon size={15} />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

// Small "Saved" / "Unsaved changes" / "Not set" badge shown under every
// tracking field, so it's never ambiguous whether a key is actually
// persisted on the server or just typed into the box right now.
//   · isSaved   — this field currently has a value stored on the server
//   · isDirty   — the live value differs from what's stored (unsaved edit)
function FieldStatus({ isSaved, isDirty }) {
  if (isDirty) {
    return (
      <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
        <AlertCircle size={11} /> Unsaved changes — click Save below
      </span>
    );
  }
  if (isSaved) {
    return (
      <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 size={11} /> Saved
      </span>
    );
  }
  return (
    <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-400">
      <Circle size={9} /> Not set
    </span>
  );
}

// Masked secret input — never receives the real stored value from the
// backend (it's encrypted and only ever reported as `${field}Set: true`).
// Blank + `isSet` shows a "stored" placeholder; typing a new value stages
// a replacement; leaving it blank on save means "keep the existing one".
function SecretField({ label, value, onChange, isSet, disabled }) {
  const [show, setShow] = useState(false);
  // A secret is "dirty" the moment something is typed — the server never
  // echoes the real value back, so we can't diff against it like the
  // plain-text ID fields; any keystroke here means "about to replace it".
  const isDirty = value.trim().length > 0;
  return (
    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
      <span className="mb-1.5 block">{label}</span>
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={isSet ? '••••••••' : ''}
          disabled={disabled}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 pr-9 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          {show ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
      </div>
      <FieldStatus isSaved={isSet} isDirty={isDirty} />
    </label>
  );
}
