import axios from 'axios';
import { config } from '../config/env.js';

// Meta Marketing API — pulls ad account spend/campaign performance once a
// company has connected via OAuth (controllers/facebookAds.controller.js).
// Uses the SAME facebookAppId/facebookAppSecret the Facebook Messenger
// integration already stores per-company (company.model.js) as the OAuth
// client — one Facebook App can hold both the Messenger and Marketing API
// products at once, so a merchant who already set up Messenger doesn't
// need a second app.

const GRAPH_VERSION = 'v21.0';
const GRAPH_BASE = `${config.facebookGraph.origin}/${GRAPH_VERSION}`;

// Normalizes Graph API's nested `{ error: { message, type, code } }` error
// shape into a plain Error with a clean message and an HTTP-appropriate
// status, so the controller can just asyncHandler → errorHandler this
// without every caller re-parsing axios's response shape.
async function graphGet(url, params) {
  try {
    const { data } = await axios.get(url, { params, timeout: 20000 });
    return data;
  } catch (err) {
    const fbError = err.response?.data?.error;
    const message = fbError?.message || err.message || 'Facebook request failed';
    const status = err.response?.status;
    const e = new Error(`Facebook: ${message}`);
    e.status = status && status >= 400 && status < 500 ? 400 : 502;
    e.fbErrorCode = fbError?.code;
    throw e;
  }
}

// Graph list endpoints answer one page at a time and hand back a ready-made
// `paging.next` URL (access token and all) for the following page. Follows
// it until the list is exhausted; `maxPages` is a runaway guard, not an
// expected limit — 500 rows a page covers 3 years of daily rows in 3 pages.
async function graphGetAll(url, params, { maxPages = 10 } = {}) {
  const rows = [];
  let page = await graphGet(url, params);
  for (let i = 0; ; i += 1) {
    rows.push(...(page.data || []));
    const next = page.paging?.next;
    if (!next || i + 1 >= maxPages) break;
    page = await graphGet(next);
  }
  return rows;
}

export function buildOAuthDialogUrl({ appId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    response_type: 'code',
    // ads_read is enough for insights (spend/impressions/clicks/etc.).
    // No write scope requested — this integration never edits campaigns.
    scope: 'ads_read',
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

/** Exchange the OAuth `code` for a short-lived user access token. */
export async function exchangeCodeForToken({ appId, appSecret, redirectUri, code }) {
  return graphGet(`${GRAPH_BASE}/oauth/access_token`, {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
}

/** Trade a short-lived token for a long-lived one (~60 days). */
export async function exchangeForLongLivedToken({ appId, appSecret, shortLivedToken }) {
  return graphGet(`${GRAPH_BASE}/oauth/access_token`, {
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLivedToken,
  });
}

/** Every ad account this token's user can access. */
export async function listAdAccounts(accessToken) {
  const data = await graphGet(`${GRAPH_BASE}/me/adaccounts`, {
    fields: 'id,name,account_status,currency',
    access_token: accessToken,
    limit: 200,
  });
  return data.data || [];
}

// What every insights row is asked for. `actions` / `action_values` carry the
// pixel events (purchases, add-to-carts, …) and their conversion value;
// `inline_link_clicks` is Ads Manager's "Link clicks" (plain `clicks` also
// counts reactions, shares and profile taps, so it overstates interest).
const ROW_FIELDS = [
  'spend',
  'impressions',
  'reach',
  'clicks',
  'inline_link_clicks',
  'actions',
  'action_values',
  'account_currency',
];
// Only meaningful on a whole-range row: reach and frequency are UNIQUE-
// people numbers, so they can't be summed from per-day rows.
const RANGE_FIELDS = [...ROW_FIELDS, 'frequency', 'cpc', 'cpm', 'ctr'];

/** Per-campaign spend/performance for the given date range. */
export async function fetchCampaignInsights({ accessToken, adAccountId, since, until }) {
  return graphGetAll(`${GRAPH_BASE}/${adAccountId}/insights`, {
    access_token: accessToken,
    fields: ['campaign_id', 'campaign_name', 'objective', ...RANGE_FIELDS].join(','),
    level: 'campaign',
    time_range: JSON.stringify({ since, until }),
    limit: 500,
  });
}

/** One account-wide totals row for the given date range. */
export async function fetchAccountSummary({ accessToken, adAccountId, since, until }) {
  const data = await graphGet(`${GRAPH_BASE}/${adAccountId}/insights`, {
    access_token: accessToken,
    fields: RANGE_FIELDS.join(','),
    time_range: JSON.stringify({ since, until }),
  });
  return data.data?.[0] || null;
}

/**
 * One account-wide row PER DAY (`date_start` = that day, in the ad account's
 * own timezone). Days with no delivery are simply absent — callers that
 * chart it fill the gaps themselves.
 */
export async function fetchDailyInsights({ accessToken, adAccountId, since, until }) {
  return graphGetAll(`${GRAPH_BASE}/${adAccountId}/insights`, {
    access_token: accessToken,
    fields: ROW_FIELDS.join(','),
    level: 'account',
    time_increment: 1,
    time_range: JSON.stringify({ since, until }),
    limit: 500,
  });
}

/**
 * Per-AD performance for the range — one row per individual ad, not per
 * campaign. The marketing report ranks creatives with this (spend, CTR,
 * purchases, ROAS), which is the level a media buyer actually acts on:
 * you pause an ad, you rarely pause a whole campaign.
 */
export async function fetchAdInsights({ accessToken, adAccountId, since, until }) {
  return graphGetAll(`${GRAPH_BASE}/${adAccountId}/insights`, {
    access_token: accessToken,
    fields: ['ad_id', 'ad_name', 'campaign_name', 'adset_name', ...RANGE_FIELDS].join(','),
    level: 'ad',
    time_range: JSON.stringify({ since, until }),
    limit: 500,
  });
}

/** Live status (active / paused / …) for every campaign in the account. */
export async function fetchCampaignStatuses({ accessToken, adAccountId }) {
  return graphGetAll(`${GRAPH_BASE}/${adAccountId}/campaigns`, {
    access_token: accessToken,
    fields: 'id,name,effective_status,objective',
    limit: 500,
  });
}
