import axios from 'axios';
import axiosRetry from 'axios-retry';
import pLimit from 'p-limit';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { mock } from './mocks.js';
import {
  getActiveCompany,
  getActiveCompanyId,
  getTenantContext,
} from '../utils/tenantContext.js';
import * as mirrorReadPathao from './mirror/mirrorReadPathao.service.js';

const useMock = () => config.mock.pathao;

// Read-cutover gate — same semantics as woo.service. When active, the
// merchant-order read functions resolve from the local Pathao mirror.
// Sync jobs run with mirrorBypass so they always pull live.
function mirrorReadActive() {
  if (!config.mirror.readFromDb) return false;
  const ctx = getTenantContext();
  if (ctx?.mirrorBypass) return false;
  return !!getActiveCompany()?.mirrorEnabled;
}

const retryCfg = {
  retries: 3,
  retryDelay: axiosRetry.exponentialDelay,
  retryCondition: (err) =>
    axiosRetry.isNetworkOrIdempotentRequestError(err) ||
    [429, 502, 503, 504].includes(err.response?.status),
};

// Per-company { http, merchantHttp, tokenCache }. Each company has its own
// Pathao OAuth token; mixing them across tenants would leak data.
const tenantCache = new Map();

function getCreds() {
  const company = getActiveCompany();
  if (!company) {
    throw new Error('[pathao] no active company in this request');
  }
  return company.decryptCreds();
}

function getTenant() {
  const key = getActiveCompanyId() || '__none__';
  let entry = tenantCache.get(key);
  if (entry) return entry;
  const c = getCreds();
  if (!c.pathaoBaseUrl || !c.pathaoClientId || !c.pathaoClientSecret) {
    throw new Error('[pathao] active company has no Pathao credentials');
  }
  const http = axios.create({ baseURL: c.pathaoBaseUrl, timeout: 30000 });
  const merchantHttp = axios.create({
    baseURL: 'https://merchant.pathao.com',
    timeout: 30000,
  });
  axiosRetry(http, retryCfg);
  axiosRetry(merchantHttp, retryCfg);
  entry = {
    http,
    merchantHttp,
    creds: c,
    tokenCache: { accessToken: null, refreshToken: null, expiresAt: 0 },
  };
  tenantCache.set(key, entry);
  return entry;
}

export function invalidatePathaoTenant(companyId) {
  if (companyId == null) tenantCache.clear();
  else tenantCache.delete(String(companyId));
}

async function issueToken(tenant) {
  const { data } = await tenant.http.post('/aladdin/api/v1/issue-token', {
    client_id: tenant.creds.pathaoClientId,
    client_secret: tenant.creds.pathaoClientSecret,
    username: tenant.creds.pathaoUsername,
    password: tenant.creds.pathaoPassword,
    grant_type: 'password',
  });
  tenant.tokenCache = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  logger.info('[pathao] issued new access token');
  return tenant.tokenCache.accessToken;
}

async function refreshToken(tenant) {
  if (!tenant.tokenCache.refreshToken) return issueToken(tenant);
  try {
    const { data } = await tenant.http.post('/aladdin/api/v1/issue-token', {
      client_id: tenant.creds.pathaoClientId,
      client_secret: tenant.creds.pathaoClientSecret,
      refresh_token: tenant.tokenCache.refreshToken,
      grant_type: 'refresh_token',
    });
    tenant.tokenCache = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in - 60) * 1000,
    };
    return tenant.tokenCache.accessToken;
  } catch {
    return issueToken(tenant);
  }
}

async function getAccessToken(tenant) {
  if (
    tenant.tokenCache.accessToken &&
    Date.now() < tenant.tokenCache.expiresAt
  ) {
    return tenant.tokenCache.accessToken;
  }
  return tenant.tokenCache.refreshToken
    ? refreshToken(tenant)
    : issueToken(tenant);
}

async function bearerRequest(client, method, url, { params, body, responseType } = {}) {
  const tenant = getTenant();
  const token = await getAccessToken(tenant);
  try {
    const res = await client.request({
      method,
      url,
      params,
      data: body,
      responseType,
      headers: { Authorization: `Bearer ${token}` },
    });
    return res;
  } catch (err) {
    if (err.response?.status === 401) {
      tenant.tokenCache = { accessToken: null, refreshToken: null, expiresAt: 0 };
      const fresh = await getAccessToken(tenant);
      const res = await client.request({
        method,
        url,
        params,
        data: body,
        responseType,
        headers: { Authorization: `Bearer ${fresh}` },
      });
      return res;
    }
    throw err;
  }
}

async function authedRequest(method, url, opts = {}) {
  const { http } = getTenant();
  const res = await bearerRequest(http, method, url, opts);
  return res.data;
}

async function merchantAuthedRequest(method, url, opts = {}) {
  const { merchantHttp } = getTenant();
  const res = await bearerRequest(merchantHttp, method, url, opts);
  return res.data;
}

