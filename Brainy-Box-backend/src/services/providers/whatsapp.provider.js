// Meta WhatsApp Cloud API adapter.
//
// Endpoint: POST https://graph.facebook.com/<API_VERSION>/<PHONE_NUMBER_ID>/messages
// Auth:     Bearer <ACCESS_TOKEN>
//
// References:
//   · Getting started — https://developers.facebook.com/docs/whatsapp/cloud-api/get-started
//   · Send messages   — https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages
//   · Templates       — https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-message-templates
//   · Error codes     — https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
//
// API version note: Meta deprecates Graph API versions roughly every 2
// years. Bump this constant when the current version retires (see
// Meta's changelog at developers.facebook.com/docs/graph-api/changelog).
import { logger } from '../../utils/logger.js';

const DEFAULT_API_VERSION = 'v25.0';

/**
 * Normalises a WhatsApp recipient. Meta accepts numbers without the `+`
 * but documents E.164 — we strip non-digits to be safe.
 */
function normaliseTo(to) {
  return String(to || '').replace(/\D+/g, '');
}

/**
 * Generic POST to the Cloud API. Returns `{ messageId, raw }` on success
 * or throws an Error whose `.message` is suitable for surfacing to the
 * operator via toast / log.
 */
async function postToGraph({
  apiVersion = DEFAULT_API_VERSION,
  phoneNumberId,
  accessToken,
  payload,
}) {
  if (!phoneNumberId) {
    throw new Error('WhatsApp phone-number-id is missing — set it under Messaging settings → WhatsApp.');
  }
  if (!accessToken) {
    throw new Error('WhatsApp access token is missing — paste the permanent System User token under Messaging settings → WhatsApp.');
  }
  const url = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    // Network-level failure (DNS, TLS, refused). Re-throw with a clearer
    // hint so the operator doesn't get a cryptic "fetch failed".
    throw new Error(`Could not reach graph.facebook.com — check the server's network: ${err.message}`);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    /* non-JSON response — surface raw status below */
  }

  if (!response.ok) {
    const apiError = data?.error;
    // Meta returns `{ error: { message, type, code, error_subcode, fbtrace_id } }`.
    // Common cases worth surfacing verbatim:
    //   · 131030 — recipient phone number not in allowed list (sandbox only)
    //   · 131047 — re-engagement message (24h window expired) — must use template
    //   · 100    — invalid parameter (often phone-number-id mismatch)
    //   · 190    — access token expired / invalid
    const msg =
      apiError?.message ||
      `WhatsApp send failed with HTTP ${response.status}`;
    const subcode = apiError?.error_subcode ? ` (subcode ${apiError.error_subcode})` : '';
    const code = apiError?.code ? ` [code ${apiError.code}]` : '';
    const error = new Error(`${msg}${subcode}${code}`);
    error.providerStatus = response.status;
    error.providerError = apiError || data;
    throw error;
  }

  const messageId = data?.messages?.[0]?.id || '';
  return { messageId, raw: data };
}

/**
 * Send a free-form text message. Per Meta policy this only succeeds for
 * recipients who messaged your business in the last 24h (the "customer
 * service window"). Outside that window the API returns error 131047
 * and the operator must use a pre-approved template instead.
 */
export async function sendWhatsAppText({
  apiVersion,
  phoneNumberId,
  accessToken,
  to,
  body,
}) {
  const payload = {
    messaging_product: 'whatsapp',
    to: normaliseTo(to),
    type: 'text',
    text: { body: String(body || '').slice(0, 4096) },
  };
  return postToGraph({ apiVersion, phoneNumberId, accessToken, payload });
}

/**
 * Send a pre-approved template. Required for business-initiated messages
 * outside the 24h window. `hello_world / en_US` is built-in and works
 * out of the box for first-test verification — custom templates must be
 * approved in WhatsApp Manager first.
 *
 *   components: array of { type: 'header'|'body'|'button', parameters: [...] }
 *   — leave undefined for simple templates like hello_world that take no
 *   parameters.
 */
export async function sendWhatsAppTemplate({
  apiVersion,
  phoneNumberId,
  accessToken,
  to,
  name,
  languageCode = 'en_US',
  components,
}) {
  if (!name) throw new Error('WhatsApp template name is required');
  const payload = {
    messaging_product: 'whatsapp',
    to: normaliseTo(to),
    type: 'template',
    template: {
      name,
      language: { code: languageCode },
      ...(components ? { components } : {}),
    },
  };
  return postToGraph({ apiVersion, phoneNumberId, accessToken, payload });
}

/**
 * Lightweight self-check used by the "Test" button on the channel
 * settings card. We call Graph's `/phone_numbers/<id>` endpoint with the
 * provided creds — a 200 means token + phone-id are valid; anything
 * else surfaces the same parsed error shape as a send.
 */
export async function verifyWhatsAppCreds({
  apiVersion = DEFAULT_API_VERSION,
  phoneNumberId,
  accessToken,
}) {
  if (!phoneNumberId || !accessToken) {
    return { ok: false, error: 'phone-number-id and access token are required' };
  }
  const url = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (e) {
    return { ok: false, error: `network: ${e.message}` };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    return {
      ok: false,
      error: data?.error?.message || `HTTP ${res.status}`,
      code: data?.error?.code,
    };
  }
  // Useful fields to echo back so the operator can confirm they're
  // looking at the right number.
  return {
    ok: true,
    displayPhoneNumber: data?.display_phone_number || '',
    verifiedName: data?.verified_name || '',
    qualityRating: data?.quality_rating || '',
  };
}

export const WHATSAPP_API_VERSION = DEFAULT_API_VERSION;
