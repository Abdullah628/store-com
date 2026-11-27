import mongoose from 'mongoose';

// Per-company automation. Mirrors OMD / GoHighLevel: ONE or more triggers
// (OR semantics — any fires the automation), an audience filter, and an
// ordered tree of actions where `condition` actions can branch into
// `yesActions` and `noActions` sub-flows that rejoin the main chain.

export const AUTOMATION_TRIGGERS = [
  { event: 'order_placed', label: 'New order placed' },
  { event: 'order_completed', label: 'Order completed (delivered)' },
  { event: 'order_cancelled', label: 'Order cancelled' },
  { event: 'order_shipped', label: 'Order shipped (Pathao consignment created)' },
  { event: 'order_delivered', label: 'Order delivered (Pathao status)' },
  { event: 'review_request_due', label: 'Review request due (N days after delivery)' },
  { event: 'customer_segment_upgraded', label: 'Customer reached a new segment' },
  { event: 'customer_tagged', label: 'Customer tagged' },
  { event: 'customer_inactive', label: 'Customer inactive for N days' },
  { event: 'customer_milestone', label: 'Customer hit an orders milestone' },
  { event: 'child_birthday', label: "Child's birthday today" },
  { event: 'calendar_event', label: 'Calendar event (holiday / custom date)' },
  { event: 'recurring_date', label: 'Recurring date (every month / every year)' },
  { event: 'lead_captured', label: 'Lead captured (shop discount popup)' },
  { event: 'cart_abandoned', label: 'Cart abandoned (N hours inactive)' },
  { event: 'manual', label: 'Manual (fire from the list)' },
];

const TRIGGER_EVENT_ENUM = AUTOMATION_TRIGGERS.map((t) => t.event);
const ACTION_TYPE_ENUM = [
  'send-email',
  'send-whatsapp',
  'send-facebook',
  'send-sms',
  // Issues a coupon code for the customer the automation is running for —
  // see couponTemplateId below + automation.service.js's
  // executeCreateCoupon(). Populates {{couponCode}}/{{discount}} for any
  // send-* action later in the SAME chain.
  'create-coupon',
  'wait',
  'condition',
  // N-branch switch — each branch carries its own condition
  // (conditionField / conditionOp / conditionValue) + an actions
  // sub-tree. First branch whose condition matches runs its actions;
  // when none match, `noActions` is the default / "else" path.
  // Lets operators do age-range branching (0-6mo, 6-12mo, 1-3yr, etc.)
  // without nesting condition nodes three levels deep.
  'multi-condition',
];

// Mongoose can't infer recursion in schemas, so we declare the action shape
// with `yesActions` / `noActions` as Mixed and validate sub-trees manually
// in the controller's normaliseBody before persisting. Each action carries
// a stable client id used by the visual builder to remember node positions
// across reloads.
const actionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ACTION_TYPE_ENUM, required: true },
    // Stable id used by the visual layout to key node positions. Generated
    // by the client; falls back to _id on legacy rows.
    nodeId: { type: String, default: '' },
    // send-email / send-whatsapp / send-facebook / send-sms
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailTemplate',
      default: null,
    },
    inlineSubject: { type: String, default: '' },
    inlineBody: { type: String, default: '' }, // HTML for email
    messageBody: { type: String, default: '' }, // plain text for whatsapp/fb/sms
    // Recipient targeting for send-email / send-whatsapp / send-sms.
    // 'customer' (default) sends to whoever triggered the automation
    // (customer.email / customer.phone) — unchanged behavior. 'fixed'
    // sends to an operator-specified address/number instead — e.g.
    // "notify admin@store.com on every new order", independent of which
    // customer placed it. overrideEmail is used by send-email;
    // overridePhone by send-whatsapp/send-sms. Not applicable to
    // send-facebook — Messenger addresses by PSID, not something an
    // operator can type in, so that action always targets the customer.
    recipientMode: {
      type: String,
      enum: ['customer', 'fixed'],
      default: 'customer',
    },
    overrideEmail: { type: String, default: '' },
    overridePhone: { type: String, default: '' },
    // send-email — which extra sender (Email → Settings) this step sends
    // from. null, or a sender that has since been deleted, sends from the
    // store's main email.
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EmailSender',
      default: null,
    },
    // create-coupon — the merchant-created coupon this action issues from.
    // 'unique' popupCodeMode → a fresh single-customer clone is minted (or
    // an existing still-active one for this customer is reused, so running
    // this action twice for the same customer never issues two different
    // codes); 'shared' → every customer gets the same code, straight off
    // this template. Behavior is entirely driven by the coupon's own
    // settings — see coupon.service.js's resolveCouponForLead().
    couponTemplateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      default: null,
    },
    // wait
    waitValue: { type: Number, default: 0, min: 0 },
    waitUnit: {
      type: String,
      enum: ['minute', 'hour', 'day'],
      default: 'hour',
    },
    // condition
    conditionField: { type: String, default: '' },
    conditionOp: {
      type: String,
      enum: ['', 'eq', 'neq', 'gt', 'lt', 'contains', 'in'],
      default: '',
    },
    conditionValue: { type: String, default: '' },
    // Nested branches for condition actions. Mixed because Mongoose
    // sub-schemas can't recurse cleanly — normalisation is done in the
    // controller before save.
    yesActions: { type: mongoose.Schema.Types.Mixed, default: [] },
    noActions: { type: mongoose.Schema.Types.Mixed, default: [] },
    // multi-condition: array of `{ branchId, label, conditionField,
    // conditionOp, conditionValue, actions }`. Branches are evaluated
    // top-to-bottom; the first whose condition is true runs its
    // `actions`. When NONE match, the action's own `noActions` runs
    // (reused as the default / "else" path). Same Mixed escape hatch
    // as yes/noActions — sub-trees are normalised in the controller.
    branches: { type: mongoose.Schema.Types.Mixed, default: [] },
  },
  { _id: true },
);

