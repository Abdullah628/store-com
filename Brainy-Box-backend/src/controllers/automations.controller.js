import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  Automation,
  AUTOMATION_TRIGGERS,
} from '../models/automation.model.js';
import { AutomationLog } from '../models/automationLog.model.js';
import { AutomationJob } from '../models/automationJob.model.js';
import { Customer } from '../models/customer.model.js';
import {
  triggerAutomations,
  audienceToMongoQuery,
  testRunAutomation,
} from '../services/automation.service.js';
import {
  listHolidays,
  listSupportedCountries,
} from '../services/holidays.service.js';
import { fetchAllOrders } from '../services/woo.service.js';
import { phoneKey } from '../utils/phone.js';
import { getAutomationTriggerEvents } from '../models/automation.model.js';

// Assemble a test-fire context for a chosen customer so every dynamic
// variable resolves to that customer's real data:
//   · order  → the customer's most recent WooCommerce order
//   · child  → the customer's oldest child
//   · extra  → { daysUntilEvent } from a date-trigger's lead time
// Each piece is best-effort: if the customer has no order / child, those
// variable groups simply stay empty (which is accurate for them).
async function buildTestContext(company, customer, automation) {
  const ctx = {};

  // Oldest child (matches the birthday cron's default child pick).
  const children = (customer.children || []).filter((c) => c?.name);
  if (children.length) {
    ctx.child = [...children].sort(
      (a, b) => new Date(a.dob || 0) - new Date(b.dob || 0),
    )[0];
  }

  // Most recent order for this customer (matched by phone).
  try {
    if (customer.phone) {
      const key = phoneKey(customer.phone);
      const orders = await fetchAllOrders({});
      const mine = (orders || []).filter(
        (o) => phoneKey(o.billing?.phone) === key,
      );
      if (mine.length) {
        mine.sort(
          (a, b) =>
            new Date(b.date_created || 0) - new Date(a.date_created || 0),
        );
        ctx.order = mine[0];
      }
    }
  } catch {
    /* WC fetch failed — leave order vars empty */
  }

  // Lead time for {{daysUntilEvent}} on date triggers.
  const events = getAutomationTriggerEvents(automation);
  if (events.includes('child_birthday') || events.includes('calendar_event')) {
    const trig = (automation.triggers || []).find(
      (t) => t.event === 'child_birthday' || t.event === 'calendar_event',
    );
    ctx.extra = {
      daysUntilEvent: Math.max(0, Number(trig?.params?.daysBefore) || 0),
    };
  }

  return ctx;
}

// Renamed to be honest about what it permits — managers can now build
// automations too. Owner/master keep their wider scope across the app.
const canManageAutomations = (role) =>
  ['master', 'owner', 'manager'].includes(role);
// Keep the old name as an alias so the rest of the file keeps compiling.
const isOwnerOrMaster = canManageAutomations;

export const listAutomations = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.query.event && req.query.event !== 'all') {
    // Match either the new triggers[] array or the legacy single trigger.
    q.$or = [
      { 'triggers.event': req.query.event },
      { 'trigger.event': req.query.event },
    ];
  }
  if (req.query.active === 'true') q.isActive = true;
  if (req.query.active === 'false') q.isActive = false;
  const items = await Automation.find(q)
    .sort({ updatedAt: -1 })
    .populate('createdBy', 'name email');
  res.json({
    count: items.length,
    items,
    triggers: AUTOMATION_TRIGGERS,
  });
});

export const getAutomation = asyncHandler(async (req, res) => {
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });
  res.json(a);
});

// Kept in sync with ACTION_TYPE_ENUM in models/automation.model.js — the
// model has no per-type validation of its own, so this is the ONLY place
// an unrecognised (or, for a new type, forgotten-here) action gets
// filtered out before save.
const ACTION_TYPES = [
  'send-email',
  'send-whatsapp',
  'send-facebook',
  'send-sms',
  'create-coupon',
  'wait',
  'condition',
  'multi-condition',
];
const COND_OPS = ['', 'eq', 'neq', 'gt', 'lt', 'contains', 'in'];

// Per-branch normalisation for the multi-condition switch. Each branch
// carries its own condition + actions sub-tree; structurally similar
// to a single condition's yesActions but tagged with a stable branchId
// + human label so the canvas can label its outputs.
function normaliseBranch(b) {
  return {
    branchId: typeof b?.branchId === 'string' ? b.branchId : '',
    label: typeof b?.label === 'string' ? b.label.trim().slice(0, 80) : '',
    conditionField: b?.conditionField || '',
    conditionOp: COND_OPS.includes(b?.conditionOp) ? b.conditionOp : '',
    conditionValue: b?.conditionValue || '',
    actions: Array.isArray(b?.actions)
      ? b.actions
          .filter((x) => ACTION_TYPES.includes(x.type))
          .map(normaliseAction)
      : [],
  };
}

