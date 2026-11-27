import { EmailSuppression } from '../models/emailSuppression.model.js';
import { logger } from '../utils/logger.js';

const norm = (e) => String(e || '').trim().toLowerCase();

// ─── Recipient-fault classification ──────────────────────────────────
// Decide whether a failed send is the RECIPIENT's fault (bad / blocking
// mailbox → safe to auto-blacklist) vs OUR fault (auth, connection,
// rate-limit, config → must NOT blacklist; retrying later may work).
//
// Returns { recipientFault: boolean, addresses: string[], code }:
//   · recipientFault — true only for permanent per-recipient rejections.
//   · addresses      — the specific addresses the server rejected, when
//     the error names them (nodemailer puts them on err.rejected). Empty
//     means "apply to all recipients of this send".
export function classifyEmailError(err) {
  const code = err?.responseCode || err?.code || '';
  const rejected = Array.isArray(err?.rejected)
    ? err.rejected.map(norm).filter(Boolean)
    : [];

  // OUR-fault buckets — never blacklist a recipient for these.
  const ourFaultCodes = new Set([
    'EAUTH', // bad SMTP credentials
    'ECONNECTION', // could not connect
    'ETIMEDOUT', // timed out
    'ESOCKET', // socket error
    'EDNS', // DNS failure
    'ECONNREFUSED',
    'ECONNRESET',
  ]);
  if (ourFaultCodes.has(code)) {
    return { recipientFault: false, addresses: [], code };
  }

  // Temporary / soft failures (4xx) — greylisting, rate limits, mailbox
  // full. Transient, so do NOT blacklist; a later retry may succeed.
  const numeric = Number(err?.responseCode);
  if (numeric >= 400 && numeric < 500) {
    return { recipientFault: false, addresses: rejected, code };
  }

  // Permanent recipient rejections (5xx): 550 no such user, 551, 553
  // bad mailbox name, 554 rejected. EENVELOPE typically wraps a bad
  // recipient address from nodemailer's envelope handling.
  const hardRecipientCodes = new Set([550, 551, 553, 554]);
  if (hardRecipientCodes.has(numeric) || code === 'EENVELOPE') {
    return { recipientFault: true, addresses: rejected, code };
  }

  // Anything explicitly rejected by the server but not classified above:
  // if the server named specific rejected addresses, treat those as bad.
  if (rejected.length > 0 && numeric >= 500) {
    return { recipientFault: true, addresses: rejected, code };
  }

  // Unknown / ambiguous — be conservative, don't blacklist.
  return { recipientFault: false, addresses: [], code };
}

// ─── Send-gate ───────────────────────────────────────────────────────
// Given the intended recipients, split them into allowed vs suppressed.
// Whitelist wins over blacklist. Returns:
//   { allowed: string[], suppressed: [{ email, reason }] }
export async function filterSuppressed(companyId, recipients) {
  const emails = (Array.isArray(recipients) ? recipients : [recipients])
    .map(norm)
    .filter(Boolean);
  if (emails.length === 0) return { allowed: [], suppressed: [] };

  const rows = await EmailSuppression.find({
    companyId,
    email: { $in: emails },
  })
    .select('email list reason')
    .lean();

  const whitelisted = new Set(
    rows.filter((r) => r.list === 'whitelist').map((r) => r.email),
  );
  const blacklisted = new Map(
    rows
      .filter((r) => r.list === 'blacklist')
      .map((r) => [r.email, r.reason || 'On blacklist']),
  );

  const allowed = [];
  const suppressed = [];
  for (const e of emails) {
    if (whitelisted.has(e)) {
      allowed.push(e);
    } else if (blacklisted.has(e)) {
      suppressed.push({ email: e, reason: blacklisted.get(e) });
    } else {
      allowed.push(e);
    }
  }
  return { allowed, suppressed };
}

// ─── Auto-blacklist ──────────────────────────────────────────────────
// Record a hard, recipient-fault failure. Upserts a blacklist entry for
// each bad address (first hard bounce blacklists immediately). Never
// touches a whitelisted address — an admin's allow always wins, so we
// only bump its failCount for visibility. Safe to call on every failure;
// it no-ops for our-fault errors.
export async function recordSendFailure({ companyId, recipients, err }) {
  const { recipientFault, addresses, code } = classifyEmailError(err);
  if (!recipientFault) return { blacklisted: [] };

  // If the server named specific addresses, blacklist those; otherwise
  // apply to every recipient of the send (a blanket 550, say).
  const targets = (addresses.length ? addresses : recipients)
    .map(norm)
    .filter(Boolean);
  if (targets.length === 0) return { blacklisted: [] };

  const message = String(err?.message || err || '').slice(0, 300);
  const blacklisted = [];
  for (const email of targets) {
    try {
      const existing = await EmailSuppression.findOne({ companyId, email });
      if (existing?.list === 'whitelist') {
        // Respect the admin's allow — just count the failure.
        existing.failCount = (existing.failCount || 0) + 1;
        existing.lastError = message;
        await existing.save();
        continue;
      }
      await EmailSuppression.findOneAndUpdate(
        { companyId, email },
        {
          $setOnInsert: { source: 'auto', list: 'blacklist' },
          $set: {
            reason: `Auto: hard bounce (${code || 'permanent failure'})`,
            lastError: message,
          },
          $inc: { failCount: 1 },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      blacklisted.push(email);
    } catch (e) {
      logger.warn(`[suppression] failed to blacklist ${email}: ${e.message}`);
    }
  }
  if (blacklisted.length) {
    logger.info(
      `[suppression] auto-blacklisted ${blacklisted.length} address(es): ${blacklisted.join(', ')}`,
    );
  }
  return { blacklisted };
}
