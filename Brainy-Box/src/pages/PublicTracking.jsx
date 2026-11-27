import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
  CheckCircle2,
  Package,
  Truck,
  Activity,
  PackageCheck,
  Search,
  AlertTriangle,
  Phone,
} from 'lucide-react';
import clsx from 'clsx';

// Public, no-login tracking page. Customers land here via a link the
// merchant shared (e.g. https://portal.brainyboxbd.com/track/DB...?phone=01...).
// Hits /api/public/track/:consignmentId — that route is mounted before
// requireAuth so it works without a JWT.
//
// Visual mirrors Pathao's own customer-facing tracking page: branded
// header, a horizontal 5-stage progress bar, and a vertical activity
// log grouped by stage with sub-events + timestamps.

const STAGES = [
  { key: 'accepted', label: 'Accepted', icon: CheckCircle2 },
  { key: 'picked', label: 'Picked', icon: Package },
  { key: 'transit', label: 'In Transit', icon: Truck },
  { key: 'ready', label: 'Ready for Delivery', icon: Activity },
  { key: 'delivered', label: 'Delivered', icon: PackageCheck },
];

// Group an event into one of our 5 canonical stages. Same rules used
// by the merchant portal's DeliveryDetail page so the customer view
// stays visually consistent with what the operator sees internally.
function stageKey(status) {
  const s = String(status || '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (s.includes('deliver') && !s.includes('returnto') && !s.includes('ready'))
    return 'delivered';
  if (s.includes('readyfordelivery') || s.includes('assignedfordelivery'))
    return 'ready';
  if (s.includes('intransit') || s.includes('transit') || s.includes('dispatch'))
    return 'transit';
  if (s.includes('picked') || s.includes('pickuphub') || s.includes('atsorting'))
    return 'picked';
  if (
    s.includes('pickuprequested') ||
    s.includes('orderconfirmed') ||
    s.includes('accepted') ||
    s.includes('pending') ||
    s.includes('assignedforpickup') ||
    s.includes('pickup')
  )
    return 'accepted';
  return 'other';
}

function formatTimestamp(s) {
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

// Strip non-digits and trim country prefix the way Pathao expects:
// "01XXXXXXXXX" — 11-digit BD local format.
function normalisePhone(raw) {
  if (!raw) return '';
  let p = String(raw).replace(/\D/g, '');
  if (p.startsWith('880')) p = p.slice(2);
  if (p.startsWith('00880')) p = p.slice(4);
  if (p.length === 10 && p.startsWith('1')) p = `0${p}`;
  return p;
}

// Resolves a URL the server returned. Branding URLs from the backend
// come back as `/api/uploads/...` (relative) — strip the trailing
// `/api` from the base so they resolve to the public web origin where
// uploads are served. Absolute URLs (https://cdn.pathao.com/...) pass
// through untouched.
function resolvePublicAssetUrl(u) {
  if (!u) return '';
  if (/^https?:\/\//.test(u)) return u;
  const apiBase =
    import.meta.env.VITE_API_BASE || 'http://localhost:4000/api';
  const webBase = apiBase.replace(/\/api\/?$/, '');
  return `${webBase}${u.startsWith('/') ? '' : '/'}${u}`;
}

// Swap the document <title> and favicon to match the merchant whose
// link the customer clicked. Restores the original values on unmount
// so navigating back to /login doesn't strip our own branding.
function useDocumentBranding({ title, faviconUrl }) {
  useEffect(() => {
    const originalTitle = document.title;
    const link =
      document.querySelector("link[rel~='icon']") ||
      (() => {
        const l = document.createElement('link');
        l.rel = 'icon';
        document.head.appendChild(l);
        return l;
      })();
    const originalHref = link.getAttribute('href');
    if (title) document.title = title;
    if (faviconUrl) link.setAttribute('href', resolvePublicAssetUrl(faviconUrl));
    return () => {
      document.title = originalTitle;
      if (originalHref != null) link.setAttribute('href', originalHref);
      else link.removeAttribute('href');
    };
  }, [title, faviconUrl]);
}

export default function PublicTracking() {
  const { companyId, consignmentId } = useParams();
  const [params, setParams] = useSearchParams();
  const [phoneInput, setPhoneInput] = useState(
    normalisePhone(params.get('phone') || ''),
  );
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const load = (phone) => {
    if (!consignmentId || !companyId) return;
    setLoading(true);
    setError(null);
    // Direct axios call (no auth interceptor) — the public endpoint
    // rejects bearer tokens. Resolves the API base URL the same way
    // the rest of the app does so dev / prod both work.
    const baseURL =
      import.meta.env.VITE_API_BASE || 'http://localhost:4000/api';
    axios
      .get(
        `${baseURL}/public/${encodeURIComponent(companyId)}/track/${encodeURIComponent(consignmentId)}`,
        phone ? { params: { phone } } : {},
      )
      .then((r) => setData(r.data))
      .catch((e) =>
        setError(e.response?.data?.error || e.message || 'Tracking failed'),
      )
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load(normalisePhone(params.get('phone') || ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consignmentId, companyId]);

  // Set the tab title to "<consignment> · <merchant>" so customers can
  // identify which package the tab is for when multiple are open. Swap
  // the favicon to the merchant's own once branding lands.
  useDocumentBranding({
    title: data?.company?.name
      ? `Track ${consignmentId || ''} · ${data.company.name}`
      : `Track your order`,
    faviconUrl: data?.company?.faviconUrl,
  });

  const onSubmitPhone = (e) => {
    e.preventDefault();
    const p = normalisePhone(phoneInput);
    if (!p) return;
    setParams({ phone: p });
    load(p);
  };

  // Group events by stage for the vertical log.
  const grouped = new Map(STAGES.map((s) => [s.key, []]));
  const otherEvents = [];
  for (const ev of data?.events || []) {
    const key = stageKey(ev.status || ev.description);
    if (grouped.has(key)) grouped.get(key).push(ev);
    else otherEvents.push(ev);
  }

  const stateId = data?.state?.id || 0;
  const currentStage = stateId ? stateId - 1 : -1;

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950">
      {/* Branded header — prefers the merchant's BrainyBox-uploaded
          logo (resolved via the company branding lookup) over Pathao's
          stored merchant_logo. Falls back to the company name as a
          wordmark if neither is available, and finally to a generic
          title if even the company hasn't loaded yet. */}
      <header className="border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          {data?.company?.logoUrl ? (
            <img
              src={resolvePublicAssetUrl(data.company.logoUrl)}
              alt={data.company.name || 'Merchant'}
              className="h-10 w-auto"
            />
          ) : data?.order?.merchant_logo ? (
            <img
              src={data.order.merchant_logo}
              alt={data.order.merchant_name || data?.company?.name || 'Merchant'}
              className="h-10 w-auto"
            />
          ) : (
            <div className="text-base font-bold text-slate-900 dark:text-white">
              {data?.company?.name || 'Track your order'}
            </div>
          )}
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-500">
            <span>Consignment</span>
            <code className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {consignmentId}
            </code>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        {/* Phone gate — when no phone was provided in the URL */}
        {data?.phoneRequired && (
          <form
            onSubmit={onSubmitPhone}
            className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Phone size={14} />
              Enter the phone number on your order
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Pathao requires this for verification. Use the same number you
              gave at checkout.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-4 text-sm font-semibold text-white"
              >
                <Search size={14} />
                Track
              </button>
            </div>
          </form>
        )}

        {/* Loading */}
        {loading && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Fetching the latest tracking data from Pathao…
          </div>
        )}

        {/* Error */}
        {error && !loading && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <div>{error}</div>
          </div>
        )}

        {/* Not found / wrong phone */}
        {!loading && !error && data?.notFound && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={16} />
              We couldn’t find tracking for this order
            </div>
            <p className="mt-1 text-xs">
              Double-check the phone number matches the one used at checkout,
              and that the consignment ID is correct.
            </p>
            <form onSubmit={onSubmitPhone} className="mt-3 flex gap-2">
              <input
                type="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="h-10 flex-1 rounded-lg border border-amber-300 bg-white px-3 text-sm dark:border-amber-800 dark:bg-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-amber-600 px-4 text-sm font-semibold text-white hover:bg-amber-700"
              >
                Try again
              </button>
            </form>
          </div>
        )}

        {/* Order summary */}
        {!loading && !error && data?.order && (
          <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-slate-500">
                  Hi {data.order.recipient_name || ''}
                </div>
                <div className="mt-1 text-base font-bold text-slate-900 dark:text-white">
                  {data.order.order_description || 'Your order'}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Sent by{' '}
                  <strong className="text-slate-700 dark:text-slate-300">
                    {data?.company?.name || data.order.merchant_name}
                  </strong>{' '}
                  on {data.order.created_at}
                </div>
              </div>
              {data.state?.name && (
                <div
                  className={clsx(
                    'shrink-0 rounded-full px-3 py-1 text-xs font-bold ring-1',
                    data.state.name === 'Delivered'
                      ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                      : 'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300',
                  )}
                >
                  {data.state.name}
                </div>
              )}
            </div>
            {data.order.cash_on_delivery === 'Yes' && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Pay on delivery ·{' '}
                <strong className="text-slate-900 dark:text-white">
                  ৳ {Number(data.order.collectable_amount || 0).toLocaleString()}
                </strong>
              </div>
            )}
          </section>
        )}

        {/* Tracking card */}
        {!loading && !error && (data?.events?.length > 0 || data?.state) && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
              Tracking Details
            </div>

            {/* Progress bar */}
            <div className="mb-6">
              <div className="relative">
                <div className="absolute left-3 right-3 top-3 h-0.5 bg-slate-200 dark:bg-slate-800" />
                {currentStage > 0 && (
                  <div
                    className="absolute left-3 top-3 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600 transition-all"
                    style={{
                      width: `calc(${(currentStage / (STAGES.length - 1)) * 100}% - 24px)`,
                    }}
                  />
                )}
                <div className="relative flex justify-between">
                  {STAGES.map((s, i) => {
                    const reached = currentStage >= 0 && i <= currentStage;
                    const Icon = s.icon;
                    return (
                      <div key={s.key} className="flex flex-col items-center gap-1.5">
                        <div
                          className={clsx(
                            'flex h-7 w-7 items-center justify-center rounded-full ring-4',
                            reached
                              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white ring-emerald-500/20'
                              : 'bg-slate-100 text-slate-400 ring-white dark:bg-slate-800 dark:ring-slate-900',
                          )}
                        >
                          <Icon size={14} />
                        </div>
                        <div
                          className={clsx(
                            'text-[11px] font-medium',
                            reached
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-400',
                          )}
                        >
                          {s.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Activity log grouped by stage */}
            <ul className="space-y-4">
              {STAGES.map((s, i) => {
                const list = grouped.get(s.key) || [];
                const reached = list.length > 0;
                return (
                  <li key={s.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className={clsx(
                          'flex h-5 w-5 items-center justify-center rounded-full ring-1',
                          reached
                            ? 'bg-emerald-500 text-white ring-emerald-500/30'
                            : 'bg-white text-slate-400 ring-slate-300 dark:bg-slate-900 dark:ring-slate-700',
                        )}
                      >
                        <CheckCircle2 size={11} />
                      </div>
                      {i < STAGES.length - 1 && (
                        <div
                          className={clsx(
                            'mt-1 w-0.5 flex-1',
                            reached
                              ? 'bg-emerald-300 dark:bg-emerald-700'
                              : 'bg-slate-200 dark:bg-slate-800',
                          )}
                        />
                      )}
                    </div>
                    <div className="flex-1 pb-4">
                      <div className="text-sm font-bold text-slate-900 dark:text-white">
                        {s.label}
                      </div>
                      {list.length > 0 && (
                        <ul className="mt-1.5 space-y-2">
                          {list.map((e, idx) => (
                            <li key={idx}>
                              <div className="text-[13px] text-slate-700 dark:text-slate-300">
                                - {e.description}
                              </div>
                              {e.at && (
                                <div className="text-[11px] text-slate-500">
                                  {formatTimestamp(e.at)}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                );
              })}
              {otherEvents.length > 0 && (
                <li className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Other updates
                  </div>
                  <ul className="mt-2 space-y-2">
                    {otherEvents.map((e, idx) => (
                      <li key={idx}>
                        <div className="text-[13px] text-slate-700 dark:text-slate-300">
                          - {e.description}
                        </div>
                        {e.at && (
                          <div className="text-[11px] text-slate-500">
                            {formatTimestamp(e.at)}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </li>
              )}
            </ul>
          </section>
        )}

        <p className="mt-6 text-center text-[11px] text-slate-400">
          Tracking data provided by Pathao. Updates may take a few minutes to
          appear here after each event.
        </p>
      </main>
    </div>
  );
}