// Recursively normalises an action tree. Handles yesActions/noActions on
// conditions so the visual builder can save deep branches in one go.
function normaliseAction(a) {
  const base = {
    type: a.type,
    nodeId: a.nodeId || '',
    templateId: a.templateId || null,
    couponTemplateId: a.couponTemplateId || null,
    inlineSubject: a.inlineSubject || '',
    inlineBody: a.inlineBody || '',
    messageBody: a.messageBody || '',
    recipientMode: a.recipientMode === 'fixed' ? 'fixed' : 'customer',
    overrideEmail: a.overrideEmail || '',
    overridePhone: a.overridePhone || '',
    senderId:
      a.type === 'send-email' && /^[a-f0-9]{24}$/i.test(String(a.senderId || ''))
        ? a.senderId
        : null,
    waitValue: Number(a.waitValue) || 0,
    waitUnit: ['minute', 'hour', 'day'].includes(a.waitUnit) ? a.waitUnit : 'hour',
    conditionField: a.conditionField || '',
    conditionOp: COND_OPS.includes(a.conditionOp) ? a.conditionOp : '',
    conditionValue: a.conditionValue || '',
    yesActions: [],
    noActions: [],
    branches: [],
  };
  if (a.type === 'condition') {
    base.yesActions = Array.isArray(a.yesActions)
      ? a.yesActions.filter((x) => ACTION_TYPES.includes(x.type)).map(normaliseAction)
      : [];
    base.noActions = Array.isArray(a.noActions)
      ? a.noActions.filter((x) => ACTION_TYPES.includes(x.type)).map(normaliseAction)
      : [];
  }
  if (a.type === 'multi-condition') {
    base.branches = Array.isArray(a.branches)
      ? a.branches.map(normaliseBranch)
      : [];
    // `noActions` is reused as the multi-condition's default / else
    // path so the schema stays flat (no extra `defaultActions` field).
    base.noActions = Array.isArray(a.noActions)
      ? a.noActions
          .filter((x) => ACTION_TYPES.includes(x.type))
          .map(normaliseAction)
      : [];
  }
  return base;
}

function normaliseTrigger(t) {
  return {
    event: t?.event,
    params: t?.params || {},
    nodeId: t?.nodeId || '',
  };
}

function normaliseBody(body) {
  // Multi-trigger — accept `triggers` array OR legacy single `trigger`.
  let triggers = [];
  if (Array.isArray(body.triggers) && body.triggers.length) {
    triggers = body.triggers.filter((t) => t?.event).map(normaliseTrigger);
  } else if (body.trigger?.event) {
    triggers = [normaliseTrigger(body.trigger)];
  }
  return {
    title: body.title?.trim() || '',
    description: body.description || '',
    triggers,
    // Keep legacy `trigger` field in sync with triggers[0] so old reads
    // still work during the migration window.
    trigger: triggers[0]
      ? { event: triggers[0].event, params: triggers[0].params }
      : undefined,
    audience: {
      segments: Array.isArray(body.audience?.segments) ? body.audience.segments : [],
      includeTags: Array.isArray(body.audience?.includeTags) ? body.audience.includeTags : [],
      excludeTags: Array.isArray(body.audience?.excludeTags) ? body.audience.excludeTags : [],
      minStarRating: Number(body.audience?.minStarRating) || 0,
      minLifetimeOrders: Number(body.audience?.minLifetimeOrders) || 0,
      includeBlocked: !!body.audience?.includeBlocked,
      includeDeleted: !!body.audience?.includeDeleted,
      // Child gender + age targeting.
      childGenders: Array.isArray(body.audience?.childGenders)
        ? body.audience.childGenders.filter((g) =>
            ['Male', 'Female', 'Other'].includes(g),
          )
        : [],
      childAgeMin:
        body.audience?.childAgeMin === '' || body.audience?.childAgeMin == null
          ? null
          : Math.max(0, Number(body.audience.childAgeMin) || 0),
      childAgeMax:
        body.audience?.childAgeMax === '' || body.audience?.childAgeMax == null
          ? null
          : Math.max(0, Number(body.audience.childAgeMax) || 0),
      childAgeUnit: body.audience?.childAgeUnit === 'year' ? 'year' : 'month',
    },
    audienceOverrides: {
      includeIds: Array.isArray(body.audienceOverrides?.includeIds)
        ? body.audienceOverrides.includeIds
            .filter((s) => typeof s === 'string' && s.length < 64)
            .slice(0, 5000)
        : [],
      excludeIds: Array.isArray(body.audienceOverrides?.excludeIds)
        ? body.audienceOverrides.excludeIds
            .filter((s) => typeof s === 'string' && s.length < 64)
            .slice(0, 5000)
        : [],
    },
    actions: Array.isArray(body.actions)
      ? body.actions.filter((a) => ACTION_TYPES.includes(a.type)).map(normaliseAction)
      : [],
    flowLayout:
      body.flowLayout && typeof body.flowLayout === 'object'
        ? body.flowLayout
        : {},
    isActive: body.isActive === true,
  };
}

