import axios from 'axios';
import axiosRetry from 'axios-retry';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { getActiveCompany, getActiveCompanyId } from '../utils/tenantContext.js';

const useMock = () => config.mock.steadfast;

const retryCfg = {
  retries: 3,
  retryDelay: axiosRetry.exponentialDelay,
  retryCondition: (err) =>
    axiosRetry.isNetworkOrIdempotentRequestError(err) ||
    [429, 502, 503, 504].includes(err.response?.status),
};

// Per-company axios instance with Api-Key/Secret-Key headers baked in.
// Unlike Pathao, Steadfast has no OAuth flow -- just two static headers on
// every request -- so there's no token cache to manage here.
const tenantCache = new Map();

function getCreds() {
  const company = getActiveCompany();
  if (!company) throw new Error('[steadfast] no active company in this request');
  return company.decryptCreds();
}

function getTenant() {
  const key = getActiveCompanyId() || '__none__';
  let entry = tenantCache.get(key);
  if (entry) return entry;
  const c = getCreds();
  if (!c.steadfastApiKey || !c.steadfastSecretKey) {
    throw new Error('[steadfast] active company has no Steadfast credentials');
  }
  const http = axios.create({
    baseURL: c.steadfastBaseUrl || 'https://portal.packzy.com/api/v1',
    timeout: 30000,
    headers: {
      'Api-Key': c.steadfastApiKey,
      'Secret-Key': c.steadfastSecretKey,
      'Content-Type': 'application/json',
    },
  });
  axiosRetry(http, retryCfg);
  entry = { http, creds: c };
  tenantCache.set(key, entry);
  return entry;
}

export function invalidateSteadfastTenant(companyId) {
  if (companyId == null) tenantCache.clear();
  else tenantCache.delete(String(companyId));
}

// POST /create_order
export async function createOrder(payload) {
  if (useMock()) {
    return {
      status: 200,
      message: 'mock',
      consignment_id: Date.now(),
      invoice: payload.invoice,
      tracking_code: `MOCKSF${Date.now()}`,
      recipient_name: payload.recipient_name,
      recipient_phone: payload.recipient_phone,
      recipient_address: payload.recipient_address,
      cod_amount: payload.cod_amount,
      note: payload.note || '',
    };
  }
  const { http } = getTenant();
  try {
    const { data } = await http.post('/create_order', payload);
    return data;
  } catch (err) {
    if (err.response?.status === 422 || err.response?.status === 400) {
      logger.error(
        `[steadfast] createOrder ${err.response.status} -- payload: ${JSON.stringify(payload)} -- errors: ${JSON.stringify(err.response.data)}`,
      );
    }
    throw err;
  }
}

// POST /create_order/bulk-order -- up to 500 orders/call. Not wired into
// any UI yet; exposed for a future "ship all pending" action.
export async function createBulkOrder(items) {
  if (useMock()) {
    return items.map((it) => ({
      invoice: it.invoice,
      recipient_name: it.recipient_name,
      recipient_address: it.recipient_address,
      recipient_phone: it.recipient_phone,
      cod_amount: it.cod_amount,
      note: it.note || '',
      consignment_id: Date.now(),
      tracking_code: `MOCKSF${Date.now()}`,
      status: 'success',
    }));
  }
  const { http } = getTenant();
  const { data } = await http.post('/create_order/bulk-order', { data: items });
  return data;
}

// GET /status_by_cid/{id} -> { status: 200, delivery_status: "..." }
export async function fetchStatusByConsignmentId(consignmentId) {
  if (useMock()) return { status: 200, delivery_status: 'pending' };
  const { http } = getTenant();
  const { data } = await http.get(`/status_by_cid/${consignmentId}`);
  return data;
}

// GET /status_by_invoice/{invoice} -> { status: 200, delivery_status: "..." }
export async function fetchStatusByInvoice(invoice) {
  if (useMock()) return { status: 200, delivery_status: 'pending' };
  const { http } = getTenant();
  const { data } = await http.get(`/status_by_invoice/${invoice}`);
  return data;
}

// GET /status_by_trackingcode/{trackingCode} -> { status: 200, delivery_status: "..." }
export async function fetchStatusByTrackingCode(trackingCode) {
  if (useMock()) return { status: 200, delivery_status: 'pending' };
  const { http } = getTenant();
  const { data } = await http.get(`/status_by_trackingcode/${trackingCode}`);
  return data;
}

// GET /get_balance
export async function getBalance() {
  if (useMock()) return { status: 200, current_balance: 0 };
  const { http } = getTenant();
  const { data } = await http.get('/get_balance');
  return data;
}

export async function pingSteadfast() {
  if (useMock()) return true;
  if (!getActiveCompany()) return false;
  try {
    await getBalance();
    return true;
  } catch (err) {
    logger.warn(`[steadfast] ping failed: ${err.message}`);
    return false;
  }
}

// POST /create_return_request -- one of consignmentId/invoice/trackingCode
// required. Closest Steadfast equivalent to a cancel, but semantically a
// return request (not implemented in the UI yet).
export async function createReturnRequest({ consignmentId, invoice, trackingCode, reason } = {}) {
  if (useMock()) return { id: Date.now(), status: 'pending' };
  const { http } = getTenant();
  const payload = { reason };
  if (consignmentId) payload.consignment_id = consignmentId;
  if (invoice) payload.invoice = invoice;
  if (trackingCode) payload.tracking_code = trackingCode;
  const { data } = await http.post('/create_return_request', payload);
  return data;
}

// GET /get_return_request/{id}
export async function getReturnRequest(id) {
  if (useMock()) return { id, status: 'pending' };
  const { http } = getTenant();
  const { data } = await http.get(`/get_return_request/${id}`);
  return data;
}

// GET /get_return_requests
export async function getReturnRequests() {
  if (useMock()) return { data: [] };
  const { http } = getTenant();
  const { data } = await http.get('/get_return_requests');
  return data;
}
