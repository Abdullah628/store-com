import mongoose from 'mongoose';
import { Automation } from '../models/automation.model.js';
import { AutomationLog } from '../models/automationLog.model.js';
import { AutomationJob } from '../models/automationJob.model.js';

// Powers the Carts list's "Recovery" column — for the ONE automation a
// company has attached (Company.cartFollowUpSettings.automationId), shows
// each shopper's progress through it: which stages already ran, which one
// is currently waiting on a `wait` step to elapse, and which haven't been
// reached yet.
//
// Deliberately linear-only: it walks the automation's top-level `actions`
// array and matches them BY POSITION against the customer's most recent
// AutomationLog.actions, which are pushed in that same execution order —
// see automation.service.js's executeBranch(). That log holds an entry for
// EVERY step it ran, `wait` / `condition` / `multi-condition` included, so
// both sides are filtered down to the same send-*/create-coupon steps
// before being lined up; without that filter the first wait shifts every
// later stage by one and the column reports steps as done that never ran.
// A `condition` / `multi-condition` step still breaks the positional
// assumption (its branch actions aren't in the top-level array), so an
// automation built for THIS column should stay a straight chain.

const STAGE_TYPES = new Set([
  'send-email',
  'send-whatsapp',
  'send-facebook',
  'send-sms',
  'create-coupon',
]);

const STAGE_LABELS = {
  'send-email': 'Email',
  'send-whatsapp': 'WhatsApp',
  'send-facebook': 'Messenger',
  'send-sms': 'SMS',
  'create-coupon': 'Coupon',
};

// Only meaningful (non-wait/condition) actions count as a visible "stage".
// Numbers a repeated type (e.g. "Email 1", "Email 2") so identical steps
// in the same chain read as distinct stages, not duplicates.
function buildStageDefs(actions) {
  const stageActions = (actions || []).filter((a) => STAGE_TYPES.has(a?.type));
  const totalByType = {};
  for (const a of stageActions) totalByType[a.type] = (totalByType[a.type] || 0) + 1;

  const seenByType = {};
  return stageActions.map((a) => {
    seenByType[a.type] = (seenByType[a.type] || 0) + 1;
    const label =
      totalByType[a.type] > 1
        ? `${STAGE_LABELS[a.type] || a.type} ${seenByType[a.type]}`
        : STAGE_LABELS[a.type] || a.type;
    return { type: a.type, label };
  });
}

const RUN_STATUS_TO_STAGE = {
  success: 'done',
  skipped: 'skipped',
  failed: 'failed',
};

/**
 * @returns {Promise<{ automationTitle: string, automationId: string, byCustomerId: Map<string, Array> } | null>}
 *   null when the company hasn't attached an automation, or it no longer exists.
 */
export async function buildRecoveryProgress(companyId, automationId, customerIds) {
  if (!automationId) return null;
  const automation = await Automation.findOne({ _id: automationId, companyId }).lean();
  if (!automation) return null;

  const stageDefs = buildStageDefs(automation.actions);
  const ids = [...new Set((customerIds || []).filter(Boolean).map(String))];
  const byCustomerId = new Map();
  if (stageDefs.length === 0 || ids.length === 0) {
    return { automationTitle: automation.title, automationId: String(automation._id), byCustomerId };
  }

  // .aggregate() bypasses Mongoose's schema-aware query casting (unlike
  // .find()), so $in needs real ObjectIds here — plain id strings silently
  // match zero documents against the ObjectId customerId field.
  const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  const [logRows, pendingJobs] = await Promise.all([
    AutomationLog.aggregate([
      { $match: { automationId: automation._id, customerId: { $in: objectIds } } },
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$customerId', doc: { $first: '$$ROOT' } } },
    ]),
    AutomationJob.find({
      automationId: automation._id,
      customerId: { $in: ids },
      status: 'queued',
    })
      .select('customerId runAt')
      .lean(),
  ]);

  const logByCustomer = new Map(logRows.map((r) => [String(r._id), r.doc]));
  const jobByCustomer = new Map(pendingJobs.map((j) => [String(j.customerId), j]));

  for (const id of ids) {
    const log = logByCustomer.get(id);
    const job = jobByCustomer.get(id);
    // Same filter as buildStageDefs, so index i means the same step on
    // both sides — waits and conditions are logged too, but they're the
    // gaps between dots, not dots.
    const doneActions = (log?.actions || []).filter((a) => STAGE_TYPES.has(a?.type));

    const stages = stageDefs.map((def, i) => {
      const run = doneActions[i];
      if (run) {
        return {
          ...def,
          status: RUN_STATUS_TO_STAGE[run.status] || 'done',
          at: run.completedAt || run.startedAt || null,
          // Lets the Recovery column open "what did we actually send" —
          // { logId } for send-email/send-whatsapp/send-facebook/send-sms
          // (fetch the full EmailLog/MessageLog), { code, discount } for
          // create-coupon. See executeBranch()'s run.detail assignment.
          detail: run.detail || null,
          // Why a failed/skipped stage didn't go out (e.g. "Customer has
          // no email on file", "This step has no coupon selected") — set
          // whenever executeBranch()'s catch block populates run.error.
          // A pre-flight failure like these never reaches a send call, so
          // there's no detail/logId to show alongside it — just the reason.
          error: run.error || '',
        };
      }
      // The next stage after everything already logged — "waiting" only
      // if a job is actually queued to run it; otherwise it just hasn't
      // been reached (the cart may not have hit this automation's
      // trigger threshold yet, or the whole thing is stalled).
      if (i === doneActions.length && job) {
        return { ...def, status: 'waiting', at: job.runAt, detail: null, error: '' };
      }
      return { ...def, status: 'upcoming', at: null, detail: null, error: '' };
    });

    byCustomerId.set(id, stages);
  }

  return { automationTitle: automation.title, automationId: String(automation._id), byCustomerId };
}