export const createAutomation = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const data = normaliseBody(req.body || {});
  if (!data.title) {
    return res.status(400).json({ error: 'Title is required' });
  }
  if (!data.triggers.length) {
    return res.status(400).json({ error: 'At least one trigger is required' });
  }
  if (data.actions.length === 0) {
    return res.status(400).json({ error: 'At least one action is required' });
  }
  const a = await Automation.create({
    ...data,
    companyId: req.company._id,
    createdBy: req.user._id,
  });
  res.status(201).json(a);
});

export const updateAutomation = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });
  const data = normaliseBody(req.body || {});
  Object.assign(a, data);
  await a.save();
  res.json(a);
});

export const toggleAutomation = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });
  a.isActive = req.body?.isActive !== false;
  await a.save();
  res.json(a);
});

export const deleteAutomation = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const out = await Automation.findOneAndDelete({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!out) return res.status(404).json({ error: 'Automation not found' });
  res.json({ ok: true });
});

// Audience preview — return the matching customers (top N) so the operator
// knows who they're targeting before activating.
export const previewAudience = asyncHandler(async (req, res) => {
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });
  const overrides = a.audienceOverrides || { includeIds: [], excludeIds: [] };
  // Filter-matched customers MINUS the operator's excludes
  const q = audienceToMongoQuery(req.company._id, a.audience, overrides);
  const filterMatched = await Customer.find(q)
    .limit(500)
    .select('phone email firstName lastName segment starRating tags stats');
  // Plus the operator's manual includes (anyone they hand-picked)
  let includeMatched = [];
  if (overrides.includeIds?.length) {
    includeMatched = await Customer.find({
      companyId: req.company._id,
      _id: { $in: overrides.includeIds },
    }).select('phone email firstName lastName segment starRating tags stats');
  }
  const seen = new Set(filterMatched.map((c) => String(c._id)));
  const items = [
    ...filterMatched.map((c) => ({ ...c.toJSON(), source: 'filter' })),
    ...includeMatched
      .filter((c) => !seen.has(String(c._id)))
      .map((c) => ({ ...c.toJSON(), source: 'manual' })),
  ];
  res.json({
    total: items.length,
    items,
    overrides: {
      includeIds: overrides.includeIds || [],
      excludeIds: overrides.excludeIds || [],
    },
  });
});

// Run on demand for a single customer. Useful for testing without waiting
// for the real trigger to fire.
// Test fire for a single customer. Accepts an optional `automation`
// payload in the body — the builder uses this so a test fire always
// reflects the *currently edited* state (unsaved tweaks included), even
// for automations that aren't saved yet or are inactive. Audience gating
// is bypassed (the operator explicitly picked the recipient) and any
// `wait` steps are skipped so the operator sees the whole chain fire
// immediately.
export const testFire = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const customerId = req.body?.customerId;
  if (!customerId) {
    return res.status(400).json({ error: 'customerId is required' });
  }
  const customer = await Customer.findOne({
    _id: customerId,
    companyId: req.company._id,
  });
  if (!customer) return res.status(404).json({ error: 'Customer not found' });

  // Pick the automation: prefer the in-flight payload (from the visual
  // builder's current form), fall back to the saved doc when the caller
  // only sent an id (used by older client paths).
  let automationDoc = null;
  if (req.body?.automation && typeof req.body.automation === 'object') {
    const normalised = normaliseBody(req.body.automation);
    if (!normalised.triggers.length) {
      return res
        .status(400)
        .json({ error: 'Automation has no trigger configured' });
    }
    if (!normalised.actions.length) {
      return res
        .status(400)
        .json({ error: 'Automation has no steps to fire' });
    }
    // Build a transient (unsaved) Mongoose doc so runOne can read fields
    // by their normal accessors. Not persisted.
    automationDoc = new Automation({
      ...normalised,
      companyId: req.company._id,
    });
  } else if (req.params.id) {
    automationDoc = await Automation.findOne({
      _id: req.params.id,
      companyId: req.company._id,
    });
    if (!automationDoc) {
      return res.status(404).json({ error: 'Automation not found' });
    }
  } else {
    return res.status(400).json({
      error: 'Either an automation payload or :id is required',
    });
  }

  // Build a realistic context so EVERY dynamic variable resolves for the
  // selected customer — not just the customer-prefixed ones. We attach
  // the customer's most recent order (order vars) and their oldest child
  // (child vars), plus the trigger's lead time for {{daysUntilEvent}}.
  const ctx = await buildTestContext(req.company, customer, automationDoc);

  await testRunAutomation({
    automation: automationDoc,
    company: req.company,
    customer,
    ctx,
  });
  res.json({ ok: true, fired: 1 });
});

