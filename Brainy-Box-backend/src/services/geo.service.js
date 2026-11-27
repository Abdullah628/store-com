import path from 'path';
import fs from 'fs';
import { Reader } from 'maxmind';
import { UAParser } from 'ua-parser-js';
import { logger } from '../utils/logger.js';

// Where the GeoLite2-City binary lives. Placed under a `geo/` folder
// next to `uploads/` so a single shared volume mount carries both in
// containerised deploys. The file name is fixed; the maintainer
// drops the latest `.mmdb` here and the loader picks it up on next
// process restart.
const DB_PATH =
  process.env.GEOIP_DB_PATH ||
  path.join(process.cwd(), 'geo', 'GeoLite2-City.mmdb');

let reader = null;
let readerError = null;

// Lazy load — opening the binary takes a few milliseconds and we
// don't want that on every cold start when geo lookups may never
// run (e.g. CLI scripts). `reader` is cached on first successful
// open, `readerError` is cached so failed opens don't get retried
// on every lookup.
function getReader() {
  if (reader) return reader;
  if (readerError) return null;
  try {
    if (!fs.existsSync(DB_PATH)) {
      readerError = new Error(`GeoLite2 DB not found at ${DB_PATH}`);
      logger.warn(
        `[geo] ${readerError.message} — IP lookups will be skipped. ` +
          `Run \`npm run geo:refresh\` to download.`,
      );
      return null;
    }
    const buf = fs.readFileSync(DB_PATH);
    reader = new Reader(buf);
    logger.info(`[geo] loaded GeoLite2-City from ${DB_PATH}`);
    return reader;
  } catch (err) {
    readerError = err;
    logger.warn(`[geo] failed to open GeoLite2 DB: ${err.message}`);
    return null;
  }
}

// Extract the first public IP from an X-Forwarded-For chain. Behind
// a load balancer this header is "<client>, <lb1>, <lb2>" — we want
// the client. `req.ip` already does this when `app.set('trust proxy')`
// is configured; this helper is for raw-string inputs (e.g. from a
// stored log row).
function normaliseIp(ip) {
  if (!ip) return '';
  const trimmed = String(ip).split(',')[0].trim();
  // IPv4-mapped IPv6 ("::ffff:1.2.3.4") — strip the prefix so the
  // MaxMind reader returns a v4 record instead of an empty v6 one.
  if (trimmed.startsWith('::ffff:')) return trimmed.slice(7);
  return trimmed;
}

const PRIVATE_RANGES = [
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^127\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80/i,
];

function isPrivate(ip) {
  return PRIVATE_RANGES.some((re) => re.test(ip));
}

/**
 * Look up an IP and return { country, countryCode, region, city }.
 * Empty strings for unresolved / private IPs so the schema's default
 * of '' lines up with the lookup result and downstream filters
 * (search by city, etc.) handle them uniformly.
 *
 * Synchronous on purpose — the maxmind Reader is in-memory after the
 * initial file read, so this is microseconds-fast and safe to call
 * from the request path without async overhead.
 */
export function lookupIp(rawIp) {
  const ip = normaliseIp(rawIp);
  if (!ip || isPrivate(ip)) {
    return { country: '', countryCode: '', region: '', city: '' };
  }
  const r = getReader();
  if (!r) return { country: '', countryCode: '', region: '', city: '' };
  try {
    const hit = r.get(ip);
    if (!hit) {
      return { country: '', countryCode: '', region: '', city: '' };
    }
    return {
      country: hit.country?.names?.en || '',
      countryCode: hit.country?.iso_code || '',
      region: hit.subdivisions?.[0]?.names?.en || '',
      city: hit.city?.names?.en || '',
    };
  } catch (err) {
    // Bad-IP errors are common and noisy — only warn at debug level.
    return { country: '', countryCode: '', region: '', city: '' };
  }
}

/**
 * Parse a User-Agent string into the parts the audit log surfaces.
 * `kind` collapses device categories so the page's filter dropdown
 * stays small (desktop / mobile / tablet / bot / other).
 */
export function parseUserAgent(uaString) {
  if (!uaString) return { browser: '', os: '', kind: '' };
  try {
    const parser = new UAParser(uaString);
    const r = parser.getResult();
    const browser = [r.browser?.name, r.browser?.version]
      .filter(Boolean)
      .join(' ')
      .trim();
    const os = [r.os?.name, r.os?.version].filter(Boolean).join(' ').trim();
    let kind = 'desktop';
    const type = r.device?.type || '';
    if (type === 'mobile') kind = 'mobile';
    else if (type === 'tablet') kind = 'tablet';
    else if (/bot|crawl|spider/i.test(uaString)) kind = 'bot';
    return { browser, os, kind };
  } catch {
    return { browser: '', os: '', kind: '' };
  }
}
