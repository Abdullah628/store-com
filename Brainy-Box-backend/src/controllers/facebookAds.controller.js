import jwt from 'jsonwebtoken';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { Company } from '../models/company.model.js';
import { config } from '../config/env.js';
import { cacheable, invalidate } from '../utils/cache.js';
import { trackingBaseUrl } from '../services/templateVars.js';
import {
  buildOAuthDialogUrl,
  exchangeCodeForToken,
  exchangeForLongLivedToken,
  listAdAccounts,
  fetchCampaignInsights,
  fetchAccountSummary,
  fetchCampaignStatuses,
} from '../services/facebookAds.service.js';
import {
  describeRow,
  derive,
  readRow,
  fillDays,
} from '../services/facebookAdsMetrics.js';
import {
  resolveAdRange,
  isAdAccountConnected,
  fxRateFor,
  getDailyInsightRows,
  clearAdSpendFailures,
} from '../services/adSpend.service.js';

function isManagerOrAbove(role) {
  return ['master', 'owner', 'manager'].includes(role);
}

function callbackRedirectUri() {
  // Facebook redirects the BROWSER here after the user approves/denies —
  // must exactly match a "Valid OAuth Redirect URI" registered on the
  // Facebook App, and must be reachable from the internet in production
  // (config.publicUrl), not the portal's own URL.
  return `${config.publicUrl}/api/facebook-ads/callback`;
}

function defaultDateRange(query) {
  const until = query.endDate || new Date().toISOString().slice(0, 10);
  const since =
    query.startDate ||
    new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  return { since, until };
}

// The dashboard's numbers embed the ad account's spend (Total Expenses, Net
// Profit, the daily charts), so anything that changes what the connection
// means has to drop them or they'd keep showing the old figures until the
// cache aged out.
async function dropDashboardCaches() {
  clearAdSpendFailures();
  await Promise.all([invalidate('dashboard:'), invalidate('fbads:')]);
}

// GET /api/facebook-ads/connect-url — authenticated. Returns the Facebook
// OAuth dialog URL for the frontend to navigate the BROWSER to directly
// (window.location.href = url), not fetch — a redirect followed by axios
// would just hand the JS caller Facebook's HTML instead of actually
// sending the user there. Identity for the eventual callback (which
// arrives with no Authorization header, since it's Facebook's server
// redirecting the browser, not our own SPA) travels in a short-lived
// signed `state` value instead.
export const getConnectUrl = asyncHandler(async (req, res) => {
  const { facebookAppId } = req.company;
  if (!facebookAppId) {
    return res.status(400).json({
      error:
        'Set a Facebook App ID first — Settings → Messaging → Facebook — the same app is reused for Ads.',
    });
  }
  const state = jwt.sign(
    { companyId: String(req.company._id), purpose: 'fb_ads_connect' },
    config.auth.jwtSecret,
    { expiresIn: '10m' },
  );
  const url = buildOAuthDialogUrl({
    appId: facebookAppId,
    redirectUri: callbackRedirectUri(),
    state,
  });
  res.json({ url });
});

// GET /api/facebook-ads/callback — PUBLIC (mounted before requireAuth in
// routes/index.js). Facebook calls this directly on the user's browser;
// there is no session/JWT to read here, so the company is recovered
// entirely from the signed `state` param this same server issued a
// moment ago in getConnectUrl.
export const handleCallback = asyncHandler(async (req, res) => {
  const { code, state, error, error_description: errorDescription } = req.query;
  const redirectToPortal = (qs) =>
    res.redirect(`${trackingBaseUrl()}/settings?tab=messaging&channel=facebook&${qs}`);

  if (error) {
    return redirectToPortal(`fbAdsError=${encodeURIComponent(errorDescription || error)}`);
  }
  if (!code || !state) {
    return redirectToPortal('fbAdsError=Missing code or state from Facebook');
  }

  let payload;
  try {
    payload = jwt.verify(state, config.auth.jwtSecret);
  } catch {
    return redirectToPortal('fbAdsError=This connection link expired — try connecting again');
  }
  if (payload.purpose !== 'fb_ads_connect' || !payload.companyId) {
    return redirectToPortal('fbAdsError=Invalid connection request');
  }

  const company = await Company.findById(payload.companyId);
  if (!company) return redirectToPortal('fbAdsError=Company not found');

  const { facebookAppId, facebookAppSecret } = company.decryptCreds();
  if (!facebookAppId || !facebookAppSecret) {
    return redirectToPortal('fbAdsError=Facebook App ID/Secret is no longer configured');
  }

  try {
    const redirectUri = callbackRedirectUri();
    const shortLived = await exchangeCodeForToken({
      appId: facebookAppId,
      appSecret: facebookAppSecret,
      redirectUri,
      code,
    });
    const longLived = await exchangeForLongLivedToken({
      appId: facebookAppId,
      appSecret: facebookAppSecret,
      shortLivedToken: shortLived.access_token,
    });

    company.facebookAdsAccessToken = longLived.access_token;
    company.facebookAdsTokenExpiresAt = new Date(
      Date.now() + (longLived.expires_in || 5184000) * 1000,
    );
    company.facebookAdsConnectedAt = new Date();
    // Force a fresh account pick every time we (re)connect — the token
    // may now belong to a different Facebook user/account set than
    // whatever was selected before.
    company.facebookAdsAccountId = '';
    company.facebookAdsAccountName = '';
    await company.save();
  } catch (err) {
    return redirectToPortal(`fbAdsError=${encodeURIComponent(err.message || 'Could not connect to Facebook')}`);
  }

  redirectToPortal('fbAdsConnected=1');
});