// Manual trigger across the entire audience (use sparingly — sends a real
// email to every matching customer).
export const fireForAudience = asyncHandler(async (req, res) => {
  if (!isOwnerOrMaster(req.user.role)) {
    return res.status(403).json({ error: 'Owner or master required' });
  }
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });
  const overrides = a.audienceOverrides || { includeIds: [], excludeIds: [] };
  const q = audienceToMongoQuery(req.company._id, a.audience, overrides);
  const filterMatched = await Customer.find(q);
  // Merge in hand-picked includes that aren't already in the filter set.
  let manual = [];
  if (overrides.includeIds?.length) {
    manual = await Customer.find({
      companyId: req.company._id,
      _id: { $in: overrides.includeIds },
    });
  }
  const seen = new Set(filterMatched.map((c) => String(c._id)));
  const customers = [
    ...filterMatched,
    ...manual.filter((c) => !seen.has(String(c._id))),
  ];
  const event = a.triggers?.[0]?.event || a.trigger?.event;
  if (!event) {
    return res.status(400).json({ error: 'Automation has no trigger configured' });
  }
  let fired = 0;
  for (const customer of customers) {
    try {
      const out = await triggerAutomations(event, {
        companyId: req.company._id,
        customer,
        triggeredBy: 'manual',
      });
      if (out.fired > 0) fired += 1;
    } catch {
      // logged inside triggerAutomations
    }
  }
  res.json({ ok: true, fired, audienceSize: customers.length });
});

// Holiday picker — proxies Nager.Date so the browser doesn't need CORS
// and we can cache one shared response per (country, year).
export const getHolidayCountries = asyncHandler(async (req, res) => {
  const items = await listSupportedCountries();
  res.json({ count: items.length, items });
});

export const getHolidays = asyncHandler(async (req, res) => {
  const country = req.query.country || 'BD';
  const year = req.query.year || new Date().getUTCFullYear();
  const items = await listHolidays(country, year);
  res.json({
    country,
    year: Number(year),
    count: items.length,
    items,
  });
});

