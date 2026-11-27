// Server-side "purchase" conversion — fired directly from the backend
// right after an order is created, independent of whether the shopper's
// browser ever ran the client-side pixel (closed tab, ad blocker, JS
// error, slow network). This is the reliability backstop for the
// client-side purchase event in storefront/lib/tracking.ts.
//
// Deduplication: every platform is told the SAME event id (the order's
// id/number) as the client-side pixel uses for its own purchase event,
// so GA4 / Meta / TikTok each collapse the two into one conversion
// instead of double-counting a sale.
//
// Best-effort throughout — a failed ping here must never affect order
// creation; every call site swallows its own errors and logs a warning.

import axios from 'axios';
import crypto from 'node:crypto';
import { logger } from '../utils/logger.js';
import { itemRevenueFactor, itemsNetTotal } from '../utils/orderMoney.js';

const TIMEOUT_MS = 8000;

function sha256(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return null;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

// BD numbers are commonly stored as 01XXXXXXXXX — normalize to E.164
// digits-only (8801XXXXXXXXX) before hashing, matching what Google/Meta
// expect and what the client-side hash (lib/trackingHash.ts) produces.
function normalizePhoneForHash(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const e164 = digits.startsWith('880')
    ? digits
    : digits.startsWith('0')
      ? `880${digits.slice(1)}`
      : digits;
  return sha256(e164);
}

// What the products earned AFTER any coupon — ad platforms must optimise
// on the money actually taken, not the pre-discount list price.
function lineItemsToValue(order) {
  return itemsNetTotal(order);
}

// ─── GA4 Measurement Protocol ───────────────────────────────────────
// https://developers.google.com/analytics/devguides/collection/protocol/ga4
async function sendGa4(creds, order, orderId) {
  if (!creds.ga4MeasurementId || !creds.ga4ApiSecret) return;
  const value = lineItemsToValue(order);
  const shipping = parseFloat(order.shipping_total) || 0;
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(creds.ga4MeasurementId)}&api_secret=${encodeURIComponent(creds.ga4ApiSecret)}`;
  await axios.post(
    url,
    {
      // A stable per-visitor client_id is ideal but not available
      // server-side for a guest checkout; GA4 accepts a synthesized one
      // for server-side-only hits — it just won't stitch to the
      // visitor's earlier browsing session (the client-side pixel event,
      // when it fires, carries the real one and is what stitches).
      client_id: `server.${orderId}`,
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: String(orderId),
            currency: 'BDT',
            value: +(value + shipping).toFixed(2),
            shipping: +shipping.toFixed(2),
            items: (order.line_items || []).map((li) => ({
              item_id: String(li.product_id),
              item_name: li.name,
              quantity: li.quantity,
              // Unit price after the order's coupon, so the item prices
              // still add up to `value`.
              price: li.quantity
                ? +((parseFloat(li.total) * itemRevenueFactor(order)) / li.quantity).toFixed(2)
                : 0,
            })),
          },
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  );
}

// ─── Meta Conversions API ───────────────────────────────────────────
// https://developers.facebook.com/docs/marketing-api/conversions-api
async function sendMeta(creds, order, orderId) {
  if (!creds.metaPixelId || !creds.metaCapiAccessToken) return;
  const value = lineItemsToValue(order) + (parseFloat(order.shipping_total) || 0);
  const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(creds.metaPixelId)}/events?access_token=${encodeURIComponent(creds.metaCapiAccessToken)}`;
  await axios.post(
    url,
    {
      data: [
        {
          event_name: 'Purchase',
          event_time: Math.floor(Date.now() / 1000),
          // Same event_id the client-side fbq() call would use for this
          // order, so Meta dedupes the browser + server events into one.
          event_id: `purchase_${orderId}`,
          action_source: 'website',
          user_data: {
            em: [sha256(order.billing?.email)].filter(Boolean),
            ph: [normalizePhoneForHash(order.billing?.phone)].filter(Boolean),
          },
          custom_data: {
            currency: 'BDT',
            value: +value.toFixed(2),
            content_ids: (order.line_items || []).map((li) => String(li.product_id)),
            content_type: 'product',
          },
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  );
}

// ─── TikTok Events API ───────────────────────────────────────────────
// https://ads.tiktok.com/marketing_api/docs?id=1771101186666498
async function sendTiktok(creds, order, orderId) {
  if (!creds.tiktokPixelId || !creds.tiktokEventsApiAccessToken) return;
  const value = lineItemsToValue(order) + (parseFloat(order.shipping_total) || 0);
  await axios.post(
    'https://business-api.tiktok.com/open_api/v1.3/event/track/',
    {
      event_source: 'web',
      event_source_id: creds.tiktokPixelId,
      data: [
        {
          event: 'CompletePayment',
          event_time: Math.floor(Date.now() / 1000),
          // Same event_id the client-side ttq.track() call uses, for dedup.
          event_id: `purchase_${orderId}`,
          user: {
            email: sha256(order.billing?.email),
            phone: normalizePhoneForHash(order.billing?.phone),
          },
          properties: {
            currency: 'BDT',
            value: +value.toFixed(2),
            contents: (order.line_items || []).map((li) => ({
              content_id: String(li.product_id),
              quantity: li.quantity,
            })),
          },
        },
      ],
    },
    {
      timeout: TIMEOUT_MS,
      headers: { 'Access-Token': creds.tiktokEventsApiAccessToken },
    },
  );
}

// ─── Lead-capture events (structural copy of the purchase pings above,
// GA4/Meta/TikTok's respective STANDARD lead-event names so each
// platform's built-in lead reporting picks these up for free) ──────────

async function sendGa4Lead(creds, customer, eventId) {
  if (!creds.ga4MeasurementId || !creds.ga4ApiSecret) return;
  const url = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(creds.ga4MeasurementId)}&api_secret=${encodeURIComponent(creds.ga4ApiSecret)}`;
  await axios.post(
    url,
    {
      client_id: `server.${eventId}`,
      events: [{ name: 'generate_lead', params: {} }],
    },
    { timeout: TIMEOUT_MS },
  );
}

async function sendMetaLead(creds, customer, eventId) {
  if (!creds.metaPixelId || !creds.metaCapiAccessToken) return;
  const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(creds.metaPixelId)}/events?access_token=${encodeURIComponent(creds.metaCapiAccessToken)}`;
  await axios.post(
    url,
    {
      data: [
        {
          event_name: 'Lead',
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          action_source: 'website',
          user_data: {
            em: [sha256(customer.email)].filter(Boolean),
            ph: [normalizePhoneForHash(customer.phone)].filter(Boolean),
          },
        },
      ],
    },
    { timeout: TIMEOUT_MS },
  );
}

async function sendTiktokLead(creds, customer, eventId) {
  if (!creds.tiktokPixelId || !creds.tiktokEventsApiAccessToken) return;
  await axios.post(
    'https://business-api.tiktok.com/open_api/v1.3/event/track/',
    {
      event_source: 'web',
      event_source_id: creds.tiktokPixelId,
      data: [
        {
          event: 'CompleteRegistration',
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          user: {
            email: sha256(customer.email),
            phone: normalizePhoneForHash(customer.phone),
          },
        },
      ],
    },
    {
      timeout: TIMEOUT_MS,
      headers: { 'Access-Token': creds.tiktokEventsApiAccessToken },
    },
  );
}

/**
 * Fire the server-side lead-capture ping (popup discount signup) to every
 * configured platform — structural sibling of sendServerSidePurchase
 * below. No client-side pixel counterpart exists for this event yet (the
 * popup only fires a client-side one if storefront/lib/tracking.ts's
 * trackLeadCaptured() is wired up), so the event_id here is synthesized
 * from the coupon rather than shared with a browser-side event.
 */
export async function sendServerSideLead({ company, customer, couponCode }) {
  const tracking = company.storefrontTracking || {};
  const decrypted = company.decryptCreds();
  const creds = {
    ga4MeasurementId: decrypted.ga4MeasurementId,
    ga4ApiSecret: decrypted.ga4ApiSecret,
    metaPixelId: tracking.metaPixelId,
    metaCapiAccessToken: decrypted.metaCapiAccessToken,
    tiktokPixelId: tracking.tiktokPixelId,
    tiktokEventsApiAccessToken: decrypted.tiktokEventsApiAccessToken,
  };
  const eventId = `lead_${couponCode || customer._id}`;
  const results = await Promise.allSettled([
    sendGa4Lead(creds, customer, eventId),
    sendMetaLead(creds, customer, eventId),
    sendTiktokLead(creds, customer, eventId),
  ]);
  const labels = ['ga4', 'meta', 'tiktok'];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      logger.warn(
        `[serverSideConversions] ${labels[i]} lead ping failed for ${eventId}: ${r.reason?.message || r.reason}`,
      );
    }
  });
}

