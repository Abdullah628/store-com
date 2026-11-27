import { useEffect, useState } from 'react';
import {
  BarChart3,
  Link2,
  Unlink,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from './Toast.jsx';
import Spinner from './Spinner.jsx';

/**
 * Facebook Ads (Marketing API) connect + spend dashboard. Lives inside
 * the Messaging settings page's "Facebook" tab, right under the
 * Messenger form — it depends on the SAME facebookAppId/facebookAppSecret
 * that form saves (one Facebook App can hold both the Messenger and
 * Marketing API products), but is otherwise a fully independent widget:
 * an OAuth "Connect" button rather than a form to save, so it manages its
 * own state and talks to /api/facebook-ads/* directly instead of sharing
 * the parent form's state.
 */
export default function FacebookAdsPanel() {
  const toast = useToast();
  const [status, setStatus] = useState(null); // null while loading
  const [accounts, setAccounts] = useState(null);
  const [insights, setInsights] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadingInsights, setLoadingInsights] = useState(false);

  async function loadStatus() {
    try {
      const { data } = await api.get('/facebook-ads/status');
      setStatus(data);
      return data;
    } catch {
      setStatus({ connected: false, accountSelected: false, error: true });
      return null;
    }
  }

  // Pick up ?fbAdsConnected=1 / ?fbAdsError=... left by the backend's
  // OAuth callback redirect, show a toast, then scrub the URL so a page
  // refresh doesn't re-show it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('fbAdsError');
    const ok = params.get('fbAdsConnected');
    if (err) toast.error(err);
    if (ok) toast.success('Connected to Facebook — pick an ad account below');
    if (err || ok) {
      params.delete('fbAdsError');
      params.delete('fbAdsConnected');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status?.connected && !status?.accountSelected) {
      api
        .get('/facebook-ads/accounts')
        .then(({ data }) => setAccounts(data.items || []))
        .catch(() => setAccounts([]));
    }
  }, [status?.connected, status?.accountSelected]);

  useEffect(() => {
    if (!status?.connected || !status?.accountSelected) return;
    setLoadingInsights(true);
    api
      .get('/facebook-ads/insights')
      .then(({ data }) => setInsights(data))
      .catch((err) => {
        toast.error(err.response?.data?.error || 'Could not load ad spend');
        setInsights(null);
      })
      .finally(() => setLoadingInsights(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.connected, status?.accountSelected]);

  async function handleConnect() {
    setBusy(true);
    try {
      const { data } = await api.get('/facebook-ads/connect-url');
      window.location.href = data.url;
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not start Facebook connect');
      setBusy(false);
    }
  }

  async function handleSelectAccount(acc) {
    setBusy(true);
    try {
      await api.post('/facebook-ads/select-account', { accountId: acc.id, accountName: acc.name });
      toast.success(`Using ${acc.name}`);
      await loadStatus();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not select that account');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect() {
    if (!window.confirm('Disconnect this Facebook Ad Account? You can reconnect any time.')) return;
    setBusy(true);
    try {
      await api.post('/facebook-ads/disconnect');
      setInsights(null);
      setAccounts(null);
      await loadStatus();
      toast.success('Disconnected');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not disconnect');
    } finally {
      setBusy(false);
    }
  }

  if (status === null) {
    return (
      <div className="mt-4 flex items-center gap-2 rounded-2xl border border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800">
        <Spinner size={14} /> Checking Facebook Ads connection…
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-2xl border border-slate-200 bg-white/60 p-4 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="mb-3 flex items-center gap-2">
        <BarChart3 size={16} className="text-slate-500" />
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">Facebook Ads</h3>
        <span className="text-[11px] text-slate-400">— spend &amp; campaign performance</span>
      </div>

      {!status.connected && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleConnect}
            disabled={busy}
            className="flex items-center gap-1.5 rounded-lg bg-[#1877F2] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#1461CC] disabled:opacity-50"
          >
            <Link2 size={13} />
            {busy ? 'Redirecting…' : 'Connect Facebook Ads'}
          </button>
          <span className="text-xs text-slate-500">
            Not connected. Requires a Facebook App ID + Secret above (Marketing API product enabled).
          </span>
        </div>
      )}

      {status.connected && !status.accountSelected && (
        <div>
          <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">
            Connected — pick which ad account to pull data from:
          </p>
          {accounts === null ? (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Spinner size={13} /> Loading ad accounts…
            </div>
          ) : accounts.length === 0 ? (
            <p className="text-xs text-rose-500">
              This Facebook login has no ad accounts. Log in as someone with access to the ad
              account, or add this user in Business Settings.
            </p>
          ) : (
            <div className="space-y-1.5">
              {accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelectAccount(acc)}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-left text-xs transition hover:border-[#1877F2] hover:bg-[#1877F2]/5 disabled:opacity-50 dark:border-slate-700"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-100">{acc.name}</span>
                  <span className="text-slate-400">
                    {acc.id} · {acc.currency}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {status.connected && status.accountSelected && (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <CheckCircle2 size={14} className="text-emerald-500" />
              Connected as <strong>{status.accountName || status.accountId}</strong>
            </div>
            <button
              type="button"
              onClick={handleDisconnect}
              disabled={busy}
              className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-rose-600 disabled:opacity-50"
            >
              <Unlink size={12} /> Disconnect
            </button>
          </div>

          {(status.expired || status.expiringSoon) && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              {status.expired
                ? 'This connection has expired — reconnect to keep seeing fresh data.'
                : 'This connection expires soon — reconnect when convenient to avoid an interruption.'}
              <button
                type="button"
                onClick={handleConnect}
                className="ml-auto flex shrink-0 items-center gap-1 font-semibold underline underline-offset-2"
              >
                <RefreshCw size={12} /> Reconnect
              </button>
            </div>
          )}

          {loadingInsights ? (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Spinner size={13} /> Loading last 30 days…
            </div>
          ) : insights ? (
            <InsightsView insights={insights} />
          ) : (
            <p className="text-xs text-slate-400">No data available for this range.</p>
          )}
        </div>
      )}
    </div>
  );
}

function InsightsView({ insights }) {
  const s = insights.summary;
  const currency = s?.account_currency || '';
  const num = (v) => (v == null ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }));

  return (
    <div>
      <p className="mb-2 text-[11px] text-slate-400">
        {insights.range.since} → {insights.range.until}
      </p>
      {!s ? (
        <p className="text-xs text-slate-400">No spend recorded in this range.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Spend" value={`${currency} ${num(s.spend)}`} />
          <Stat label="Impressions" value={num(s.impressions)} />
          <Stat label="Clicks" value={num(s.clicks)} />
          <Stat label="CPC" value={s.cpc ? `${currency} ${num(s.cpc)}` : '—'} />
        </div>
      )}

      {insights.campaigns?.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-400 dark:border-slate-800">
                <th className="py-1.5 pr-3 font-medium">Campaign</th>
                <th className="py-1.5 pr-3 font-medium">Spend</th>
                <th className="py-1.5 pr-3 font-medium">Impressions</th>
                <th className="py-1.5 font-medium">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {insights.campaigns.map((c, i) => (
                <tr key={i} className="border-b border-slate-100 dark:border-slate-800/70">
                  <td className="py-1.5 pr-3 text-slate-700 dark:text-slate-200">{c.campaign_name}</td>
                  <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-300">
                    {c.account_currency} {num(c.spend)}
                  </td>
                  <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-300">{num(c.impressions)}</td>
                  <td className="py-1.5 text-slate-600 dark:text-slate-300">{num(c.clicks)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="text-sm font-bold text-slate-800 dark:text-slate-100">{value}</div>
    </div>
  );
}
