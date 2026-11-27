import { Automation } from '../models/automation.model.js';
import { AutomationLog } from '../models/automationLog.model.js';
import { AutomationJob } from '../models/automationJob.model.js';
import { Customer } from '../models/customer.model.js';
import { EmailTemplate } from '../models/emailTemplate.model.js';
import { Coupon } from '../models/coupon.model.js';
import { Company } from '../models/company.model.js';
import { resolveCouponForLead, formatCouponDiscount } from './coupon.service.js';
import { sendEmail, renderTemplate, findEmailSender } from './email.service.js';
import { sendMessage } from './messaging.service.js';
import { getTopSellingProductsHtml } from './emailTopProducts.service.js';
import { canonicalPhone } from './customer.service.js';
import { phoneKey } from '../utils/phone.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { buildTemplateVars } from './templateVars.js';
import { rewriteOrderLineItemImages } from './mirror/imageUrlTransform.service.js';

// Wait actions enqueue an AutomationJob with `runAt = now + duration` and
// abort the current run. The worker resumes from `nextActionIndex` once
// the time arrives.
function waitMs(action) {
  const v = Number(action.waitValue) || 0;
  switch (action.waitUnit) {
    case 'minute':
      return v * 60_000;
    case 'day':
      return v * 86_400_000;
    case 'hour':
    default:
      return v * 3_600_000;
  }
}

