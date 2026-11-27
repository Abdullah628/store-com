import { config } from '../config/env.js';
import { getActiveCompanyId } from './tenantContext.js';

const store = new Map();

function isExpired(entry) {
  return entry.expiresAt !== 0 && entry.expiresAt <= Date.now();
}

// All keys are namespaced by the active companyId so two tenants can never
// see each other's cached data. Pass `bare: true` for keys that genuinely
// have no tenant scope (e.g. notifications:platform-wide stats).
function tenantKey(key, { bare = false } = {}) {
  if (bare) return key;
  const cid = getActiveCompanyId() || 'global';
  return `t:${cid}:${key}`;
}

export async function cacheable(key, ttl, producer, opts) {
  const fullKey = tenantKey(key, opts);
  const hit = store.get(fullKey);
  if (hit && !isExpired(hit)) return hit.value;
  if (hit) store.delete(fullKey);

  const value = await producer();
  const ttlSeconds = ttl ?? config.cache.ttl;
  store.set(fullKey, {
    value,
    expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : 0,
  });
  return value;
}

// Invalidate keys matching a prefix WITHIN the current tenant. Use
// invalidateAll(prefix) to wipe across every tenant.
export async function invalidate(prefix, opts) {
  const fullPrefix = tenantKey(prefix, opts);
  for (const key of store.keys()) {
    if (key.startsWith(fullPrefix)) store.delete(key);
  }
}

export async function invalidateAll(bareKeyPrefix) {
  // Wipes any tenant-scoped key whose suffix starts with bareKeyPrefix,
  // PLUS any non-tenant key starting with bareKeyPrefix. Used for global
  // cache flushes (e.g. when company creds rotate, dashboard caches across
  // every tenant should be dropped).
  for (const key of store.keys()) {
    const idx = key.indexOf(':', 2); // skip "t:<cid>:"
    const stripped = key.startsWith('t:') && idx > 0 ? key.slice(idx + 1) : key;
    if (stripped.startsWith(bareKeyPrefix)) store.delete(key);
  }
}

setInterval(() => {
  for (const [key, entry] of store) {
    if (isExpired(entry)) store.delete(key);
  }
}, 60_000).unref();