// Per-automation analytics — counters, daily trend, recent logs.
export const getAnalytics = asyncHandler(async (req, res) => {
  const a = await Automation.findOne({
    _id: req.params.id,
    companyId: req.company._id,
  });
  if (!a) return res.status(404).json({ error: 'Automation not found' });

  const days = Math.min(
    Math.max(parseInt(req.query.days, 10) || 30, 7),
    180,
  );
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  // Daily counts via aggregation. Using $dateToString keeps the result
  // shape stable for the frontend chart (no timezone surprises).
  const trendRows = await AutomationLog.aggregate([
    {
      $match: {
        companyId: a.companyId,
        automationId: a._id,
        createdAt: { $gte: since },
      },
    },
    {
      $group: {
        _id: {
          date: {
            $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' },
          },
          status: '$status',
        },
        count: { $sum: 1 },
      },
    },
  ]);

  // Pivot into a date-keyed map of { runs, sent, failed, partial }.
  const byDate = new Map();
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setUTCDate(d.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    byDate.set(key, { date: key, runs: 0, success: 0, failed: 0, partial: 0, running: 0 });
  }
  for (const row of trendRows) {
    const slot = byDate.get(row._id.date);
    if (!slot) continue;
    slot.runs += row.count;
    if (slot[row._id.status] !== undefined) slot[row._id.status] += row.count;
  }
  const trend = Array.from(byDate.values());

  // Window totals from the same data, plus the audience size for context.
  const totals = trend.reduce(
    (acc, d) => ({
      runs: acc.runs + d.runs,
      success: acc.success + d.success,
      failed: acc.failed + d.failed,
      partial: acc.partial + d.partial,
      running: acc.running + d.running,
    }),
    { runs: 0, success: 0, failed: 0, partial: 0, running: 0 },
  );

  const audienceQuery = audienceToMongoQuery(req.company._id, a.audience);
  const audienceSize = await Customer.countDocuments(audienceQuery);

  const recent = await AutomationLog.find({
    companyId: req.company._id,
    automationId: a._id,
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('customerId', 'firstName lastName phone email');

  res.json({
    automation: {
      id: String(a._id),
      title: a.title,
      isActive: a.isActive,
      // Expose both the new triggers[] array and the legacy single trigger
      // so older frontend code keeps working during the transition.
      triggers: a.triggers?.length ? a.triggers : a.trigger?.event ? [a.trigger] : [],
      trigger: a.trigger,
      stats: a.stats,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    },
    audienceSize,
    days,
    trend,
    totals,
    recent,
  });
});

// Logs
export const listLogs = asyncHandler(async (req, res) => {
  const q = { companyId: req.company._id };
  if (req.params.id) q.automationId = req.params.id;
  if (req.query.status && req.query.status !== 'all') q.status = req.query.status;
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 500);
  const items = await AutomationLog.find(q)
    .sort({ createdAt: -1 })
    .limit(limit)
    .populate('automationId', 'title trigger')
    .populate('customerId', 'firstName lastName phone email');
  res.json({ count: items.length, items });
});

// Live state for the flow builder overlay. Returns a count of paused jobs
// keyed by the WAIT-action path that's holding them, plus running logs and
// today's terminal-status breakdown. The frontend polls this every few
// seconds while the builder is open.
//
// Path-key shape mirrors the engine: a top-level wait at actions[0] holds
// jobs whose nextActionPath = [1] — i.e. one step past the wait. We
// translate to the wait's OWN path (here: [0]) before returning so the UI
// can match directly against each node's `data.path`.
export const getLiveStats = asyncHandler(async (req, res) => {
  const automationId = req.params.id;
  const companyId = req.company._id;

  // Confirm the automation belongs to this tenant before exposing counts.
  const automation = await Automation.findOne({ _id: automationId, companyId })
    .select('_id')
    .lean();
  if (!automation) {
    return res.status(404).json({ error: 'Automation not found' });
  }

  // Paused jobs — break down by which wait is holding them.
  const queuedJobs = await AutomationJob.find({
    automationId,
    status: 'queued',
  })
    .select('nextActionPath nextActionIndex runAt')
    .lean();

  let nextRunAt = null;
  const byWaitPath = {};
  for (const job of queuedJobs) {
    // Path stored on the job points to the NEXT step to run. Subtract 1
    // from the last segment to get the wait that paused it. Legacy jobs
    // (no nextActionPath) use the flat nextActionIndex.
    let path = job.nextActionPath;
    if (!Array.isArray(path) || path.length === 0) {
      path = [job.nextActionIndex ?? 0];
    }
    const last = path.length - 1;
    const lastIdx = path[last] || 0;
    // A wait can only have paused at the PRIOR index. When the next step is
    // index 0 there is no preceding action at this level (the wait can't live
    // at index -1) — this happens for legacy nextActionIndex=0 jobs. Don't
    // clamp to [0] and falsely credit the node at index 0; skip attribution.
    if (lastIdx >= 1) {
      const waitPath = [...path];
      waitPath[last] = lastIdx - 1;
      const key = JSON.stringify(waitPath);
      byWaitPath[key] = (byWaitPath[key] || 0) + 1;
    }
    if (job.runAt && (!nextRunAt || job.runAt < nextRunAt)) {
      nextRunAt = job.runAt;
    }
  }

  // In-flight runs — typically near zero except during active execution.
  const runningCount = await AutomationLog.countDocuments({
    automationId,
    companyId,
    status: 'running',
  });

  // Today's terminal totals — fuels the "X sent today" header strip.
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const todayRows = await AutomationLog.aggregate([
    {
      $match: {
        automationId: automation._id,
        companyId,
        createdAt: { $gte: todayStart },
      },
    },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const today = { success: 0, failed: 0, partial: 0, skipped: 0, running: 0 };
  for (const r of todayRows) {
    if (today[r._id] !== undefined) today[r._id] = r.count;
  }

  res.json({
    queuedJobs: queuedJobs.length,
    runningCount,
    nextRunAt,
    byWaitPath,
    today,
    generatedAt: new Date().toISOString(),
  });
});