async function merchantAuthedRequestRaw(method, url, opts = {}) {
  const { merchantHttp } = getTenant();
  return bearerRequest(merchantHttp, method, url, opts);
}

/**
 * Health check. Returns true if we can issue a token.
 */
export async function pingPathao() {
  if (useMock()) return true;
  if (!getActiveCompany()) return false;
  try {
    await getAccessToken(getTenant());
    return true;
  } catch (err) {
    logger.warn(`[pathao] ping failed: ${err.message}`);
    return false;
  }
}

/**
 * GET /aladdin/api/v1/stores
 */
export async function fetchStores() {
  if (useMock()) {
    return [
      {
        store_id: 275216,
        store_name: 'Brainy Box (mock)',
        store_address: 'Demo address',
        is_active: 1,
        city_id: 1,
        zone_id: 300,
        hub_id: 280,
      },
    ];
  }
  const res = await authedRequest('GET', '/aladdin/api/v1/stores');
  return res?.data?.data ?? [];
}

export async function fetchConsignmentInfo(consignmentId) {
  if (useMock()) {
    return mock.consignments().find((c) => c.consignment_id === consignmentId);
  }
  const res = await authedRequest(
    'GET',
    `/aladdin/api/v1/orders/${consignmentId}/info`,
  );
  return res?.data ?? null;
}

// ── Granular delivery timeline ──────────────────────────────────────
//
// Pathao's merchant tracking page shows a full activity log per
// consignment ("Pickup requested", "Assigned to Tuhin Mia for pickup",
// "Received at pickup hub: Badda", "Dispatched from Cumilla Sorting",
// "Assigned to Imtiaj Ahmed for delivery", etc.) with timestamps. The
// path that backs that view isn't documented for merchant API tokens,
// but a few candidate URLs respond when the merchant bearer is sent.
// We try them in order and return the first non-empty payload.
//
// The default path list covers what we know works. To override or
// extend without a code change, set the env var:
//   PATHAO_TIMELINE_PATHS="/aladdin/api/v1/orders/{id}/logs,/api/v1/orders/{id}/logs"
// Each path may include the `{id}` placeholder which gets the
// consignment id swapped in.
const DEFAULT_TIMELINE_PATHS = [
  '/aladdin/api/v1/orders/{id}/logs',
  '/aladdin/api/v1/orders/{id}/events',
  '/aladdin/api/v1/orders/{id}/timeline',
  '/aladdin/api/v1/orders/{id}/tracking',
  '/aladdin/api/v1/orders/{id}/history',
];

function timelineCandidatePaths() {
  const override = process.env.PATHAO_TIMELINE_PATHS;
  if (override && override.trim()) {
    return override
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return DEFAULT_TIMELINE_PATHS;
}

// Normalise the wildly different event payloads Pathao could return
// (the logs/events/timeline endpoints aren't documented for merchant
// tokens, so we accept several common shapes). Output is always a
// flat array of `{ status, description, location, courierName, at }`
// sorted oldest → newest so the frontend can render them as a vertical
// log without further massaging.
function normaliseTimelineEvents(raw) {
  if (!raw) return [];
  // Most Pathao responses wrap real data in `{ data: ... }`. Unwrap one
  // level so the same logic handles `{data: {events: []}}` and
  // `{events: []}`.
  const root = raw?.data ?? raw;
  let events =
    (Array.isArray(root) && root) ||
    root?.events ||
    root?.logs ||
    root?.history ||
    root?.timeline ||
    root?.tracking ||
    root?.activities ||
    [];
  if (!Array.isArray(events)) return [];

  const out = events
    .map((e) => {
      if (!e) return null;
      // Status/stage label — different APIs use different field names.
      const status =
        e.status ||
        e.order_status ||
        e.event ||
        e.event_name ||
        e.type ||
        '';
      // Human description ("Assigned to Tuhin Mia for pickup", etc.).
      const description =
        e.description ||
        e.message ||
        e.note ||
        e.remarks ||
        e.activity ||
        e.label ||
        status;
      const location = e.location || e.hub || e.hub_name || e.city || '';
      const courierName =
        e.courier_name || e.assignee || e.assignee_name || e.user_name || '';
      const at =
        e.created_at ||
        e.timestamp ||
        e.time ||
        e.updated_at ||
        e.event_at ||
        null;
      return { status, description, location, courierName, at };
    })
    .filter((e) => e && (e.description || e.status));

  // Sort oldest → newest. Falsy timestamps go last (we can't place them
  // on a real position so they trail the known events).
  out.sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : Number.POSITIVE_INFINITY;
    const tb = b.at ? Date.parse(b.at) : Number.POSITIVE_INFINITY;
    return ta - tb;
  });
  return out;
}

