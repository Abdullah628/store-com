import mongoose from 'mongoose';
import crypto from 'node:crypto';

// A merchant-connected custom domain for a tenant's storefront (e.g.
// mystore.com instead of <slug>.brainybox.app). One doc per hostname —
// globally unique so two tenants can't claim the same domain.
//
// Lifecycle:
//   pending   → just added; DNS not verified yet. Merchant must add the
//               CNAME + TXT records we hand them, then hit "Verify".
//   verified  → the TXT token was found at _brainybox.<host> AND the host
//               (or its CNAME) points at us. Tenant resolution now accepts
//               requests on this host. TLS is provisioned separately via
//               Cloudflare (custom hostnames) — this flag is about ownership
//               + routing, not the certificate.
//   failed    → last verification attempt didn't find the records. Merchant
//               can fix DNS and retry.
//
// `verifyToken` is a random secret the merchant publishes as a TXT record to
// prove they control the domain — the same pattern Google/Vercel use.
const customDomainSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    // The bare hostname, lowercased, no scheme/port/trailing dot.
    // e.g. "mystore.com" or "www.mystore.com".
    hostname: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['pending', 'verified', 'failed'],
      default: 'pending',
      index: true,
    },
    // Random token the merchant publishes as TXT at _brainybox.<hostname>.
    verifyToken: {
      type: String,
      default: () => `bb-verify-${crypto.randomBytes(16).toString('hex')}`,
    },
    // Diagnostics from the last verification attempt (shown in the portal).
    lastCheckedAt: { type: Date, default: null },
    lastError: { type: String, default: '' },
    verifiedAt: { type: Date, default: null },
    // Whether this is the tenant's canonical/primary custom domain (used to
    // build canonical URLs later). First verified domain becomes primary.
    isPrimary: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// Hostnames are globally unique — a domain belongs to exactly one company.
customDomainSchema.index({ hostname: 1 }, { unique: true });

export const CustomDomain =
  mongoose.models.CustomDomain ||
  mongoose.model('CustomDomain', customDomainSchema);
