import { AsyncLocalStorage } from 'node:async_hooks';

// Per-request tenant context. Middleware calls runWithTenant() to bind a
// company to the current async chain; any service deeper in the call stack
// can read the active company via getActiveCompany().
//
// This avoids threading a `company` arg through every service signature.
const als = new AsyncLocalStorage();

export function runWithTenant(ctx, fn) {
  return als.run(ctx, fn);
}

export function getTenantContext() {
  return als.getStore() || null;
}

export function getActiveCompany() {
  const store = als.getStore();
  return store?.company || null;
}

export function getActiveCompanyId() {
  const store = als.getStore();
  if (!store) return null;
  if (store.company?._id) return String(store.company._id);
  return store.companyId ? String(store.companyId) : null;
}

export function getActiveUser() {
  const store = als.getStore();
  return store?.user || null;
}

// True when the active company has fully disconnected WooCommerce/WordPress
// (operator master switch). In this mode the DB mirror is the sole source of
// truth: reads come from the mirror, writes never replay to Woo, sync jobs
// skip the company, and every live Woo/WP/webhook call is a no-op.
//
// A sync job runs inside runWithTenant({ mirrorBypass: true }); we still
// report disconnected there so a stray live call during a (defunct) sync is
// suppressed. Callers that must reach live Woo regardless (there are none in
// disconnected mode) would check the flag themselves.
export function wooDisconnected() {
  const store = als.getStore();
  return store?.company?.wooDisconnected === true;
}

export function isMaster() {
  const store = als.getStore();
  return store?.user?.role === 'master';
}

// Required-style helpers — throw if no tenant is bound. Use these at call
// sites where running outside a request would be a bug.
export function requireActiveCompany() {
  const c = getActiveCompany();
  if (!c) {
    throw new Error(
      '[tenant] no active company in this async context — did the request go through requireAuth?',
    );
  }
  return c;
}

export function requireActiveCompanyId() {
  const id = getActiveCompanyId();
  if (!id) {
    throw new Error('[tenant] no active companyId in this async context');
  }
  return id;
}
