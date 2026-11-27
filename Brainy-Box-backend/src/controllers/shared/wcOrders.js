// Minimal direct WooCommerce REST helpers for order read/update, shared by
// every courier's ship controller (extracted from pathao.controller.js).
import axios from 'axios';
import { requireActiveCompany } from '../../utils/tenantContext.js';

export function wcCreds() {
  return requireActiveCompany().decryptCreds();
}
function wcUrl(path) {
  const c = wcCreds();
  return `${c.wooUrl.replace(/\/$/, '')}/wp-json/${c.wooVersion || 'wc/v3'}/${path}`;
}
function wcAuth() {
  const c = wcCreds();
  return { username: c.wooConsumerKey, password: c.wooConsumerSecret };
}

export async function wcGet(path) {
  const { data } = await axios.get(wcUrl(path), {
    auth: wcAuth(),
    timeout: 30000,
  });
  return data;
}

export async function wcPut(path, body) {
  const { data } = await axios.put(wcUrl(path), body, {
    auth: wcAuth(),
    timeout: 30000,
  });
  return data;
}
