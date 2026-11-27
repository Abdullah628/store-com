import dns from 'node:dns/promises';
import { CustomDomain } from '../models/customDomain.model.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

// Custom-domain management: add / verify / list / remove a tenant's own
// storefront domain. Verification is DNS-based (no server access needed):
//   1. The merchant publishes a TXT record at `_brainybox.<hostname>` whose
//      value is the domain's verifyToken → proves they control the domain.
//   2. (best-effort) the hostname resolves toward our custom-domain target.
// Once verified, `resolveTenantFromHost` accepts requests on that host.

// Normalize any user input to a bare hostname: strip scheme, path, port,
// trailing dot, leading "www." is KEPT (a merchant may want www or apex).
export function normalizeHostname(input) {
  let h = String(input || '')
    .trim()
    .toLowerCase();
  if (!h) return '';
  // Drop scheme + anything after the first slash.
  h = h.replace(/^[a-z]+:\/\//, '').split('/')[0];
  // Drop port + trailing dot.
  h = h.split(':')[0].replace(/\.$/, '');
  return h;
}

// A conservative public-hostname check: labels of a-z0-9-, at least one dot,
// TLD ≥ 2 letters. Rejects IPs, localhost, spaces.
export function isValidHostname(h) {
  if (!h || h.length > 253) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return false; // no raw IPs
  return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(
    h,
  );
}

// The DNS records the merchant must add. The CNAME points their host at our
// edge; the TXT proves ownership.
export function dnsInstructions(domain) {
  const target = config.tenancy.customDomainTarget || '<not configured>';
  return {
    cname: {
      type: 'CNAME',
      name: domain.hostname,
      value: target,
    },
    txt: {
      type: 'TXT',
      name: `_brainybox.${domain.hostname}`,
      value: domain.verifyToken,
    },
  };
}

// Shape a domain doc for the portal (adds the DNS instructions).
export function shapeDomain(doc) {
  return {
    id: String(doc._id),
    hostname: doc.hostname,
    status: doc.status,
    isPrimary: !!doc.isPrimary,
    verifiedAt: doc.verifiedAt || null,
    lastCheckedAt: doc.lastCheckedAt || null,
    lastError: doc.lastError || '',
    instructions: dnsInstructions(doc),
  };
}

export async function listDomains(companyId) {
  const docs = await CustomDomain.find({ companyId }).sort({ createdAt: 1 });
  return docs.map(shapeDomain);
}

/**
 * Add a custom domain for a company. Rejects invalid or already-claimed
 * hostnames. Returns the shaped domain (with DNS instructions to display).
 */
export async function addDomain(companyId, rawHostname) {
  const hostname = normalizeHostname(rawHostname);
  if (!isValidHostname(hostname)) {
    const err = new Error('Enter a valid domain, e.g. mystore.com');
    err.status = 400;
    throw err;
  }
  // Guard against claiming a subdomain of our own base domain — those are
  // handled by the built-in tenant routing, not custom domains.
  const base = config.tenancy.baseDomain;
  if (base && (hostname === base || hostname.endsWith(`.${base}`))) {
    const err = new Error(
      `${hostname} is part of our platform domain and is managed automatically — you don't need to add it as a custom domain.`,
    );
    err.status = 400;
    throw err;
  }
  const existing = await CustomDomain.findOne({ hostname });
  if (existing) {
    if (String(existing.companyId) === String(companyId)) {
      return shapeDomain(existing); // idempotent re-add
    }
    const err = new Error('That domain is already connected to another store.');
    err.status = 409;
    throw err;
  }
  const doc = await CustomDomain.create({ companyId, hostname });
  return shapeDomain(doc);
}

// Resolve TXT records at a name; returns a flat array of strings ('' on error).
async function resolveTxt(name) {
  try {
    const records = await dns.resolveTxt(name);
    // resolveTxt returns string[][] (each record can be split into chunks).
    return records.map((chunks) => chunks.join(''));
  } catch {
    return [];
  }
}

/**
 * Verify a domain: look for the TXT ownership token. Updates the doc's
 * status/diagnostics and returns the shaped domain. First domain to verify
 * for a company becomes its primary.
 */
export async function verifyDomain(companyId, domainId) {
  const doc = await CustomDomain.findOne({ _id: domainId, companyId });
  if (!doc) {
    const err = new Error('Domain not found.');
    err.status = 404;
    throw err;
  }

  const txtName = `_brainybox.${doc.hostname}`;
  const values = await resolveTxt(txtName);
  const ok = values.includes(doc.verifyToken);

  doc.lastCheckedAt = new Date();
  if (ok) {
    doc.status = 'verified';
    doc.verifiedAt = doc.verifiedAt || new Date();
    doc.lastError = '';
    // First verified domain for this company → primary.
    const hasPrimary = await CustomDomain.exists({
      companyId,
      isPrimary: true,
      _id: { $ne: doc._id },
    });
    if (!hasPrimary) doc.isPrimary = true;
  } else {
    doc.status = 'failed';
    doc.lastError = values.length
      ? `Found a TXT record at ${txtName} but the value didn't match. Make sure it's exactly the token shown below.`
      : `No TXT record found at ${txtName}. Add it at your DNS provider, then verify again. DNS changes can take a few minutes to propagate.`;
  }
  await doc.save();
  if (ok) logger.info(`[customDomain] verified ${doc.hostname} for ${companyId}`);
  return shapeDomain(doc);
}

/**
 * Remove a domain. Clearing a primary promotes the next verified domain.
 */
export async function removeDomain(companyId, domainId) {
  const doc = await CustomDomain.findOne({ _id: domainId, companyId });
  if (!doc) return { ok: true }; // already gone
  const wasPrimary = doc.isPrimary;
  await doc.deleteOne();
  if (wasPrimary) {
    const next = await CustomDomain.findOne({ companyId, status: 'verified' }).sort({
      createdAt: 1,
    });
    if (next) {
      next.isPrimary = true;
      await next.save();
    }
  }
  return { ok: true };
}

/**
 * Look up the company that owns a VERIFIED custom domain. Used by tenant
 * resolution. Returns the companyId (string) or null. Kept tiny + indexed so
 * it's cheap on the hot path.
 */
export async function companyIdForDomain(hostname) {
  const h = normalizeHostname(hostname);
  if (!h) return null;
  const doc = await CustomDomain.findOne({ hostname: h, status: 'verified' })
    .select('companyId')
    .lean();
  return doc ? String(doc.companyId) : null;
}