const audienceSchema = new mongoose.Schema(
  {
    segments: { type: [String], default: [] },
    includeTags: { type: [String], default: [] },
    excludeTags: { type: [String], default: [] },
    minStarRating: { type: Number, default: 0, min: 0, max: 5 },
    minLifetimeOrders: { type: Number, default: 0, min: 0 },
    includeBlocked: { type: Boolean, default: false },
    includeDeleted: { type: Boolean, default: false },
    // Child-based targeting. A customer matches when they have at least
    // ONE child satisfying every set child filter (gender AND age range
    // apply to the same child via $elemMatch). Empty = no constraint.
    childGenders: { type: [String], default: [] }, // 'Male' | 'Female' | 'Other'
    childAgeMin: { type: Number, default: null, min: 0 },
    childAgeMax: { type: Number, default: null, min: 0 },
    childAgeUnit: { type: String, enum: ['month', 'year'], default: 'month' },
  },
  { _id: false },
);

const triggerSchema = new mongoose.Schema(
  {
    event: { type: String, enum: TRIGGER_EVENT_ENUM, required: true },
    params: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Stable client id for visual layout positioning.
    nodeId: { type: String, default: '' },
  },
  { _id: true },
);

const automationSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    // Multi-trigger — any of these firing runs the automation (OR).
    triggers: { type: [triggerSchema], default: [] },
    // Legacy single-trigger field kept for backwards compat with old docs.
    // New writes always populate `triggers` instead. The engine reads
    // `triggers` first and falls back to wrapping `trigger` in an array.
    trigger: {
      event: { type: String, enum: TRIGGER_EVENT_ENUM },
      params: { type: mongoose.Schema.Types.Mixed, default: {} },
    },
    audience: { type: audienceSchema, default: () => ({}) },
    // Manual overrides on top of the audience filter. `excludeIds` are
    // customers that match the filter but the operator wants to skip;
    // `includeIds` are customers that don't match the filter but should
    // still be fired for. Both are Customer._id strings (kept as strings
    // for simpler client round-trip).
    audienceOverrides: {
      includeIds: { type: [String], default: [] },
      excludeIds: { type: [String], default: [] },
    },
    actions: { type: [actionSchema], default: [] },
    // Visual builder positions — { 'nodeId': { x, y }, ... }. Optional; when
    // missing the builder runs auto-layout.
    flowLayout: { type: mongoose.Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: false, index: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    stats: {
      runs: { type: Number, default: 0 },
      sent: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
      lastRunAt: { type: Date, default: null },
    },
  },
  { timestamps: true },
);

// Two indexes — one for legacy trigger.event queries (still hit during
// migration), one for the new triggers.event array queries.
automationSchema.index({ companyId: 1, 'trigger.event': 1, isActive: 1 });
automationSchema.index({ companyId: 1, 'triggers.event': 1, isActive: 1 });

automationSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  // Always expose `triggers` to the client. Old docs with just `trigger`
  // get wrapped so the builder sees a uniform shape.
  if (!Array.isArray(o.triggers) || o.triggers.length === 0) {
    o.triggers = o.trigger?.event ? [o.trigger] : [];
  }
  return o;
};

// Helper used by the trigger dispatcher and crons to normalise the shape.
export function getAutomationTriggerEvents(automation) {
  if (Array.isArray(automation?.triggers) && automation.triggers.length) {
    return automation.triggers.map((t) => t.event).filter(Boolean);
  }
  if (automation?.trigger?.event) return [automation.trigger.event];
  return [];
}

// Helper to find the trigger object for an incoming event so the engine
// can read its params (e.g. daysAfter on review_request_due).
export function getTriggerForEvent(automation, event) {
  const arr = Array.isArray(automation?.triggers) && automation.triggers.length
    ? automation.triggers
    : automation?.trigger?.event
      ? [automation.trigger]
      : [];
  return arr.find((t) => t.event === event) || null;
}

export const Automation = mongoose.model('Automation', automationSchema);