// GET /api/facebook-ads/status — authenticated.
export const getStatus = asyncHandler(async (req, res) => {
  const c = req.company;
  const connected = !!c.facebookAdsAccessToken;
  const expiresAt = c.facebookAdsTokenExpiresAt || null;
  const expiresAtMs = expiresAt ? new Date(expiresAt).getTime() : null;
  res.json({
    connected,
    accountSelected: !!c.facebookAdsAccountId,
    accountId: c.facebookAdsAccountId || '',
    accountName: c.facebookAdsAccountName || '',
    connectedAt: c.facebookAdsConnectedAt || null,
    tokenExpiresAt: expiresAt,
    expired: expiresAtMs != null && expiresAtMs < Date.now(),
    expiringSoon: expiresAtMs != null && expiresAtMs - Date.now() < 7 * 86400000,
    fxRate: Number(c.facebookAdsFxRate) || 0,
    countAsExpense: c.facebookAdsCountAsExpense !== false,
  });
});

// GET /api/facebook-ads/accounts — authenticated. Lists ad accounts the
// CONNECTED token can see, for the "pick an account" step (right after
// first connecting, or when switching accounts later).
export const listAccounts = asyncHandler(async (req, res) => {
  const { facebookAdsAccessToken } = req.company.decryptCreds();
  if (!facebookAdsAccessToken) {
    return res.status(400).json({ error: 'Not connected to Facebook yet' });
  }
  const accounts = await listAdAccounts(facebookAdsAccessToken);
  res.json({
    items: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      status: a.account_status,
      currency: a.currency,
    })),
  });
});

// POST /api/facebook-ads/select-account — authenticated, admin-only.
export const selectAccount = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { accountId, accountName } = req.body || {};
  if (!accountId) return res.status(400).json({ error: 'accountId is required' });
  await Company.updateOne(
    { _id: req.company._id },
    { $set: { facebookAdsAccountId: accountId, facebookAdsAccountName: accountName || '' } },
  );
  await dropDashboardCaches();
  res.json({ ok: true });
});

// POST /api/facebook-ads/disconnect — authenticated, admin-only.
export const disconnect = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  await Company.updateOne(
    { _id: req.company._id },
    {
      $set: {
        facebookAdsAccessToken: '',
        facebookAdsTokenExpiresAt: null,
        facebookAdsAccountId: '',
        facebookAdsAccountName: '',
        facebookAdsConnectedAt: null,
      },
    },
  );
  await dropDashboardCaches();
  res.json({ ok: true, disconnected: true });
});

// POST /api/facebook-ads/settings — authenticated, admin-only. The two
// choices that decide how Meta ad spend enters the dashboard's expenses:
//   fxRate         ৳ per 1 unit of the ad account's currency (ignored when
//                  the account is already BDT). 0 clears it.
//   countAsExpense whether ad spend is added to Total Expenses / Net Profit
export const updateSettings = asyncHandler(async (req, res) => {
  if (!isManagerOrAbove(req.user.role)) {
    return res.status(403).json({ error: 'Manager role required' });
  }
  const { fxRate, countAsExpense } = req.body || {};
  const $set = {};
  if (fxRate !== undefined) {
    const rate = Number(fxRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100000) {
      return res.status(400).json({ error: 'Exchange rate must be a number of ৳ per 1 unit' });
    }
    $set.facebookAdsFxRate = rate;
  }
  if (countAsExpense !== undefined) {
    if (typeof countAsExpense !== 'boolean') {
      return res.status(400).json({ error: 'countAsExpense must be true or false' });
    }
    $set.facebookAdsCountAsExpense = countAsExpense;
  }
  if (Object.keys($set).length === 0) {
    return res.status(400).json({ error: 'Nothing to update' });
  }
  await Company.updateOne({ _id: req.company._id }, { $set });
  await dropDashboardCaches();
  res.json({ ok: true, fxRate: $set.facebookAdsFxRate, countAsExpense: $set.facebookAdsCountAsExpense });
});

