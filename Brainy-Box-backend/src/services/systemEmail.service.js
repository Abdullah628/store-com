import {
  EmailTemplate,
  EMAIL_SYSTEM_TRIGGER_KINDS,
} from '../models/emailTemplate.model.js';
import { EmailLog } from '../models/emailLog.model.js';
import { Company } from '../models/company.model.js';
import { sendEmail, renderTemplate } from './email.service.js';
import { buildTemplateVars } from './templateVars.js';
import { Customer } from '../models/customer.model.js';
import { rewriteOrderLineItemImages } from './mirror/imageUrlTransform.service.js';
import { logger } from '../utils/logger.js';

// System-email dispatcher. Sits parallel to the Automation engine: when an
// order or user event fires, this service finds the matching template
// (by `kind`) whose `autoTrigger` flag is on and `isActive` is true, then
// sends it directly. No audience filters, no wait steps, no branches —
// just a 1-to-1 template-per-event mapping.
//
// Dedupe: every send is keyed in EmailLog with
//   triggeredBy = 'system'
//   triggeredById = `<kind>:<refId>`
// so retries / re-runs / overlapping cron paths can't double-send.

function isSystemKind(kind) {
  return EMAIL_SYSTEM_TRIGGER_KINDS.includes(kind);
}

// Pull the active+autoTrigger template for this company + kind. Returns
// null if no template is configured — that's the "feature unused" case
// (the company simply doesn't get a system email for this event).
async function findTemplate(companyId, kind) {
  return EmailTemplate.findOne({
    companyId,
    kind,
    channel: 'email',
    isActive: true,
    autoTrigger: true,
  });
}

// Has this exact (company, kind, refId) tuple already been successfully
// emailed? Only successful sends count — a failed send must NOT block
// retries, so the cron self-heals once SMTP is fixed.
async function alreadyFired({ companyId, kind, refId }) {
  if (!refId) return false;
  const exists = await EmailLog.exists({
    companyId,
    triggeredBy: 'system',
    triggeredById: `${kind}:${refId}`,
    status: 'sent',
  });
  return !!exists;
}

// Trigger entrypoint. All wiring goes through here.
//   { companyId, kind, refId, recipientEmail, vars }
// Returns { sent: bool, reason?: string }. Never throws; failures are
// logged + recorded as a failed EmailLog so the operator can debug.
export async function fireSystemEmail({
  companyId,
  kind,
  refId,
  recipientEmail,
  vars = {},
}) {
  try {
    if (!companyId || !kind) return { sent: false, reason: 'missing args' };
    if (!isSystemKind(kind)) {
      return { sent: false, reason: `kind "${kind}" is not a system-trigger kind` };
    }
    if (!recipientEmail) {
      return { sent: false, reason: 'no recipient email' };
    }
    if (await alreadyFired({ companyId, kind, refId })) {
      return { sent: false, reason: 'already fired (idempotency)' };
    }

    const template = await findTemplate(companyId, kind);
    if (!template) {
      // No template configured for this kind — silently no-op. This is
      // the expected state when the operator hasn't built one yet.
      return { sent: false, reason: 'no template configured' };
    }

    const company = await Company.findById(companyId);
    if (!company) return { sent: false, reason: 'company not found' };
    if (company.emailEnabled === false) {
      return { sent: false, reason: 'email disabled for company' };
    }

    // Build the full variable map via the shared helper so the SAME
    // template authored for an automation works in a system event.
    // Promote any structured fields the caller supplied (order /
    // customer / child) through buildTemplateVars so order-prefixed
    // and customer-prefixed variables resolve. Anything ELSE on `vars`
    // (e.g. user-invited's temporaryPassword) rides through as
    // `extra` so the user / password templates keep working.
    const { order, customer, child, extra, ...passthrough } = vars || {};
    let resolvedCustomer = customer || null;
    if (!resolvedCustomer && order?.billing?.phone) {
      try {
        resolvedCustomer = await Customer.findOne({
          companyId: company._id,
          phone: order.billing.phone,
        }).lean();
      } catch {
        /* ignore — branding-only render still works */
      }
    }
    const fullVars = buildTemplateVars({
      company,
      customer: resolvedCustomer || undefined,
      order,
      child,
      extra: { ...passthrough, ...(extra || {}) },
    });
    const rendered = renderTemplate(template, fullVars);

    await sendEmail(company, {
      to: recipientEmail,
      subject: rendered.subject,
      html: rendered.html,
      template,
      triggeredBy: 'system',
      triggeredById: `${kind}:${refId || ''}`,
      sentBy: null,
    });
    return { sent: true };
  } catch (err) {
    logger.warn(`[systemEmail] ${kind} failed: ${err.message}`);
    return { sent: false, reason: err.message };
  }
}

// ─── Convenience wrappers ─────────────────────────────────────────────────

export async function fireOrderEmail({ companyId, kind, order }) {
  // `order_placed` is owned by customerOrderConfirmation.service — it
  // reads the same editable template, but also attaches the invoice PDF
  // and falls back to a hardcoded Bengali body when no template is
  // seeded. Letting fireSystemEmail also send for this kind would
  // produce two confirmation emails per order.
  if (kind === 'order_placed') {
    return { sent: false, reason: 'order_placed handled by customerOrderConfirmation' };
  }
  // Orders captured while WP was connected store the original WordPress
  // image URL on each line item. Swap it for our own /api/uploads copy
  // (a no-op once WP is disconnected and the URL is already local) —
  // matches what customerOrderConfirmation/internalOrderAlert/automation
  // sends already do; this was the one order-email path missing it.
  const orderForEmail = await rewriteOrderLineItemImages(companyId, order);
  return fireSystemEmail({
    companyId,
    kind,
    refId: String(order?.id || ''),
    recipientEmail: order?.billing?.email || '',
    // Pass the raw order — `fireSystemEmail` will promote it through
    // `buildTemplateVars`, which knows how to derive customer-prefixed
    // and order-prefixed variables from the WC order shape.
    vars: { order: orderForEmail },
  });
}

// Fired when an admin creates a new user. The plaintext password the
// admin entered is included in the email so the new user knows how to
// log in. Recipients are expected to rotate after first login.
export async function fireUserInvited({
  companyId,
  user,
  temporaryPassword,
  invitedByName,
}) {
  return fireSystemEmail({
    companyId,
    kind: 'user_invited',
    refId: String(user?._id || user?.id || ''),
    recipientEmail: user?.email || '',
    vars: {
      userName: user?.name || user?.email || '',
      userEmail: user?.email || '',
      userRole: user?.role || '',
      temporaryPassword: temporaryPassword || '',
      invitedByName: invitedByName || '',
    },
  });
}

// Fired when an admin resets somebody's password. `newPassword` is the
// plaintext value the admin just set.
export async function firePasswordReset({
  companyId,
  user,
  newPassword,
  resetByName,
}) {
  return fireSystemEmail({
    companyId,
    kind: 'password_reset',
    // Include a timestamp so multiple resets for the same user don't
    // get suppressed by the idempotency check.
    refId: `${user?._id || user?.id || ''}:${Date.now()}`,
    recipientEmail: user?.email || '',
    vars: {
      userName: user?.name || user?.email || '',
      userEmail: user?.email || '',
      newPassword: newPassword || '',
      resetByName: resetByName || '',
    },
  });
}