/**
 * Fire the server-side purchase ping to every configured platform for
 * this company. `company` must be a full Company document (decryptCreds()
 * is called here) — never pass a lean/plain object. Fire-and-forget from
 * the caller's perspective; this function itself awaits all three but
 * never throws.
 */
export async function sendServerSidePurchase({ company, order, orderId }) {
  const tracking = company.storefrontTracking || {};
  const decrypted = company.decryptCreds();
  const creds = {
    ga4MeasurementId: decrypted.ga4MeasurementId,
    ga4ApiSecret: decrypted.ga4ApiSecret,
    metaPixelId: tracking.metaPixelId,
    metaCapiAccessToken: decrypted.metaCapiAccessToken,
    tiktokPixelId: tracking.tiktokPixelId,
    tiktokEventsApiAccessToken: decrypted.tiktokEventsApiAccessToken,
  };
  const results = await Promise.allSettled([
    sendGa4(creds, order, orderId),
    sendMeta(creds, order, orderId),
    sendTiktok(creds, order, orderId),
  ]);
  const labels = ['ga4', 'meta', 'tiktok'];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      logger.warn(
        `[serverSideConversions] ${labels[i]} purchase ping failed for order ${orderId}: ${r.reason?.message || r.reason}`,
      );
    }
  });
}
