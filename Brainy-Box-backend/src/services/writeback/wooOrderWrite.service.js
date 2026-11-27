import axios from 'axios';
import { requireActiveCompany } from '../../utils/tenantContext.js';

// Raw-axios WooCommerce ORDER write helpers.
//
// Orders are written to Woo via the raw WC REST endpoint (not the
// @woocommerce/woocommerce-rest-api client the rest of woo.service uses)
// because the order controller has always done so and depends on the exact
// response shape. This module extracts those helpers so BOTH the order
// controller AND the write-back queue push orders through one place.
//
// Must run inside runWithTenant (uses the active company's decrypted creds).

const wcAuth = () => {
  const c = requireActiveCompany().decryptCreds();
  return { username: c.wooConsumerKey, password: c.wooConsumerSecret };
};

const wcUrl = (path) => {
  const c = requireActiveCompany().decryptCreds();
  return `${c.wooUrl.replace(/\/$/, '')}/wp-json/${c.wooVersion || 'wc/v3'}/${path}`;
};

const TIMEOUT = 30_000;

/** Create an order in Woo. Returns the WC order object (with its new id). */
export async function createOrderRaw(payload) {
  const { data } = await axios.post(wcUrl('orders'), payload, {
    auth: wcAuth(),
    timeout: TIMEOUT,
  });
  return data;
}

/** Update an order in Woo (status, meta, items, address …). */
export async function updateOrderRaw(wooId, payload) {
  const { data } = await axios.put(wcUrl(`orders/${wooId}`), payload, {
    auth: wcAuth(),
    timeout: TIMEOUT,
  });
  return data;
}

/** Add a note to a Woo order. */
export async function addOrderNoteRaw(wooId, note) {
  const { data } = await axios.post(
    wcUrl(`orders/${wooId}/notes`),
    note,
    { auth: wcAuth(), timeout: TIMEOUT },
  );
  return data;
}
