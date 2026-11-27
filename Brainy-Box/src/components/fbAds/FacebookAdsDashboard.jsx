import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import {
  Facebook,
  Megaphone,
  TrendingUp,
  ShoppingCart,
  Target,
  Eye,
  Users,
  Repeat,
  MousePointerClick,
  Percent,
  Coins,
  BarChart3,
  FileText,
  ShoppingBag,
  CreditCard,
  Wallet,
  AlertTriangle,
  CheckCircle2,
  Info,
  Settings2,
} from 'lucide-react';
import StatCard from '../StatCard.jsx';
import Skeleton from '../Skeleton.jsx';
import Spinner from '../Spinner.jsx';
import { useToast } from '../Toast.jsx';
import { updateFacebookAdsSettings } from '../../api/client.js';
import { calendarDateToDMY } from '../../utils/datetime.js';
import { fmtInt, fmtDec } from '../../utils/chartFormat.js';
import { makeMoney, pointsFor } from './format.js';
import FacebookAdsCharts from './FacebookAdsCharts.jsx';
import CampaignTable from './CampaignTable.jsx';

const SETTINGS_PATH = '/settings?tab=messaging&channel=facebook';

function Switch({ checked, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-50',
        checked ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600',
      )}
    >
      <span
        className={clsx(
          'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

function Notice({ tone, icon: Icon, children }) {
  const tones = {
    good: 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300',
    warn: 'border-amber-200 bg-amber-50/80 text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300',
    bad: 'border-rose-200 bg-rose-50/80 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300',
    info: 'border-slate-200 bg-white/60 text-slate-600 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300',
  };
  return (
    <div className={clsx('flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed', tones[tone])}>
      <Icon size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Header({ report, rangeText, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1877F2] text-white shadow-sm">
          <Facebook size={17} />
        </span>
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Facebook Ads
            {report?.accountName && (
              <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">{report.accountName}</span>
            )}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Spend, reach and results{rangeText ? ` · ${rangeText}` : ''}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const linkBtn =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white/70 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900';

/**
 * The dashboard's Facebook Ads section. Everything follows the dashboard's
 * date range (the parent refetches `report` when it changes) and the ad spend
 * it shows is the very number added to Total Expenses / Net Profit.
 */
export default function FacebookAdsDashboard({ report, loading, error, dashboard, canManage, onSettingsSaved }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [rateDraft, setRateDraft] = useState('');

  useEffect(() => {
    setRateDraft(report?.fxRate ? String(report.fxRate) : '');
  }, [report?.fxRate]);

  const granularity = dashboard?.granularity === 'day' ? 'day' : 'month';
  const per = granularity === 'day' ? 'day' : 'month';
  const points = useMemo(() => pointsFor(report?.daily, granularity), [report?.daily, granularity]);
  const money = useMemo(() => makeMoney(report), [report]);

  async function save(payload, message) {
    setSaving(true);
    try {
      await updateFacebookAdsSettings(payload);
      toast.success(message);
      await onSettingsSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save that');
    } finally {
      setSaving(false);
    }
  }

  if (loading && !report) {
    return (
      <section className="space-y-4">
        <Skeleton height="h-9" width="w-56" />
        <Skeleton height="h-28" />
        <Skeleton height="h-64" />
      </section>
    );
  }
  if (!report) {
    return error ? (
      <Notice tone="bad" icon={AlertTriangle}>
        Couldn&apos;t load Facebook Ads: {error}
      </Notice>
    ) : null;
  }

  // ── not connected yet: a nudge for people who can act on it, nothing for the rest
  if (report.state === 'not_connected' || report.state === 'no_account') {
    if (!canManage) return null;
    const needsAccount = report.state === 'no_account';
    return (
      <section>
        <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1877F2] text-white">
              <Facebook size={18} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {needsAccount ? 'Pick a Facebook ad account' : 'Connect Facebook Ads'}
              </h2>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {needsAccount
                  ? 'You are logged in to Facebook — choose which ad account to read.'
                  : 'See ad spend, reach, clicks and purchases here, and count ad spend in your expenses and profit.'}
              </div>
            </div>
          </div>
          <Link to={SETTINGS_PATH} className={linkBtn}>
            <Settings2 size={13} /> {needsAccount ? 'Choose account' : 'Connect'}
          </Link>
        </div>
      </section>
    );
  }

  const rangeText = report.range
    ? `${calendarDateToDMY(report.range.since)} → ${calendarDateToDMY(report.range.until)}`
    : '';
  const connectionBadge = report.expired ? (
    <span className="rounded-md bg-rose-500/10 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
      Connection expired
    </span>
  ) : report.expiringSoon ? (
    <span className="rounded-md bg-amber-500/10 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
      Connection expires soon
    </span>
  ) : null;

  const headerActions = (
    <>
      {connectionBadge}
      <Link to={SETTINGS_PATH} className={linkBtn}>
        <Settings2 size={13} /> {report.state === 'error' && report.needsReconnect ? 'Reconnect' : 'Manage connection'}
      </Link>
    </>
  );

  // ── Facebook itself failed (token revoked, network…) — say so, keep the rest of the page
  if (report.state === 'error') {
    return (
      <section className="space-y-3">
        <Header report={report} rangeText="">
          {headerActions}
        </Header>
        <Notice tone="bad" icon={AlertTriangle}>
          Couldn&apos;t read your ad account: {report.error}
          {report.needsReconnect
            ? ' — the Facebook login has expired or been revoked, so reconnect it.'
            : ' — it may be a temporary Facebook problem; try Refresh in a moment.'}{' '}
          Ad spend is not included in expenses until this works.
        </Notice>
      </section>
    );
  }

  const S = report.summary;
  const totals = dashboard?.totals || {};
  const ads = dashboard?.ads || {};
  const revenue = totals.revenue || 0;
  const orders = totals.orders || 0;
  const spend = S?.spend || 0;
  // Store-level ratios only mean something when spend is in ৳ like revenue.
  const canRatio = money.isBdt && spend > 0;
  const storeRoas = canRatio ? revenue / spend : 0;
  const marketingLogged = totals.manualMarketing || 0;
  const isCounted = ads.counted && report.countAsExpense;

  return (
    <section className="space-y-4">
      <Header report={report} rangeText={rangeText}>
        {headerActions}
      </Header>

      {/* How this spend enters expenses */}
      <div className="space-y-2">
        {report.needsRate ? (
          <Notice tone="warn" icon={AlertTriangle}>
            Your ad account is billed in <strong>{report.currency}</strong>, but your expenses are in ৳. Until you
            enter an exchange rate, the amounts below stay in {report.currency} and{' '}
            <strong>ad spend is not counted</strong> in Total Expenses or Net Profit.
          </Notice>
        ) : isCounted ? (
          <Notice tone="good" icon={CheckCircle2}>
            <strong>{money.big(spend)}</strong> of ad spend is included in Total Expenses and Net Profit for these
            dates.
          </Notice>
        ) : !report.countAsExpense ? (
          <Notice tone="info" icon={Info}>
            Ad spend is <strong>not</strong> being added to Total Expenses or Net Profit — the switch below is off.
          </Notice>
        ) : (
          <Notice tone="warn" icon={AlertTriangle}>
            Ad spend couldn&apos;t be added to expenses just now ({ads.error || 'Facebook did not answer'}). Try Refresh.
          </Notice>
        )}

        {isCounted && marketingLogged > 0 && (
          <Notice tone="warn" icon={AlertTriangle}>
            You also logged <strong>৳ {fmtInt(marketingLogged)}</strong> under{' '}
            <Link to="/expenses" className="font-semibold underline underline-offset-2">
              Expenses → Marketing
            </Link>{' '}
            in these dates. If that is the same Facebook spend, it is now counted twice — turn the switch off, or
            remove that expense.
          </Notice>
        )}

        {canManage && (
          <div className="glass flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl px-3 py-2.5">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <Switch
                checked={report.countAsExpense}
                disabled={saving}
                label="Add Facebook ad spend to expenses"
                onChange={(v) =>
                  save(
                    { countAsExpense: v },
                    v ? 'Ad spend is now counted in expenses' : 'Ad spend removed from expenses',
                  )
                }
              />
              Add Facebook ad spend to Total Expenses &amp; Net Profit
            </label>

            {report.currency !== 'BDT' && (
              <form
                className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
                onSubmit={(e) => {
                  e.preventDefault();
                  save({ fxRate: Number(rateDraft) }, 'Exchange rate saved');
                }}
              >
                <span className="font-medium">1 {report.currency} =</span>
                <span className="relative">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">৳</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={rateDraft}
                    onChange={(e) => setRateDraft(e.target.value)}
                    placeholder="e.g. 122"
                    aria-label={`Taka per 1 ${report.currency}`}
                    className="w-28 rounded-lg border border-slate-200 bg-white/80 py-1.5 pl-6 pr-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  />
                </span>
                <button
                  type="submit"
                  disabled={saving || !(Number(rateDraft) > 0) || Number(rateDraft) === report.fxRate}
                  className="rounded-lg bg-[#1877F2] px-3 py-1.5 font-semibold text-white transition hover:bg-[#1461CC] disabled:opacity-40"
                >
                  {saving ? <Spinner size={12} /> : 'Save rate'}
                </button>
                <span className="text-slate-400">Use the rate your card or bank really charges you.</span>
              </form>
            )}
          </div>
        )}
      </div>

      {!S ? (
        <div className="glass rounded-2xl p-5 text-sm text-slate-500 shadow-sm dark:text-slate-400">
          Facebook reported no ad delivery for these dates.
        </div>
      ) : (
        <>
          {/* Headline numbers */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Ad Spend"
              value={money.big(spend)}
              icon={Megaphone}
              accent="sky"
              sub={canRatio && revenue > 0 ? `${fmtDec((spend / revenue) * 100, 1)}% of store revenue` : 'Total spent on Facebook ads'}
            />
            <StatCard
              label="Store ROAS"
              value={canRatio ? `${fmtDec(storeRoas, 2)}x` : '—'}
              icon={TrendingUp}
              accent={canRatio && storeRoas < 1 ? 'rose' : 'emerald'}
              sub={
                canRatio
                  ? `Store revenue ÷ ad spend${S.roas > 0 ? ` · Meta reports ${fmtDec(S.roas, 2)}x` : ''}`
                  : 'Needs the exchange rate'
              }
            />
            <StatCard
              label="Purchases (Meta)"
              value={fmtInt(S.purchases)}
              icon={ShoppingCart}
              accent="amber"
              sub={S.purchases > 0 ? `${money.unit(S.costPerPurchase)} per purchase` : 'No purchases tracked by the pixel'}
            />
            <StatCard
              label="Ad cost per order"
              value={canRatio && orders > 0 ? money.unit(spend / orders) : '—'}
              icon={Target}
              accent="indigo"
              sub={`Spend ÷ ${fmtInt(orders)} store orders`}
            />
          </div>

          {/* Everything else Meta reports */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard compact label="Impressions" value={fmtInt(S.impressions)} icon={Eye} accent="indigo" />
            <StatCard compact label="Reach" value={fmtInt(S.reach)} icon={Users} accent="sky" sub="Unique people" />
            <StatCard compact label="Frequency" value={fmtDec(S.frequency, 2)} icon={Repeat} accent="amber" sub="Views per person" />
            <StatCard
              compact
              label="Link clicks"
              value={fmtInt(S.linkClicks)}
              icon={MousePointerClick}
              accent="emerald"
              sub={`${fmtInt(S.clicks)} clicks of any kind`}
            />
            <StatCard compact label="CTR (link)" value={`${fmtDec(S.ctr, 2)}%`} icon={Percent} accent="indigo" />
            <StatCard compact label="CPC (link)" value={money.unit(S.cpc)} icon={Coins} accent="rose" />
            <StatCard compact label="CPM" value={money.unit(S.cpm)} icon={BarChart3} accent="sky" sub="Per 1,000 impressions" />
            <StatCard compact label="Landing page views" value={fmtInt(S.landingPageViews)} icon={FileText} accent="amber" />
            <StatCard compact label="Added to cart" value={fmtInt(S.addToCart)} icon={ShoppingBag} accent="indigo" />
            <StatCard compact label="Started checkout" value={fmtInt(S.checkouts)} icon={CreditCard} accent="emerald" />
            <StatCard compact label="Purchase value" value={money.big(S.purchaseValue)} icon={Wallet} accent="emerald" sub="As Meta counts it" />
            <StatCard
              compact
              label="Cost / add to cart"
              value={money.unit(S.addToCart > 0 ? S.spend / S.addToCart : 0)}
              icon={ShoppingCart}
              accent="rose"
            />
          </div>

          <FacebookAdsCharts
            points={points}
            series={dashboard?.series}
            money={money}
            per={per}
            summary={S}
          />

          <CampaignTable campaigns={report.campaigns || []} summary={S} money={money} />
        </>
      )}
    </section>
  );
}