// GET /api/facebook-ads/insights?startDate=&endDate= — authenticated.
// Default range: trailing 30 days. Cached for 15 min per company+account+
// range, same idea as dashboard.controller.js's cacheable() wrapping.
export const getInsights = asyncHandler(async (req, res) => {
  const { facebookAdsAccessToken } = req.company.decryptCreds();
  const accountId = req.company.facebookAdsAccountId;
  if (!facebookAdsAccessToken || !accountId) {
    return res.status(400).json({ error: 'Connect a Facebook Ad Account first' });
  }
  const { since, until } = defaultDateRange(req.query);
  const cacheKey = `fbads:${req.company._id}:${accountId}:${since}:${until}`;

  const [summary, campaigns] = await Promise.all([
    cacheable(`${cacheKey}:summary`, 900, () =>
      fetchAccountSummary({ accessToken: facebookAdsAccessToken, adAccountId: accountId, since, until }),
    ),
    cacheable(`${cacheKey}:campaigns`, 900, () =>
      fetchCampaignInsights({ accessToken: facebookAdsAccessToken, adAccountId: accountId, since, until }),
    ),
  ]);

  res.json({ range: { since, until }, summary, campaigns });
});

// GET /api/facebook-ads/dashboard?startDate=&endDate=[&refresh=1] —
// authenticated. Everything the dashboard's Facebook Ads section draws, for
// the SAME date range the rest of the dashboard is filtered to (an empty
// range means "all time", capped by Meta at ~3 years).
//
// Money is returned in ৳ whenever it can be converted (account already in
// BDT, or the merchant saved a rate) — `moneyCurrency` says which currency
// the money fields are actually in, so the UI never labels USD as ৳.
//
// Facebook being unreachable is a normal state for this panel, not a server
// error: it answers 200 with state 'error' and the reason, so the section
// can show it inline beside the connection warnings.
export const getDashboardReport = asyncHandler(async (req, res) => {
  const company = req.company;
  const expiresAtMs = company.facebookAdsTokenExpiresAt
    ? new Date(company.facebookAdsTokenExpiresAt).getTime()
    : null;
  const base = {
    connected: !!company.facebookAdsAccessToken,
    accountSelected: !!company.facebookAdsAccountId,
    accountId: company.facebookAdsAccountId || '',
    accountName: company.facebookAdsAccountName || '',
    expired: expiresAtMs != null && expiresAtMs < Date.now(),
    expiringSoon: expiresAtMs != null && expiresAtMs - Date.now() < 7 * 86400000,
    fxRate: Number(company.facebookAdsFxRate) || 0,
    countAsExpense: company.facebookAdsCountAsExpense !== false,
  };

  if (!isAdAccountConnected(company)) {
    return res.json({ ...base, state: base.connected ? 'no_account' : 'not_connected' });
  }

  const range = resolveAdRange(req.query);
  if (!range) {
    return res.status(400).json({ error: 'The start date is after the end date' });
  }
  if (req.query.refresh === '1') await invalidate('fbads:');

  const accountId = company.facebookAdsAccountId;
  const { facebookAdsAccessToken: accessToken } = company.decryptCreds();
  const { since, until } = range;
  const key = `fbads:report:${accountId}:${since}:${until}`;

  let dailyRows;
  let summaryRow;
  let campaignRows;
  let statusRows;
  try {
    [dailyRows, summaryRow, campaignRows, statusRows] = await Promise.all([
      getDailyInsightRows(company, range),
      cacheable(`${key}:summary`, 900, () =>
        fetchAccountSummary({ accessToken, adAccountId: accountId, since, until }),
      ),
      cacheable(`${key}:campaigns`, 900, () =>
        fetchCampaignInsights({ accessToken, adAccountId: accountId, since, until }),
      ),
      // Live status is a nicety (an "Active" / "Paused" chip) — losing it
      // must not cost the whole panel.
      cacheable(`fbads:statuses:${accountId}`, 900, () =>
        fetchCampaignStatuses({ accessToken, adAccountId: accountId }),
      ).catch(() => []),
    ]);
  } catch (err) {
    return res.json({
      ...base,
      state: 'error',
      error: err.message || 'Could not reach Facebook',
      // 190 = Meta's "access token is invalid / expired / revoked".
      needsReconnect: err.fbErrorCode === 190 || base.expired,
    });
  }

  const currency =
    summaryRow?.account_currency ||
    dailyRows.find((r) => r.account_currency)?.account_currency ||
    campaignRows.find((r) => r.account_currency)?.account_currency ||
    'BDT';
  const rate = fxRateFor(company, currency);
  const applied = rate > 0 ? rate : 1; // unconverted (native currency) until a rate is saved

  const byDay = new Map(
    dailyRows.map((r) => [r.date_start, { date: r.date_start, ...derive(readRow(r), applied) }]),
  );
  const summary = summaryRow ? describeRow(summaryRow, applied) : null;
  const statusById = new Map(statusRows.map((s) => [s.id, s]));
  const campaigns = campaignRows
    .map((r) => ({
      id: r.campaign_id,
      name: r.campaign_name,
      objective: r.objective || statusById.get(r.campaign_id)?.objective || null,
      status: statusById.get(r.campaign_id)?.effective_status || null,
      ...describeRow(r, applied),
    }))
    .sort((a, b) => b.spend - a.spend);

  res.json({
    ...base,
    state: 'ready',
    range: { since, until },
    currency,
    moneyCurrency: rate > 0 ? 'BDT' : currency,
    rate,
    needsRate: rate === 0,
    summary,
    daily: fillDays(byDay, since, until),
    campaigns,
  });
});