// Synthesize a stage-labelled timeline from the fields Pathao's
// /aladdin/api/v1/orders/{id}/info endpoint exposes. Used when the
// granular event-log endpoint either doesn't exist for merchant tokens
// or didn't return data for this consignment. The result isn't as rich
// as the real activity log (no "Dispatched from Cumilla Sorting" rows,
// etc. — those Pathao guards behind the merchant-panel session) but
// it does cover the major stage transitions with their timestamps so
// the operator sees a useful timeline regardless.
function synthesizeTimelineFromInfo(info) {
  if (!info) return [];
  const out = [];
  const push = (status, description, at, extra = {}) => {
    if (!description) return;
    out.push({
      status,
      description,
      location: extra.location || '',
      courierName: extra.courierName || '',
      at: at || null,
    });
  };

  const status = info.order_status || info.status || '';
  const statusUpdatedAt =
    info.order_status_updated_at ||
    info.status_updated_at ||
    info.updated_at ||
    null;

  // Accepted stage — every order has order_created_at.
  push(
    'Accepted',
    'Order received by Pathao (pickup requested).',
    info.order_created_at || info.created_at,
  );
  if (info.pickup_courier_name || info.pickup_assigned_to) {
    push(
      'Accepted',
      `Assigned to ${info.pickup_courier_name || info.pickup_assigned_to} for pickup.`,
      info.pickup_assigned_at || info.pickup_assignment_time,
    );
  }
  if (info.weight_updated_at || info.updated_weight) {
    push(
      'Accepted',
      info.previous_weight
        ? `Order weight has been updated from ${info.previous_weight}kg to ${info.weight || info.updated_weight}kg.`
        : 'Order weight has been updated.',
      info.weight_updated_at,
    );
  }

  // Picked stage — sorted_at usually marks the pickup-hub receive.
  if (info.picked_at || info.pickup_completed_at) {
    push(
      'Picked',
      `Picked up by ${info.pickup_courier_name || 'courier'}.`,
      info.picked_at || info.pickup_completed_at,
    );
  }
  if (info.sorted_at || info.received_at_hub) {
    push(
      'Picked',
      info.pickup_hub
        ? `Received at pickup hub: ${info.pickup_hub}.`
        : 'Received at pickup hub.',
      info.sorted_at || info.received_at_hub,
      { location: info.pickup_hub || '' },
    );
  }

  // In-Transit — best-effort from dispatch / transit timestamps.
  if (info.dispatched_at || info.transit_started_at) {
    push(
      'In-Transit',
      info.dispatched_from
        ? `Dispatched from ${info.dispatched_from}.`
        : 'Dispatched for delivery.',
      info.dispatched_at || info.transit_started_at,
      { location: info.dispatched_from || '' },
    );
  }
  if (info.received_at_delivery_hub) {
    push(
      'In-Transit',
      info.delivery_hub
        ? `Received at delivery hub: ${info.delivery_hub}.`
        : 'Received at delivery hub.',
      info.received_at_delivery_hub,
      { location: info.delivery_hub || '' },
    );
  }

  // Ready For Delivery — courier assignment.
  if (
    info.delivery_courier_name ||
    info.delivery_assigned_to ||
    info.assigned_for_delivery_at
  ) {
    const name = info.delivery_courier_name || info.delivery_assigned_to;
    const phone = info.delivery_courier_phone
      ? ` (${info.delivery_courier_phone})`
      : '';
    push(
      'Ready For Delivery',
      name
        ? `Assigned to ${name}${phone} for delivery.`
        : 'Assigned for delivery.',
      info.assigned_for_delivery_at || info.delivery_assigned_at,
      { courierName: name || '' },
    );
  }

  // Delivered — also captures the collected amount when we have it.
  const deliveredStatuses = new Set([
    'Delivered',
    'Delivery',
    'Partial Delivery',
  ]);
  if (deliveredStatuses.has(status)) {
    const collected = info.collected_amount ?? info.collectable_amount;
    push(
      'Delivered',
      collected != null
        ? `Delivered. Amount collected: ${collected}.`
        : 'Delivered.',
      info.delivered_at || statusUpdatedAt,
    );
  }

  // Anything else — surface the current status with its timestamp so
  // off-happy-path consignments (returned, cancelled, on-hold) still
  // get a tail event.
  if (status && !deliveredStatuses.has(status)) {
    push(
      status,
      `Status: ${status}.`,
      statusUpdatedAt,
    );
  }

  // Drop duplicates that landed at the same timestamp + description.
  const seen = new Set();
  const deduped = out.filter((e) => {
    const key = `${e.at || ''}::${e.description}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  deduped.sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : Number.POSITIVE_INFINITY;
    const tb = b.at ? Date.parse(b.at) : Number.POSITIVE_INFINITY;
    return ta - tb;
  });
  return deduped;
}

// Pathao's PUBLIC customer-tracking endpoint — the one their tracking
// website (https://merchant.pathao.com/tracking) calls under the hood.
// Takes phone_no + consignment_id as proof-of-ownership instead of a
// bearer token, so it works for ANY consignment (no merchant token
// scoping). Returns the full granular activity log Pathao shows on the
// public tracking page.
//
// Endpoint is on the merchant.pathao.com host (different from the
// aladdin courier API) and is NOT authed — we hit it with a raw axios
// call so we don't accidentally attach a bearer header that the
// public endpoint would reject.
export async function fetchPublicTracking({ consignmentId, phoneNo }) {
  if (!consignmentId || !phoneNo) return null;
  const url = 'https://merchant.pathao.com/api/v1/user/tracking';
  try {
    const res = await axios.post(
      url,
      { consignment_id: consignmentId, phone_no: phoneNo },
      {
        timeout: 15_000,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
      },
    );
    return res?.data?.data ?? null;
  } catch (err) {
    logger.warn(
      `[pathao] public tracking failed for ${consignmentId} / ${phoneNo}: ${err.response?.status || ''} ${err.message}`,
    );
    return null;
  }
}

// Normalise the public tracking endpoint's `log` array into our
// internal event shape. Each Pathao log entry looks like:
//   { desc, created_at, notes, grouped_status: [stageLabel,...,id,sub] }
// We pull the stage label out of grouped_status[0] so events sort
// neatly into the 5 stages on the frontend.
function normalisePublicTrackingLog(logArr) {
  if (!Array.isArray(logArr)) return [];
  return logArr
    .map((e) => {
      const stage = Array.isArray(e?.grouped_status)
        ? String(e.grouped_status[0] || '')
        : '';
      const description = e?.desc || e?.description || '';
      // Pathao appends "Amount Collected: 1530" as `notes` on Delivered
      // — fold it into the description so it shows on a single line.
      const finalDesc = e?.notes
        ? `${description}${description ? ' ' : ''}— ${e.notes}`
        : description;
      return {
        status: stage,
        description: finalDesc,
        location: '',
        courierName: '',
        at: e?.created_at || null,
      };
    })
    .filter((e) => e.description);
}

export async function fetchConsignmentTimeline(consignmentId) {
  if (!consignmentId) return { events: [], source: null };
  if (useMock()) {
    // Replay a representative timeline so the UI renders during
    // development without hitting the real API.
    const now = Date.now();
    const mins = (m) => new Date(now - m * 60_000).toISOString();
    return {
      source: 'mock',
      events: normaliseTimelineEvents({
        events: [
          { status: 'Accepted', description: 'Pickup requested.', at: mins(900) },
          { status: 'Accepted', description: 'Order confirmed.', at: mins(800) },
          {
            status: 'Accepted',
            description: 'Assigned to Tuhin Mia for pickup.',
            at: mins(700),
          },
          { status: 'Picked', description: 'Received at pickup hub: Badda.', at: mins(600) },
          { status: 'In-Transit', description: 'Dispatched from Badda.', at: mins(500) },
          {
            status: 'In-Transit',
            description: 'Received at Central Processing OSD.',
            at: mins(400),
          },
          {
            status: 'In-Transit',
            description: 'Dispatched from Cumilla Sorting.',
            at: mins(200),
          },
          {
            status: 'Ready For Delivery',
            description: 'Assigned to Imtiaj Ahmed (01704971888) for delivery.',
            at: mins(60),
          },
        ],
      }),
    };
  }
  // ── PRIMARY PATH ── Pathao's public customer-tracking endpoint.
  // No auth — needs phone_no + consignment_id. We get the phone from
  // the order-info endpoint (the same one that drives the order detail
  // page), so this hop is invisible to the caller.
  let info = null;
  try {
    info = await fetchConsignmentInfo(consignmentId);
  } catch (err) {
    logger.warn(
      `[pathao] timeline order-info lookup failed for ${consignmentId}: ${err.message}`,
    );
  }
  const phoneNo =
    info?.recipient_phone || info?.customer_phone || info?.phone || '';
  if (phoneNo) {
    const tracking = await fetchPublicTracking({ consignmentId, phoneNo });
    const events = normalisePublicTrackingLog(tracking?.log);
    if (events.length) {
      return {
        events,
        // state.{name,id} drives the horizontal progress bar on the
        // frontend (more accurate than guessing from order_status).
        state: tracking?.state || null,
        order: tracking?.order || null,
        source: 'public-tracking',
      };
    }
  }

  // ── SECONDARY PATH ── speculative event-log endpoints on aladdin.
  // Kept as a fallback in case Pathao adds merchant-token access to a
  // proper log endpoint in the future. Costless when they all 404.
  const paths = timelineCandidatePaths();
  for (const tpl of paths) {
    const path = tpl.replace('{id}', encodeURIComponent(consignmentId));
    try {
      const res = await authedRequest('GET', path);
      const events = normaliseTimelineEvents(res);
      if (events.length) {
        return { events, source: path };
      }
    } catch (err) {
      if (tpl === paths[0]) {
        logger.warn(
          `[pathao] timeline ${path} failed: ${err.response?.status || ''} ${err.message}`,
        );
      }
    }
  }

  // ── TERTIARY PATH ── synthesize from order-info fields. Last-ditch
  // when neither the public endpoint nor the speculative log endpoints
  // returned data (e.g. phone missing on the order record).
  const events = synthesizeTimelineFromInfo(info);
  if (events.length) {
    return { events, source: 'synthesized', rawInfo: info };
  }
  return { events: [], source: null, rawInfo: info };
}

export async function fetchConsignmentsByIds(ids = []) {
  if (!ids.length) return [];
  if (useMock()) {
    const list = mock.consignments();
    return ids
      .map((id) => list.find((c) => c.consignment_id === id))
      .filter(Boolean);
  }
  const limit = pLimit(5);
  const results = await Promise.all(
    ids.map((id) =>
      limit(async () => {
        try {
          return await fetchConsignmentInfo(id);
        } catch (err) {
          logger.warn(`[pathao] lookup ${id} failed: ${err.message}`);
          return null;
        }
      }),
    ),
  );
  return results.filter(Boolean);
}

export async function fetchCityList() {
  if (useMock()) {
    return [
      { city_id: 1, city_name: 'Dhaka' },
      { city_id: 2, city_name: 'Chittagong' },
      { city_id: 4, city_name: 'Rajshahi' },
    ];
  }
  const res = await authedRequest('GET', '/aladdin/api/v1/city-list');
  return res?.data?.data ?? [];
}

export async function fetchZoneList(cityId) {
  if (useMock()) {
    return [
      { zone_id: 298, zone_name: '60 feet' },
      { zone_id: 1070, zone_name: 'Abdullahpur Uttara' },
    ];
  }
  const res = await authedRequest(
    'GET',
    `/aladdin/api/v1/cities/${cityId}/zone-list`,
  );
  return res?.data?.data ?? [];
}

export async function fetchAreaList(zoneId) {
  if (useMock()) {
    return [
      { area_id: 37, area_name: 'Bonolota', home_delivery_available: true, pickup_available: true },
      { area_id: 3, area_name: 'Road 03', home_delivery_available: true, pickup_available: true },
    ];
  }
  const res = await authedRequest(
    'GET',
    `/aladdin/api/v1/zones/${zoneId}/area-list`,
  );
  return res?.data?.data ?? [];
}

export async function calculatePrice({
  storeId,
  itemType = 2,
  deliveryType = 48,
  itemWeight = 0.5,
  recipientCity,
  recipientZone,
}) {
  if (useMock()) {
    return { price: 80, discount: 0, final_price: 80 };
  }
  const res = await authedRequest('POST', '/aladdin/api/v1/merchant/price-plan', {
    body: {
      store_id: String(storeId),
      item_type: itemType,
      delivery_type: deliveryType,
      item_weight: itemWeight,
      recipient_city: recipientCity,
      recipient_zone: recipientZone,
    },
  });
  return res?.data ?? null;
}

export async function createConsignment(payload) {
  if (useMock()) {
    return {
      consignment_id: `MOCK${Date.now()}`,
      merchant_order_id: payload.merchant_order_id,
      order_status: 'Pending',
      delivery_fee: 80,
    };
  }
  try {
    const res = await authedRequest('POST', '/aladdin/api/v1/orders', { body: payload });
    return res?.data ?? null;
  } catch (err) {
    // Pathao 422s are the #1 cause of "ship to Pathao" failures. Log the
    // payload we sent + the field-level errors Pathao returned so the
    // failing field is visible in server logs alongside the request.
    if (err.response?.status === 422) {
      logger.error(
        `[pathao] createConsignment 422 — payload: ${JSON.stringify(payload)} — errors: ${JSON.stringify(err.response.data)}`,
      );
    }
    throw err;
  }
}

// Back-compat shim
export async function fetchAllConsignments() {
  return [];
}

// ────────────────────────────────────────────────────────────────────────
// Pathao Merchant Panel API
// ────────────────────────────────────────────────────────────────────────

export async function fetchInvoiceStats({ type = 'all', fromDate, toDate } = {}) {
  if (useMock()) {
    return {
      total_collected: 425000,
      total_fee: 28500,
      total_received: 380000,
      total_receivable: 16500,
    };
  }
  const params = { type };
  if (fromDate) params.from_date = fromDate;
  if (toDate) params.to_date = toDate;
  const res = await merchantAuthedRequest(
    'GET',
    `/api/v1/monetary/stats/invoice`,
    { params },
  );
  return res?.data ?? null;
}

export async function fetchInvoiceList({
  page = 1,
  limit = 20,
  type = 'all',
  fromDate,
  toDate,
} = {}) {
  if (useMock()) {
    return {
      data: [],
      current_page: 1,
      per_page: limit,
      total: 0,
      last_page: 1,
    };
  }
  const params = { type, page, limit };
  if (fromDate) params.from_date = fromDate;
  if (toDate) params.to_date = toDate;
  const res = await merchantAuthedRequest(
    'GET',
    '/api/v1/monetary/invoices/receivable',
    { params },
  );
  return res?.data ?? null;
}

export async function fetchAllInvoices({ fromDate, toDate, type = 'all' } = {}) {
  if (useMock()) return { data: [], total: 0 };
  const all = [];
  let page = 1;
  while (true) {
    const data = await fetchInvoiceList({
      page,
      limit: 100,
      type,
      fromDate,
      toDate,
    });
    const items = data?.data ?? [];
    all.push(...items);
    const lastPage = data?.last_page ?? data?.total_page ?? page;
    if (page >= lastPage || items.length === 0) break;
    page += 1;
    if (page > 50) break;
  }
  return { data: all, total: all.length };
}

export async function fetchInvoiceDetail(invoiceId) {
  if (useMock()) return null;
  const res = await merchantAuthedRequest(
    'GET',
    `/api/v1/monetary/invoices/${invoiceId}`,
  );
  return res?.data ?? null;
}

export async function fetchOrderStats({ type = 'active' } = {}) {
  if (useMock()) return null;
  const res = await merchantAuthedRequest('GET', '/api/v1/stats/order', {
    params: { type },
  });
  return res?.data ?? null;
}

// Pathao's higher-level "Merchant Order Summary" endpoint — returns
// roll-ups (Delivered / Processing / Returned / Paid Return / Total)
// with count, total_amount and percentage for each. This is what the
// merchant portal's own dashboard uses, so it always reconciles with
// what the operator sees there.
//
// The endpoint requires DD-MM-YYYY for `from`/`to`. The rest of our
// app passes YYYY-MM-DD around, so we convert here.
function toDdMmYyyy(s) {
  if (!s) return undefined;
  const raw = String(s).slice(0, 10);
  // already DD-MM-YYYY?
  if (/^\d{2}-\d{2}-\d{4}$/.test(raw)) return raw;
  // YYYY-MM-DD → DD-MM-YYYY
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  // last-resort: parse via Date and reformat
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export async function fetchOrderSummary({ fromDate, toDate } = {}) {
  if (useMock()) {
    return {
      delivered: {
        count: 6,
        total_amount: 12083,
        yet_to_process_amount: 0,
        percentage: 75,
      },
      processing: { count: 2, total_amount: 2045, percentage: 25 },
      returned: {
        count: 0,
        total_amount: 0,
        under_processing_count: 0,
        percentage: 0,
      },
      paid_return: { count: 0, total_amount: 0, percentage: 0 },
      total: { count: 8, total_amount: 14128, percentage: 100 },
    };
  }
  const params = {};
  const from = toDdMmYyyy(fromDate);
  const to = toDdMmYyyy(toDate);
  if (from) params.from = from;
  if (to) params.to = to;
  const res = await merchantAuthedRequest(
    'GET',
    '/api/v1/merchant/order-summary',
    { params },
  );
  return res?.data ?? null;
}

// Flatten Pathao's nested order-summary response into the flat
// `{ key, key_amount, key_percentage }` shape OrderStatsCards expects.
// Keeps the dashboard component drop-in compatible — no UI changes
// needed beyond the labels, which titleCase nicely on their own.
export function shapeOrderSummary(summary) {
  if (!summary) return null;
  const out = {};
  const bucket = (apiKey, statKey) => {
    const b = summary[apiKey];
    if (!b) return;
    out[statKey] = Number(b.count) || 0;
    out[`${statKey}_amount`] = Number(b.total_amount) || 0;
    out[`${statKey}_percentage`] = Number(b.percentage) || 0;
  };
  // total → headline "Total Orders" card
  if (summary.total) {
    out.total_orders = Number(summary.total.count) || 0;
    out.total_orders_amount = Number(summary.total.total_amount) || 0;
    out.total_orders_percentage = Number(summary.total.percentage) || 0;
  }
  bucket('delivered', 'delivered');
  bucket('processing', 'processing');
  bucket('returned', 'returned');
  bucket('paid_return', 'paid_return');
  return out;
}

// Exhaustive Pathao order_status → UI bucket map. Any status NOT in this
// table gets bucketed as `unknown_status` so total_orders always equals
// the sum of all bucket counts. Add new mappings here as Pathao's API
// reports new lifecycle states.
const PATHAO_STATUS_BUCKET = {
  // Pre-pickup
  Pending: 'pending',
  'Pickup Requested': 'pickup_requested',
  'Pickup On Hold': 'pickup_on_hold',
  // Sorting / transit
  'At Sorting': 'at_sorting',
  'At Sorting Hub': 'at_sorting',
  'Sorted Order For Today': 'sorted_order_for_today',
  'In Transit': 'in_transit',
  'First Mile Hub': 'first_mile_hub',
  // Last-mile delivery
  'At Delivery Hub': 'at_delivery_hub',
  'Assigned for Delivery': 'assigned_for_delivery',
  'Out For Delivery': 'assigned_for_delivery',
  'On Hold': 'delivery_on_hold',
  'Reattempt Requested': 'reattempt_requested',
  // Outcomes
  Delivered: 'delivered',
  Delivery: 'delivered',
  'Partial Delivery': 'partial_delivery',
  Exchange: 'exchange',
  // Cancellation — the old code only caught 'Pickup Cancel', which is
  // why total_orders didn't match the sum of buckets (regular Cancelled
  // orders fell through).
  Cancelled: 'cancelled',
  'Pickup Cancel': 'cancelled',
  'Delivery Cancel': 'cancelled',
  // Returns
  'Return Requested': 'return_requested',
  'Return At Sorting': 'return_at_sorting',
  'Return In Transit': 'return_in_transit',
  'Return To Merchant': 'return_to_merchant',
  'Returned To Merchant': 'return_to_merchant',
  Returned: 'returned',
  'Returned To Inventory': 'returned_to_inventory',
  'Assigned For Return': 'assigned_for_return',
  'Paid Return': 'paid_return',
};

// Buckets that count as "still waiting on the merchant / Pathao to act"
// — drives the headline Pending Orders card.
const PATHAO_PENDING_BUCKETS = new Set([
  'pending',
  'pickup_requested',
  'pickup_on_hold',
]);

// Statuses where the COD amount is fully realised (used for the
// Collectable headline).
const PATHAO_COLLECTABLE_STATUSES = new Set(['Delivered', 'Delivery']);

export async function computeOrderStatsByDate({ fromDate, toDate } = {}) {
  const { data: orders } = await fetchAllMerchantOrders({ fromDate, toDate });
  const stats = {
    total_orders: orders.length,
    total_orders_amount: 0,
    total_collectable_amount: 0,
    total_pending_orders: 0,
    total_pending_orders_amount: 0,
    unknown_status: 0,
    total_delivery_fee: 0,
    total_cod_fee: 0,
    total_pathao_fee: 0,
    total_discount: 0,
  };
  // Pre-seed every bucket at 0 so the UI renders a card for each one
  // (even if no orders are currently in that state — operators want to
  // see the full lifecycle, not just the buckets that happen to be
  // populated this period).
  for (const bucket of new Set(Object.values(PATHAO_STATUS_BUCKET))) {
    stats[bucket] = 0;
  }

  for (const o of orders) {
    const amount = Number(o.order_amount) || 0;
    stats.total_orders_amount += amount;
    stats.total_pathao_fee += Number(o.total_fee) || 0;
    stats.total_delivery_fee += Number(o.delivery_fee) || 0;
    stats.total_cod_fee += Number(o.cod_fee) || 0;
    stats.total_discount += Number(o.discount) || 0;

    const s = o.order_status;
    const bucket = PATHAO_STATUS_BUCKET[s];
    if (bucket) {
      stats[bucket] += 1;
      if (PATHAO_PENDING_BUCKETS.has(bucket)) {
        stats.total_pending_orders += 1;
        stats.total_pending_orders_amount += amount;
      }
      if (PATHAO_COLLECTABLE_STATUSES.has(s)) {
        stats.total_collectable_amount += amount;
      }
    } else {
      // Unknown status — count it so total_orders still reconciles, and
      // log so a developer can extend PATHAO_STATUS_BUCKET if Pathao
      // adds a new lifecycle state.
      stats.unknown_status += 1;
      logger.warn(`[pathao] unmapped order_status: "${s}"`);
    }
  }

  return stats;
}

export async function fetchMerchantOrderList({
  page = 1,
  limit = 50,
  fromDate,
  toDate,
} = {}) {
  if (useMock()) {
    return { data: [], total: 0, current_page: 1, last_page: 1 };
  }
  const params = { page, limit };
  if (fromDate) params.from_date = fromDate;
  if (toDate) params.to_date = toDate;
  const res = await merchantAuthedRequest(
    'GET',
    '/api/v1/orders/all',
    { params },
  );
  return res?.data ?? null;
}

export async function fetchAllMerchantOrders({ fromDate, toDate, live = false } = {}) {
  // Prefer the mirror ONLY when it actually has consignment data. Pathao
  // delivery status is real-time operational data, and the consignment mirror
  // is often empty (Pathao's merchant list needs separate panel credentials
  // and doesn't always populate). So if the mirror read comes back empty, we
  // fall through to LIVE Pathao — the Deliveries page must always show data
  // direct from Pathao rather than a blank page.
  //
  // `live: true` skips the mirror unconditionally — used by the status-sync
  // job, whose entire job is detecting status CHANGES. The mirror only
  // refreshes on a 10-minute cron, so comparing against it means a delivery
  // can sit undetected for up to 10 minutes (or longer, if that consignment's
  // mirror row stops getting touched); this sync needs Pathao's true current
  // status on every run, not a snapshot that itself needs syncing.
  if (!live && mirrorReadActive()) {
    try {
      const mirrored = await mirrorReadPathao.listMerchantOrdersFromMirror({
        fromDate,
        toDate,
      });
      if (mirrored && Array.isArray(mirrored.data) && mirrored.data.length > 0) {
        return mirrored;
      }
      // else: empty mirror → fall through to live Pathao below.
    } catch {
      // mirror read failed → fall through to live.
    }
  }
  if (useMock()) return { data: [], total: 0 };
  const all = [];
  let page = 1;
  while (true) {
    const data = await fetchMerchantOrderList({
      page,
      limit: 100,
      fromDate,
      toDate,
    });
    const items = data?.data ?? [];
    all.push(...items);
    const lastPage = data?.last_page ?? page;
    if (page >= lastPage || items.length === 0) break;
    page += 1;
    if (page > 50) break;
  }
  return { data: all, total: all.length };
}

export async function fetchMerchantOrderDetail(consignmentId) {
  if (useMock()) return null;
  const res = await merchantAuthedRequest(
    'GET',
    `/api/v1/orders/${consignmentId}?archive=0`,
  );
  return res?.data ?? null;
}

// Cancels an active Pathao consignment.
//   PUT https://merchant.pathao.com/api/v1/orders/{id}/cancel
//   → { message: "Order Cancelled Successfully", type: "success", code: 200, data: true }
// The endpoint is PUT (not POST) — verified against the live merchant panel.
// Pathao only allows cancellation while the consignment is in early statuses
// (Pickup_Cancel / Pending). Later statuses return an error which we surface.
export async function cancelMerchantOrder(consignmentId) {
  if (useMock()) {
    return { message: 'Order Cancelled Successfully', code: 200, data: true };
  }
  const res = await merchantAuthedRequest(
    'PUT',
    `/api/v1/orders/${consignmentId}/cancel`,
  );
  return res ?? null;
}

// Updates an existing consignment.
//   PUT https://merchant.pathao.com/api/v1/orders/{id}
// Payload mirrors the Pathao panel's edit form:
//   store_id, merchant_order_id, recipient_name, recipient_phone,
//   recipient_secondary_phone, recipient_address,
//   recipient_city, recipient_zone, recipient_area,
//   delivery_type, item_type, item_quantity, item_weight,
//   item_description, special_instruction, amount_to_collect.
// Returns the updated order doc shape (same as fetchMerchantOrderDetail).
export async function updateMerchantOrder(consignmentId, payload) {
  if (useMock()) return { ...payload, order_consignment_id: consignmentId };
  const res = await merchantAuthedRequest(
    'PUT',
    `/api/v1/orders/${consignmentId}`,
    { data: payload },
  );
  return res?.data ?? res ?? null;
}

// Calls Pathao's merchant-panel price-plan endpoint, which is the variant
// used on the edit-order screen (different params from Aladdin's price API).
//   POST https://merchant.pathao.com/api/v1/merchant/price-plan
//   → { price, discount, promo_discount, cod_percentage, final_price, ... }
export async function calcMerchantPrice({
  store_id,
  item_type,
  delivery_type,
  item_weight,
  recipient_city,
  recipient_zone,
  is_point_delivery = false,
} = {}) {
  if (useMock()) return { price: 100, final_price: 100, cod_percentage: 0.01 };
  const res = await merchantAuthedRequest(
    'POST',
    '/api/v1/merchant/price-plan',
    {
      data: {
        store_id,
        item_type,
        delivery_type,
        item_weight: String(item_weight),
        recipient_city,
        recipient_zone,
        is_point_delivery,
      },
    },
  );
  return res?.data ?? res ?? null;
}

export async function downloadMerchantOrderPod(consignmentId) {
  if (useMock()) {
    return { buffer: Buffer.from('%PDF-1.4 mock'), contentType: 'application/pdf' };
  }
  const res = await merchantAuthedRequestRaw(
    'GET',
    `/api/v1/orders/${consignmentId}/pod`,
    { responseType: 'arraybuffer' },
  );
  return {
    buffer: Buffer.from(res.data),
    contentType: 'application/pdf',
  };
}

export async function downloadInvoicePdf(invoiceId) {
  if (useMock()) {
    return { buffer: Buffer.from('%PDF-1.4 mock'), contentType: 'application/pdf' };
  }
  const res = await merchantAuthedRequestRaw(
    'GET',
    `/api/v1/monetary/invoices/${invoiceId}/download`,
    { responseType: 'arraybuffer' },
  );
  return {
    buffer: Buffer.from(res.data),
    contentType: 'application/pdf',
  };
}