// ─── Audience evaluation ──────────────────────────────────────────────────
// Age of a child (in whole months) from its date of birth. null when
// no usable dob.
function childAgeMonths(dob) {
  if (!dob) return null;
  const d = dob instanceof Date ? dob : new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let months =
    (now.getFullYear() - d.getFullYear()) * 12 +
    (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months -= 1; // not yet through the month
  return Math.max(0, months);
}

// Does any child on this customer satisfy the audience's child filters
// (gender + age range, both on the SAME child)? Returns true when no
// child filter is set.
function hasMatchingChild(customer, audience) {
  const genders = audience.childGenders || [];
  const hasGender = genders.length > 0;
  const hasMin = audience.childAgeMin != null && audience.childAgeMin !== '';
  const hasMax = audience.childAgeMax != null && audience.childAgeMax !== '';
  if (!hasGender && !hasMin && !hasMax) return true; // no child constraint

  const unitMonths = audience.childAgeUnit === 'year' ? 12 : 1;
  const minMonths = hasMin ? Number(audience.childAgeMin) * unitMonths : null;
  const maxMonths = hasMax ? Number(audience.childAgeMax) * unitMonths : null;

  return (customer.children || []).some((child) => {
    if (hasGender && !genders.includes(child.gender)) return false;
    if (hasMin || hasMax) {
      const age = childAgeMonths(child.dob);
      if (age == null) return false;
      if (minMonths != null && age < minMonths) return false;
      if (maxMonths != null && age > maxMonths) return false;
    }
    return true;
  });
}

// Given an automation's audience filter + a customer doc, decide whether
// this customer matches. All conditions ANDed; arrays use "any" / "all"
// per their field semantics.
export function matchesAudience(customer, audience, overrides = {}) {
  if (!customer || !audience) return false;
  const cid = String(customer._id || customer.id || '');
  // Manual override — explicit excludes always win over the filter.
  if ((overrides?.excludeIds || []).map(String).includes(cid)) return false;
  // Manual override — explicit includes bypass the filter so the operator
  // can hand-pick someone who wouldn't normally match.
  if ((overrides?.includeIds || []).map(String).includes(cid)) return true;
  // Deleted / blocked gating (defaults: exclude)
  if (customer.isDeleted && !audience.includeDeleted) return false;
  if (customer.isBlocked && !audience.includeBlocked) return false;

  if (audience.segments?.length && !audience.segments.includes(customer.segment)) {
    return false;
  }

  const tags = customer.tags || [];
  if (audience.includeTags?.length) {
    for (const t of audience.includeTags) if (!tags.includes(t)) return false;
  }
  if (audience.excludeTags?.length) {
    for (const t of audience.excludeTags) if (tags.includes(t)) return false;
  }

  if (
    audience.minStarRating &&
    (customer.starRating || 0) < audience.minStarRating
  ) {
    return false;
  }
  if (
    audience.minLifetimeOrders &&
    (customer.stats?.totalOrders || 0) < audience.minLifetimeOrders
  ) {
    return false;
  }
  if (!hasMatchingChild(customer, audience)) return false;
  return true;
}

// Build the Mongo query equivalent of matchesAudience so we can bulk-fetch
// matching customers (used by `child_birthday` cron). Filter-by-filter
// translation of the same rules.
export function audienceToMongoQuery(companyId, audience = {}, overrides = {}) {
  const q = { companyId };
  if (!audience.includeDeleted) q.isDeleted = { $ne: true };
  if (!audience.includeBlocked) q.isBlocked = { $ne: true };
  if (audience.segments?.length) q.segment = { $in: audience.segments };
  if (audience.includeTags?.length) q.tags = { $all: audience.includeTags };
  if (audience.excludeTags?.length) q.tags = { ...(q.tags || {}), $nin: audience.excludeTags };
  if (audience.minStarRating) q.starRating = { $gte: audience.minStarRating };
  if (audience.minLifetimeOrders) {
    q['stats.totalOrders'] = { $gte: audience.minLifetimeOrders };
  }

  // Child gender + age targeting → a single $elemMatch so the same child
  // satisfies both. Age range becomes a dob date range (older child =
  // earlier dob).
  const genders = audience.childGenders || [];
  const hasGender = genders.length > 0;
  const hasMin = audience.childAgeMin != null && audience.childAgeMin !== '';
  const hasMax = audience.childAgeMax != null && audience.childAgeMax !== '';
  if (hasGender || hasMin || hasMax) {
    const elem = {};
    if (hasGender) elem.gender = { $in: genders };
    if (hasMin || hasMax) {
      const unitMonths = audience.childAgeUnit === 'year' ? 12 : 1;
      const dob = {};
      if (hasMax) {
        // oldest allowed → earliest dob
        const d = new Date();
        d.setMonth(d.getMonth() - Number(audience.childAgeMax) * unitMonths);
        dob.$gte = d;
      }
      if (hasMin) {
        // youngest allowed → latest dob
        const d = new Date();
        d.setMonth(d.getMonth() - Number(audience.childAgeMin) * unitMonths);
        dob.$lte = d;
      }
      elem.dob = dob;
    }
    q.children = { $elemMatch: elem };
  }

  // Apply manual override — `excludeIds` are customers the operator
  // wants skipped from this automation even though they match the filter.
  // `includeIds` are handled by the caller (fetched separately and
  // unioned in) since they don't match the filter by definition.
  const excludeIds = (overrides?.excludeIds || []).filter(Boolean);
  if (excludeIds.length) {
    q._id = { ...(q._id || {}), $nin: excludeIds };
  }
  return q;
}

// ─── Variable substitution ────────────────────────────────────────────────
// Build a template-vars map from the customer + trigger context. Keeps the
// keys flat so the email renderer's `{{key}}` substitution can find them.
// Thin wrapper over the shared `buildTemplateVars` — kept so the existing
// call sites in this file don't need to rename. New code should call
// `buildTemplateVars()` directly from ./templateVars.js.
const buildVars = (ctx) => buildTemplateVars(ctx);

// Splits an operator-typed "a@x.com, b@x.com" / newline-separated string
// into a clean array — used for both fixed-recipient emails and phone
// numbers. Commas, semicolons, and newlines are all accepted separators
// since operators paste from different sources (spreadsheets, contact
// lists) inconsistently.
function splitRecipients(raw) {
  return String(raw || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// ─── Action executors ─────────────────────────────────────────────────────
async function executeSendEmail(action, ctx) {
  const { company, customer } = ctx;
  // recipientMode: 'fixed' targets one or more operator-specified
  // addresses instead of the customer who triggered the automation —
  // e.g. "notify admin@store.com, ops@store.com on every new order".
  // Falls back to the customer path (unchanged behavior) whenever no
  // override is actually configured. sendEmail() already accepts an
  // array for `to` and sends one message with everyone on it.
  const fixedEmails =
    action.recipientMode === 'fixed' ? splitRecipients(action.overrideEmail) : [];
  const to = fixedEmails.length ? fixedEmails : customer?.email;
  if (!to || (Array.isArray(to) && to.length === 0)) {
    throw Object.assign(new Error('Customer has no email on file'), {
      skip: true,
    });
  }
  let subject = '';
  let html = '';
  let template = null;
  // Swap dead WP order-image URLs for our mirrored /api/uploads copies before
  // building vars, so {{orderItems}}/{{orderItemsTable}} thumbnails render.
  if (ctx.order) {
    ctx.order = await rewriteOrderLineItemImages(company._id, ctx.order);
  }
  // Email-only async var: this month's top sellers (cached).
  const emailVars = {
    ...buildVars(ctx),
    topProducts: await getTopSellingProductsHtml(company),
  };
  if (action.templateId) {
    template = await EmailTemplate.findOne({
      _id: action.templateId,
      companyId: company._id,
    });
    if (!template) throw new Error('Template not found');
    if (!template.isActive) throw new Error('Template is disabled');
    const rendered = renderTemplate(template, emailVars);
    subject = rendered.subject;
    html = rendered.html;
  } else {
    if (!action.inlineSubject || !action.inlineBody) {
      throw new Error('Action has no template and no inline subject/body');
    }
    const rendered = renderTemplate(
      { subject: action.inlineSubject, body: action.inlineBody },
      emailVars,
    );
    subject = rendered.subject;
    html = rendered.html;
  }
  const log = await sendEmail(company, {
    to,
    subject,
    html,
    template,
    triggeredBy: 'automation',
    triggeredById: ctx.automationId,
    sentBy: null,
    sender: await findEmailSender(company._id, action.senderId),
  });
  return { messageId: log?.messageId, logId: log?._id?.toString?.() };
}

// Issues a coupon for the customer this automation run is for, from the
// merchant-picked template on the action (action.couponTemplateId).
// Delegates the actual shared-vs-unique / mint-or-reuse logic entirely to
// coupon.service.js's resolveCouponForLead() — the SAME function the popup
// lead-capture flow already uses, so a 'unique' template mints one fresh
// single-use code per customer (reusing an existing still-active one for
// repeat runs) and a 'shared' template always hands back its own one code.
// Doesn't itself touch ctx.extra — the caller (executeBranch) merges the
// returned { code, discount } in, since this function only receives a
// throwaway per-action ctx copy, not the outer one later actions read.
async function executeCreateCoupon(action, ctx) {
  const { company, customer } = ctx;
  if (!customer?._id) {
    throw Object.assign(new Error('No customer to issue a coupon to'), { skip: true });
  }
  if (!action.couponTemplateId) {
    throw new Error('This step has no coupon selected');
  }
  const template = await Coupon.findOne({
    _id: action.couponTemplateId,
    companyId: company._id,
  });
  if (!template) throw new Error('Coupon template not found');
  if (!template.isActive) {
    throw Object.assign(new Error('Coupon template is disabled'), { skip: true });
  }
  const issued = await resolveCouponForLead(company._id, {
    customer,
    coupon: template,
    source: 'automation',
  });
  return { code: issued.code, discount: formatCouponDiscount(issued) };
}

// WhatsApp / SMS / Facebook executor — resolves the template/inline body,
// resolves the recipient (fixed override or the triggering customer), and
// hands off to messaging.service.js's sendMessage(), the SAME sender the
// portal's manual "send a message" flow uses. That function already
// degrades gracefully per channel (real HTTP call for a configured
// WhatsApp Cloud API tenant, a logged "scaffolded" record for channels
// with no provider wired yet like SMS/Facebook) — this executor no longer
// hard-fails a channel that's actually working elsewhere in the app.
async function executeSendChannel(action, ctx, channel) {
  const { company, customer } = ctx;
  let body = action.messageBody || '';
  if (action.templateId) {
    const template = await EmailTemplate.findOne({
      _id: action.templateId,
      companyId: company._id,
    });
    if (!template) throw new Error('Template not found');
    if (!template.isActive) throw new Error('Template is disabled');
    if (template.channel !== channel) {
      throw new Error(`Template channel mismatch (expected ${channel})`);
    }
    const rendered = renderTemplate(
      { subject: '', body: template.body },
      buildVars(ctx),
    );
    body = rendered.html; // already raw text for non-email channels
  }
  if (!body.trim()) {
    throw new Error('No message body to send');
  }

  // recipientMode: 'fixed' targets one or more operator-specified phone
  // numbers instead of the triggering customer — e.g. "WhatsApp
  // +8801…, +8801… on every new order". Not offered for Facebook
  // (Messenger addresses by PSID, not a number an operator would have on
  // hand) — that channel always targets the customer, same as before.
  const fixedPhones =
    channel !== 'facebook' && action.recipientMode === 'fixed'
      ? splitRecipients(action.overridePhone)
      : [];
  const recipients = fixedPhones.length
    ? fixedPhones
    : customer?.phone
      ? [customer.phone]
      : [];
  if (recipients.length === 0) {
    throw Object.assign(
      new Error(
        channel === 'facebook'
          ? 'No Facebook PSID on file for this customer'
          : 'No recipient phone number available',
      ),
      { skip: true },
    );
  }

  const recipientName = customer?.firstName
    ? `${customer.firstName} ${customer.lastName || ''}`.trim()
    : '';

  // One sendMessage call per number — WhatsApp/SMS have no "to" list the
  // way email has cc/bcc, so a multi-number fixed recipient means N
  // separate sends (and N separate MessageLog rows, one per recipient).
  const results = [];
  for (const to of recipients) {
    // eslint-disable-next-line no-await-in-loop
    const log = await sendMessage(company, {
      channel,
      to,
      body,
      triggeredBy: 'automation',
      triggeredById: ctx.automationId,
      recipientName,
    });
    results.push({
      to,
      status: log.status,
      error: log.error,
      logId: log._id?.toString?.(),
      messageId: log.providerMessageId,
    });
  }

  const sent = results.filter((r) => r.status === 'sent');
  const scaffolded = results.filter((r) => r.status === 'scaffolded');
  const failed = results.filter((r) => r.status === 'failed');

  // At least one real send succeeded → count the whole action as a
  // success, but keep the full per-recipient breakdown in `detail` so a
  // partial failure across a multi-number list is still visible in the
  // run log rather than being masked by the overall "success".
  if (sent.length > 0) {
    return {
      recipients: results,
      sentCount: sent.length,
      failedCount: failed.length,
      scaffoldedCount: scaffolded.length,
    };
  }
  if (scaffolded.length > 0) {
    throw Object.assign(
      new Error(
        `${channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : 'Facebook'} is enabled but has no provider configured yet — logged, not sent (${scaffolded.length} recipient${scaffolded.length === 1 ? '' : 's'})`,
      ),
      { skip: true, detail: { channel, recipients: results } },
    );
  }
  throw Object.assign(new Error(failed[0]?.error || 'Send failed'), {
    skip: true,
    detail: { channel, recipients: results },
  });
}

// Evaluate a condition action against the customer / order context. Returns
// true → engine continues; false → engine stops the remaining chain (v1
// "skip rest if false" semantics). Full if/else branching is a v2 ask.
// Compute a baby's age in completed months / years from a DOB. Uses
// calendar math (not just / 30.44) so the result matches what a parent
// would say — "she's 7 months", "he's 3 years" — and rolls over on the
// actual birthday rather than after some fractional accumulation.
// Returns null when the DOB is missing or in the future.
function babyAgeMonths(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  if (d > now) return null;
  let months =
    (now.getFullYear() - d.getFullYear()) * 12 +
    (now.getMonth() - d.getMonth());
  // Subtract one when today's day-of-month is before the birth day-of-
  // month (we haven't passed this calendar month's birthday yet).
  if (now.getDate() < d.getDate()) months -= 1;
  return Math.max(0, months);
}
function babyAgeYears(dob) {
  const m = babyAgeMonths(dob);
  return m == null ? null : Math.floor(m / 12);
}

// Pick the child to evaluate conditions against. Trigger-supplied
// child wins (e.g. childBirthdayJob sets ctx.child for the specific
// kid having a birthday). Otherwise fall back to the OLDEST child on
// the customer record — most automations want "the eldest baby is N
// months" semantics by default. Customers with no children → null and
// every child.* condition evaluates as undefined (false on most ops).
function resolveChildFromCtx(ctx) {
  if (ctx?.child) return ctx.child;
  const list = ctx?.customer?.children;
  if (!Array.isArray(list) || list.length === 0) return null;
  // Earliest DOB = oldest child. Children without a DOB sink to the
  // bottom so they don't accidentally become the "oldest" by virtue
  // of comparing undefined.
  const withDob = list
    .filter((c) => c && c.dob)
    .sort((a, b) => new Date(a.dob).getTime() - new Date(b.dob).getTime());
  return withDob[0] || list[0] || null;
}

function evaluateCondition(action, ctx) {
  const { conditionField, conditionOp, conditionValue } = action;
  // Both empty → intentional catch-all (documented "branch with no condition
  // set is ALWAYS-TRUE"). Exactly one set → half-configured: fail closed so a
  // half-authored branch can't short-circuit every later switch branch and the
  // default. (Previously `!field || !op` returned true for both cases.)
  if (!conditionField && !conditionOp) return true;
  if (!conditionField || !conditionOp) return false;
  const child = resolveChildFromCtx(ctx);
  const lookup = {
    'customer.segment': ctx.customer?.segment,
    'customer.starRating': ctx.customer?.starRating,
    'customer.totalOrders': ctx.customer?.stats?.totalOrders,
    'customer.totalSpent': ctx.customer?.stats?.totalSpent,
    'customer.completedOrders': ctx.customer?.stats?.completedOrders,
    'customer.cancelRate': ctx.customer?.stats?.cancelRate,
    'order.total': Number(ctx.order?.total || 0),
    'order.status': ctx.order?.status,
    // Baby (child) — uses ctx.child when the trigger supplied one,
    // else the customer's oldest child as a fallback. ageMonths /
    // ageYears support range-based emails ("6-12 months", "1-3 years",
    // etc.) via gt + lt operators.
    'child.ageMonths': babyAgeMonths(child?.dob),
    'child.ageYears': babyAgeYears(child?.dob),
    'child.gender': child?.gender,
    'child.name': child?.name,
    'child.count': Array.isArray(ctx?.customer?.children)
      ? ctx.customer.children.length
      : 0,
  };
  const left = lookup[conditionField];
  const right = conditionValue;
  // Missing data (no child, unset rating, null DOB → null/undefined left) must
  // NOT slip into a typed branch. Without this guard, String(undefined) yields
  // the literal 'undefined' so e.g. `child.gender neq 'male'` matched childless
  // customers, and Number(null)=0 let them satisfy low-threshold age ranges.
  // For this baby-products domain an unknown value should match NO typed
  // comparison — including `neq` — so a customer with no child never enters a
  // gender/age branch and instead falls through to the default/noActions path.
  if (left === undefined || left === null) {
    return false;
  }
  switch (conditionOp) {
    case 'eq':
    case 'neq': {
      // Compare numerically when both sides are real numbers so '6' === 6 and
      // ' 6 ' === 6; otherwise fall back to string compare.
      const ln = Number(left);
      const rn = Number(right);
      const numeric = Number.isFinite(ln) && Number.isFinite(rn) && right !== '';
      const equal = numeric
        ? ln === rn
        : String(left) === String(right);
      return conditionOp === 'eq' ? equal : !equal;
    }
    case 'gt':
    case 'lt': {
      const ln = Number(left);
      const rn = Number(right);
      if (Number.isNaN(ln) || Number.isNaN(rn)) return false;
      return conditionOp === 'gt' ? ln > rn : ln < rn;
    }
    case 'contains':
      return String(left).toLowerCase().includes(
        String(right || '').toLowerCase(),
      );
    case 'in':
      return String(right || '')
        .split(',')
        .map((s) => s.trim())
        .includes(String(left));
    default:
      return true;
  }
}

// ─── Trigger dispatcher ───────────────────────────────────────────────────
// Called from order/customer hooks (and cron jobs). Finds active
// automations matching the event, scopes to the affected customer(s), and
// runs the action sequence for each.
//
// `ctx` shape:
//   { companyId, customer?, order?, child?, idempotencyKey?, extra? }
export async function triggerAutomations(event, ctx) {
  if (!event || !ctx?.companyId) return { fired: 0 };
  let automations;
  try {
    // Match either new triggers[] array OR legacy single trigger field.
    const query = {
      companyId: ctx.companyId,
      isActive: true,
      $or: [{ 'triggers.event': event }, { 'trigger.event': event }],
    };
    // Date-trigger crons (childBirthday, calendarEvent) drive the
    // fire-per-automation loop themselves — each automation may carry
    // its own `daysBefore` value — and need to limit the lookup to
    // exactly the automation they decided to fire on this iteration.
    if (Array.isArray(ctx.automationIds) && ctx.automationIds.length) {
      query._id = { $in: ctx.automationIds };
    }
    automations = await Automation.find(query);
  } catch (err) {
    logger.warn(`[automation] lookup failed: ${err.message}`);
    return { fired: 0 };
  }
  if (automations.length === 0) return { fired: 0 };

  const company = await Company.findById(ctx.companyId);
  if (!company) return { fired: 0 };

  let fired = 0;
  for (const automation of automations) {
    try {
      const ok = await runOne(automation, company, ctx);
      if (ok) fired += 1;
    } catch (err) {
      logger.warn(
        `[automation] "${automation.title}" failed: ${err.message}`,
      );
    }
  }
  return { fired };
}

// Snapshot the parts of ctx we need to resume after a wait. Customer is
// re-fetched by id on resume so the freshest segment/tag state is used.
function serializeCtx(ctx) {
  return {
    customerId: ctx.customer?._id?.toString() || null,
    order: ctx.order || null,
    child: ctx.child || null,
    extra: ctx.extra || null,
    triggeredBy: ctx.triggeredBy || '',
  };
}

// Recursive execution context. Tracks the path so a wait inside a branch
// knows what to encode in the AutomationJob for resume.
//   - actions: the current level's actions array (root or a branch)
//   - basePath: path from root to the current level (e.g. [2, 'yes'])
//   - startIdx: index in `actions` to start from
// Returns { status: 'paused' | 'completed', succeeded, failed }.
async function executeBranch(actions, startIdx, basePath, runCtx) {
  const { automation, company, ctx, log } = runCtx;
  let succeeded = 0;
  let failed = 0;
  for (let i = startIdx; i < actions.length; i++) {
    const action = actions[i];
    const currentPath = [...basePath, i];

    if (action.type === 'wait') {
      const ms = waitMs(action);
      const runAt = new Date(Date.now() + ms);
      log.actions.push({
        type: 'wait',
        status: 'success',
        detail: {
          waitMs: ms,
          runAt,
          willResume: ms > 0 && !runCtx.testMode,
          path: currentPath,
          // In test mode the wait is logged but not actually queued — the
          // operator sees the rest of the chain fire immediately.
          ...(runCtx.testMode ? { skippedInTest: true } : {}),
        },
        startedAt: new Date(),
        completedAt: new Date(),
      });
      // Test fires skip the queue entirely so the operator can see all
      // downstream actions without waiting hours / days.
      if (ms > 0 && !runCtx.testMode) {
        // nextActionPath = the spot AFTER this wait, i.e. same branch, i+1
        const nextPath = [...basePath, i + 1];
        await AutomationJob.create({
          companyId: company._id,
          automationId: automation._id,
          logId: log._id,
          customerId: ctx.customer?._id || null,
          nextActionIndex: 0, // legacy field, ignored when nextActionPath set
          nextActionPath: nextPath,
          context: serializeCtx(ctx),
          triggeredBy: ctx.triggeredBy || '',
          runAt,
          status: 'queued',
        });
        return { status: 'paused', succeeded, failed };
      }
      continue;
    }

    if (action.type === 'condition') {
      const passed = evaluateCondition(action, ctx);
      log.actions.push({
        type: 'condition',
        status: 'success',
        detail: {
          field: action.conditionField,
          op: action.conditionOp,
          value: action.conditionValue,
          branch: passed ? 'yes' : 'no',
          path: currentPath,
        },
        startedAt: new Date(),
        completedAt: new Date(),
      });
      const branchActions = passed ? action.yesActions : action.noActions;
      if (Array.isArray(branchActions) && branchActions.length) {
        const sub = await executeBranch(
          branchActions,
          0,
          [...currentPath, passed ? 'yes' : 'no'],
          runCtx,
        );
        succeeded += sub.succeeded;
        failed += sub.failed;
        if (sub.status === 'paused') return { status: 'paused', succeeded, failed };
      }
      // Re-merge into main flow — continue with next sibling.
      continue;
    }

    // multi-condition (switch). Walk branches top-to-bottom; the first
    // branch whose embedded condition passes runs its actions. When no
    // branch matches, `noActions` is treated as the default / "else"
    // branch (same field reused — keeps the schema flat).
    if (action.type === 'multi-condition') {
      const branches = Array.isArray(action.branches) ? action.branches : [];
      let matchedIdx = -1;
      for (let bIdx = 0; bIdx < branches.length; bIdx++) {
        const br = branches[bIdx];
        // A branch with no condition set is treated as ALWAYS-TRUE
        // (lets operators end a switch with a catch-all branch).
        const passed = evaluateCondition(
          {
            conditionField: br.conditionField,
            conditionOp: br.conditionOp,
            conditionValue: br.conditionValue,
          },
          ctx,
        );
        if (passed) {
          matchedIdx = bIdx;
          break;
        }
      }
      log.actions.push({
        type: 'multi-condition',
        status: 'success',
        detail: {
          branchCount: branches.length,
          matchedBranch:
            matchedIdx >= 0
              ? branches[matchedIdx]?.label || `branch:${matchedIdx}`
              : 'default',
          matchedIndex: matchedIdx,
          path: currentPath,
        },
        startedAt: new Date(),
        completedAt: new Date(),
      });
      const subActions =
        matchedIdx >= 0
          ? branches[matchedIdx]?.actions || []
          : action.noActions || [];
      if (Array.isArray(subActions) && subActions.length) {
        const subPath =
          matchedIdx >= 0
            ? [...currentPath, `branch:${matchedIdx}`]
            : [...currentPath, 'default'];
        const sub = await executeBranch(subActions, 0, subPath, runCtx);
        succeeded += sub.succeeded;
        failed += sub.failed;
        if (sub.status === 'paused')
          return { status: 'paused', succeeded, failed };
      }
      continue;
    }

    // send-email / send-whatsapp / send-facebook / send-sms
    const run = { type: action.type, status: 'pending', startedAt: new Date() };
    try {
      let detail;
      const sendCtx = { ...ctx, company, automationId: String(automation._id) };
      if (action.type === 'send-email') {
        detail = await executeSendEmail(action, sendCtx);
      } else if (action.type === 'send-whatsapp') {
        detail = await executeSendChannel(action, sendCtx, 'whatsapp');
      } else if (action.type === 'send-facebook') {
        detail = await executeSendChannel(action, sendCtx, 'facebook');
      } else if (action.type === 'send-sms') {
        detail = await executeSendChannel(action, sendCtx, 'sms');
      } else if (action.type === 'create-coupon') {
        detail = await executeCreateCoupon(action, sendCtx);
        // Merge onto the OUTER ctx (not sendCtx, a throwaway per-action
        // copy) so a later send-* action in this same chain — which
        // builds its own fresh `sendCtx = { ...ctx, ... }` — sees
        // {{couponCode}}/{{discount}} too. Mirrors how ctx.extra is set
        // once at trigger time (e.g. cartAbandonedJob.js) and read by
        // every action downstream.
        ctx.extra = { ...(ctx.extra || {}), couponCode: detail.code, discount: detail.discount };
      } else {
        throw new Error(`Unknown action type: ${action.type}`);
      }
      run.status = 'success';
      run.detail = detail;
      succeeded += 1;
    } catch (err) {
      if (err.skip) {
        run.status = 'skipped';
        run.error = err.message;
        if (err.detail) run.detail = err.detail;
      } else {
        run.status = 'failed';
        run.error = String(err.message || err).slice(0, 500);
        failed += 1;
      }
    }
    run.completedAt = new Date();
    log.actions.push(run);
  }
  return { status: 'completed', succeeded, failed };
}

// Resume from a deep path like [2, 'yes', 1]. Walks down the tree to the
// branch, executes the remainder, then bubbles back up and continues the
// outer chain. Each level appends to `succeeded` / `failed`.
async function resumeFromPath(rootActions, path, runCtx, basePath = []) {
  if (!Array.isArray(path) || path.length === 0) {
    return executeBranch(rootActions, 0, basePath, runCtx);
  }
  // Path format alternates: index, branch, index, branch, ..., index.
  // Branch tokens: 'yes' / 'no' descend a condition's yes/noActions;
  // 'branch:N' / 'default' descend a multi-condition's branches[N].actions /
  // noActions. These MUST mirror the tokens executeBranch emits when it pauses
  // a wait, otherwise resume can't find the branch and silently drops the rest.
  // Examples:
  //   [3]                    → resume root from index 3
  //   [2, 'yes', 1]          → resume root.actions[2].yesActions from index 1, then root from 3
  //   [0, 'branch:0', 1]     → resume the switch's first branch from index 1
  //   [0, 'default', 0]      → resume the switch's default (noActions) branch
  //   [2, 'yes', 1, 'no', 0] → deep nesting
  const idx = path[0];
  const branch = path[1];
  const rest = path.slice(2);
  if (branch === undefined) {
    return executeBranch(rootActions, idx, basePath, runCtx);
  }
  const parent = rootActions[idx];
  // Resolve the branch's action array from the parent, honouring both the
  // condition (yes/no) and multi-condition (branch:N / default) token shapes.
  let branchActions = null;
  if (parent && parent.type === 'condition') {
    if (branch === 'yes') branchActions = parent.yesActions;
    else if (branch === 'no') branchActions = parent.noActions;
  } else if (parent && parent.type === 'multi-condition') {
    if (typeof branch === 'string' && branch.startsWith('branch:')) {
      const bIdx = Number(branch.slice('branch:'.length));
      branchActions = parent.branches?.[bIdx]?.actions;
    } else if (branch === 'default') {
      branchActions = parent.noActions;
    }
  }
  if (!Array.isArray(branchActions)) {
    // Path is stale (action removed, type changed, or unknown token) —
    // fall back to continuing the outer chain after this action, at THIS
    // level's basePath (not [] — otherwise a stale resume inside a branch
    // would re-run root-level siblings).
    return executeBranch(rootActions, idx + 1, basePath, runCtx);
  }
  // Descend into the branch, extending basePath with this level's [idx, branch]
  // so any wait the branch tail hits encodes a correct branch-relative resume
  // path (e.g. [2,'yes',3]) instead of a root-relative bare index.
  const sub = await resumeFromPath(branchActions, rest, runCtx, [
    ...basePath,
    idx,
    branch,
  ]);
  if (sub.status === 'paused') return sub;
  // Branch finished — continue THIS level's chain after the condition/switch,
  // keeping this level's basePath so a wait after the branch also resumes
  // correctly.
  const tail = await executeBranch(rootActions, idx + 1, basePath, runCtx);
  return {
    status: tail.status,
    succeeded: sub.succeeded + tail.succeeded,
    failed: sub.failed + tail.failed,
  };
}

// `testMode: true` callers pass an unsaved / in-memory automation. In that
// case audience filtering is bypassed (the operator is explicitly
// targeting a single customer), waits are skipped, and stats / DB writes
// against the Automation collection are suppressed.
async function runOne(automation, company, ctx, resume = null, opts = {}) {
  const testMode = opts.testMode === true;
  const canSaveAutomation =
    typeof automation?.save === 'function' && !testMode;
  let log;
  if (resume) {
    log = await AutomationLog.findById(resume.logId);
    if (!log) return false;
  } else {
    const customer = ctx.customer;
    // Test mode skips the audience gate so test fires always reach the
    // chosen customer, regardless of segment / tags / overrides.
    if (
      !testMode &&
      customer &&
      !matchesAudience(
        customer,
        automation.audience,
        automation.audienceOverrides,
      )
    ) {
      return false;
    }
    const triggeredBy =
      ctx.triggeredBy ||
      automation.triggers?.[0]?.event ||
      automation.trigger?.event ||
      '';
    // Idempotency pre-check (query-based). The (automationId, idempotencyKey)
    // unique index is the primary guard, but a Mongo unique index silently
    // FAILS to build if the collection still holds duplicate rows under the
    // key (see scripts/dedupeAutomationLogs.js). When that happens the
    // create() below never throws 11000, so orderEventsJob's 5-minute poll
    // re-fires — and re-emails — the same order on every tick for its whole
    // 90-min lookback window. This explicit check makes dedup hold regardless
    // of index state; the 11000 catch below still covers concurrent races.
    if (!testMode && ctx.idempotencyKey) {
      const already = await AutomationLog.exists({
        automationId: automation._id,
        idempotencyKey: ctx.idempotencyKey,
      });
      if (already) return false;
    }
    try {
      log = await AutomationLog.create({
        companyId: company._id,
        automationId: automation._id || null,
        customerId: customer?._id || null,
        recipientEmail: customer?.email || '',
        recipientPhone: customer?.phone || '',
        triggeredBy: testMode ? 'test' : triggeredBy,
        idempotencyKey: ctx.idempotencyKey || '',
        status: 'running',
        actions: [],
        triggerData: ctx.extra || null,
        startedAt: new Date(),
      });
    } catch (err) {
      if (err.code === 11000) return false;
      throw err;
    }
  }

  const runCtx = { automation, company, ctx, log, testMode };
  const path =
    resume?.nextActionPath ||
    (resume?.nextActionIndex != null ? [resume.nextActionIndex] : []);
  const result = await resumeFromPath(automation.actions || [], path, runCtx);

  if (result.status === 'paused') {
    await log.save();
    if (!resume && canSaveAutomation) {
      automation.stats.runs += 1;
      automation.stats.lastRunAt = new Date();
      await automation.save();
    }
    return true;
  }

  // Terminal — mark log + bump stats.
  const { succeeded, failed } = result;
  // Derive status from the FULL action log, not just this pass's counters.
  // On a resumed run, `succeeded`/`failed` only cover the post-wait segment;
  // sends that completed before the wait already live in log.actions. Tallying
  // the whole log stops a resume whose tail sent nothing from flipping an
  // already-successful journey to 'failed'. Restrict the tally to send-* rows
  // so wait/condition/multi-condition entries (always logged 'success') don't
  // mask a genuinely all-failed send sequence.
  const sendRows = (log.actions || []).filter((a) =>
    typeof a?.type === 'string' && a.type.startsWith('send-'),
  );
  const failedTotal = sendRows.filter((a) => a.status === 'failed').length;
  const successTotal = sendRows.filter((a) => a.status === 'success').length;
  log.status =
    failedTotal === 0 ? 'success' : successTotal === 0 ? 'failed' : 'partial';
  log.completedAt = new Date();
  await log.save();
  if (canSaveAutomation) {
    if (!resume) automation.stats.runs += 1;
    // Stats increments stay as this-pass deltas — they accumulate across
    // resumes, so adding only the newly sent/failed sends is correct.
    automation.stats.sent += succeeded;
    automation.stats.failed += failed;
    automation.stats.lastRunAt = new Date();
    await automation.save();
  }
  return true;
}

// Public test fire — execute an automation payload (possibly unsaved /
// inactive) against a single customer, bypassing the audience gate and
// the wait queue.
export async function testRunAutomation({
  automation,
  company,
  customer,
  ctx = {},
}) {
  return runOne(
    automation,
    company,
    {
      companyId: company._id,
      customer,
      triggeredBy: 'test',
      ...ctx,
    },
    null,
    { testMode: true },
  );
}

// Resume a paused run. Called by the AutomationJob worker once `runAt`
// has passed. Re-fetches the customer fresh so audience-dependent vars
// reflect current state.
// Returns a discriminated result so the worker can distinguish a genuine
// completion from a silent no-op (automation / log / company vanished during
// the wait). A bare `true`/`false` couldn't tell those apart, so abandoned
// journeys were being recorded as successfully 'done'.
export async function resumeJob(job) {
  const automation = await Automation.findById(job.automationId);
  if (!automation) return { ok: false, reason: 'automation-missing' };
  const company = await Company.findById(job.companyId);
  if (!company) return { ok: false, reason: 'company-missing' };
  const customer = job.customerId
    ? await Customer.findOne({
        _id: job.customerId,
        companyId: job.companyId,
      })
    : null;
  const ctx = {
    companyId: job.companyId,
    customer,
    order: job.context?.order || null,
    child: job.context?.child || null,
    extra: job.context?.extra || null,
    triggeredBy: job.triggeredBy || '',
  };
  const ran = await runOne(automation, company, ctx, {
    logId: job.logId,
    nextActionIndex: job.nextActionIndex,
    nextActionPath: job.nextActionPath, // new path-based resume
  });
  // runOne returns false when the log row is gone (resume.logId not found).
  return ran ? { ok: true } : { ok: false, reason: 'log-missing' };
}

// Segment order — used to detect "upgrades" (moves up the ladder).
const SEGMENT_RANK = { bronze: 0, silver: 1, gold: 2, platinum: 3 };

// Milestone thresholds — when completed-orders crosses one of these, fire
// `customer_milestone`. Tuned for a baby-products store where repeat
// purchases happen monthly; tweak per business model.
const ORDER_MILESTONES = [5, 10, 25, 50, 100, 250];

// Snapshot the segment / manualTags / completedOrders BEFORE a customer
// save so the caller can pass it to `fireCustomerStateChange` after.
export function snapshotCustomerState(customer) {
  if (!customer) return null;
  return {
    segment: customer.segment || 'bronze',
    manualTags: Array.isArray(customer.manualTags)
      ? [...customer.manualTags]
      : [],
    completedOrders: customer.stats?.completedOrders || 0,
  };
}

// Fire `customer_segment_upgraded` when the segment moved UP, and
// `customer_tagged` for every new manual tag added since `before`. Safe to
// call without a `before` — it just returns 0 fired.
export async function fireCustomerStateChange(customer, before) {
  if (!customer || !before) return { fired: 0 };
  let fired = 0;
  try {
    const nowRank = SEGMENT_RANK[customer.segment] ?? 0;
    const wasRank = SEGMENT_RANK[before.segment] ?? 0;
    if (nowRank > wasRank) {
      const out = await triggerAutomations('customer_segment_upgraded', {
        companyId: customer.companyId,
        customer,
        extra: { fromSegment: before.segment, toSegment: customer.segment },
        triggeredBy: 'customer_segment_upgraded',
        // One upgrade per (customer, target-segment) is enough — repeats
        // don't fire again if the customer drops back and re-upgrades.
        idempotencyKey: `segment_upgrade:${customer._id}:${customer.segment}`,
      });
      fired += out.fired;
    }
    const beforeTags = new Set(before.manualTags || []);
    const addedTags = (customer.manualTags || []).filter(
      (t) => !beforeTags.has(t),
    );
    for (const tag of addedTags) {
      const out = await triggerAutomations('customer_tagged', {
        companyId: customer.companyId,
        customer,
        extra: { tag },
        triggeredBy: `customer_tagged:${tag}`,
        idempotencyKey: `customer_tagged:${customer._id}:${tag}`,
      });
      fired += out.fired;
    }
    // Milestone — fire once per (customer, threshold). Each milestone crossed
    // between `before` and now gets its own fire, so if a backfill jumps a
    // customer from 3 → 12 orders, both 5 and 10 fire in order.
    const wasOrders = before.completedOrders || 0;
    const nowOrders = customer.stats?.completedOrders || 0;
    if (nowOrders > wasOrders) {
      for (const m of ORDER_MILESTONES) {
        if (wasOrders < m && nowOrders >= m) {
          const out = await triggerAutomations('customer_milestone', {
            companyId: customer.companyId,
            customer,
            extra: { milestone: m, completedOrders: nowOrders },
            triggeredBy: `customer_milestone:${m}`,
            idempotencyKey: `customer_milestone:${customer._id}:${m}`,
          });
          fired += out.fired;
        }
      }
    }
  } catch (err) {
    logger.warn(`[automation] state-change trigger failed: ${err.message}`);
  }
  return { fired };
}

// Look up the customer by phone (with auto-create fallback intentionally
// NOT done here — we don't want automations to materialize phantom
// customers; they only fire for known customers).
//
// Matching strategy: compare on the last-10-digit phoneKey so a customer
// saved as +8801712345678 still matches an order whose billing.phone is
// 01712345678 or 8801712345678 — country-code differences don't break
// recognition. Falls back to exact phone match for legacy rows that
// haven't been backfilled with phoneKey yet.
export async function findCustomerForOrder(companyId, order) {
  const rawPhone = order?.billing?.phone;
  const key = phoneKey(rawPhone);
  const phone = canonicalPhone(rawPhone);
  if (!key && !phone) return null;
  return Customer.findOne({
    companyId,
    isDeleted: { $ne: true },
    $or: [
      ...(key ? [{ phoneKey: key }] : []),
      ...(phone ? [{ phone }] : []),
    ],
  });
}
