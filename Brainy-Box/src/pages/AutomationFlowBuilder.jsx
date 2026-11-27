import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Handle,
  Position,
  BaseEdge,
  getBezierPath,
  applyNodeChanges,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Zap,
  Mail,
  Clock,
  Plus,
  Save,
  Trash2,
  X,
  ChevronUp,
  ChevronDown,
  Search,
  Sparkles,
  Users as UsersIcon,
  MessageCircle,
  Facebook,
  GitBranch,
  PencilLine,
  Ellipsis,
  RefreshCw,
  Play,
  Send,
  Calendar as CalendarIcon,
  Settings,
  Info,
  Check,
  ChevronsUpDown,
  Eye,
  EyeOff,
  MessageSquare,
  AtSign,
  Phone,
  BadgePercent,
} from 'lucide-react';
import clsx from 'clsx';
import {
  fetchAutomations,
  fetchAutomation,
  createAutomation,
  updateAutomation,
  fetchEmailTemplates,
  createEmailTemplate,
  updateEmailTemplate,
  testSendEmailTemplate,
  previewAutomationAudience,
  testFireAutomation,
  testFireDraftAutomation,
  fireAutomationForAll,
  fetchCustomers,
  fetchCustomerSettings,
  fetchAutomationLiveStats,
  fetchCoupons,
  fetchEmailSenders,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import HolidayPicker from '../components/HolidayPicker.jsx';
import TagSelect from '../components/TagSelect.jsx';
import VariableReference from '../components/TemplateVariableReference.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';

// Built-in auto-applied tags. Combined with the company's customTags from
// settings to populate the audience-filter dropdowns.
const COMMON_TAGS = [
  { value: 'vip', label: 'vip', description: 'Top spender / platinum' },
  { value: 'repeat', label: 'repeat', description: '2+ completed orders' },
  { value: 'new', label: 'new', description: 'First-time customer' },
  { value: 'at_risk', label: 'at_risk', description: 'No order in 90 days' },
  { value: 'high_cancel', label: 'high_cancel', description: 'Cancel rate ≥ 30%' },
  { value: 'fraud', label: 'fraud', description: 'Manual fraud flag' },
  { value: 'high_value', label: 'high_value', description: 'AOV in top quartile' },
];
const SEGMENT_OPTIONS = [
  { value: 'bronze', label: 'Bronze', description: 'Default segment' },
  { value: 'silver', label: 'Silver', description: 'Spend tier 1' },
  { value: 'gold', label: 'Gold', description: 'Spend tier 2' },
  { value: 'platinum', label: 'Platinum', description: 'Top tier / VIP' },
];
const SEGMENTS = ['bronze', 'silver', 'gold', 'platinum'];

// Layout constants
const NODE_W = 280;
const STEP_GAP = 150;
const TRIGGER_GAP_X = 36;
const BRANCH_X_OFFSET = 200;
const PLUS_SIZE = 36;
const END_W = 90;
// Horizontal "column" width used to position branches. With NODE_W=280 this
// gives a comfortable 120px gutter between sibling columns. Branch offsets
// scale with subtree width so deeply nested conditions don't overlap.
const COL_WIDTH = NODE_W + 120;

// Returns how many columns this chain needs horizontally. A linear chain
// needs 1; a condition expands its row to (yes_span + no_span) columns.
function getChainSpan(actions) {
  let span = 1;
  for (const a of actions || []) {
    if (a?.type === 'condition') {
      const y = getChainSpan(a.yesActions);
      const n = getChainSpan(a.noActions);
      span = Math.max(span, y + n);
    } else if (a?.type === 'multi-condition') {
      // Width = sum of every branch's subtree span + the default
      // (noActions) span. Lets N-branch switches lay out cleanly
      // without colliding with siblings.
      const branchSpans = (a.branches || []).map((b) =>
        getChainSpan(b?.actions),
      );
      const defSpan = getChainSpan(a.noActions);
      const total =
        branchSpans.reduce((s, w) => s + w, 0) + defSpan;
      span = Math.max(span, total || 1);
    }
  }
  return span;
}

// Tailwind JIT needs static class names — precompute per accent.
const ACCENTS = {
  sky: {
    border: 'border-sky-300 dark:border-sky-700/50',
    text: 'text-sky-600 dark:text-sky-400',
    iconBg: 'bg-gradient-to-br from-sky-500 to-indigo-600',
    picker:
      'border-sky-200 hover:border-sky-400 hover:bg-sky-50 text-sky-600 dark:hover:bg-sky-950/30',
  },
  emerald: {
    border: 'border-emerald-300 dark:border-emerald-700/50',
    text: 'text-emerald-600 dark:text-emerald-400',
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600',
    picker:
      'border-emerald-200 hover:border-emerald-400 hover:bg-emerald-50 text-emerald-600 dark:hover:bg-emerald-950/30',
  },
  blue: {
    border: 'border-blue-300 dark:border-blue-700/50',
    text: 'text-blue-600 dark:text-blue-400',
    iconBg: 'bg-gradient-to-br from-blue-500 to-cyan-600',
    picker:
      'border-blue-200 hover:border-blue-400 hover:bg-blue-50 text-blue-600 dark:hover:bg-blue-950/30',
  },
  amber: {
    border: 'border-amber-300 dark:border-amber-700/50',
    text: 'text-amber-600 dark:text-amber-400',
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-500',
    picker:
      'border-amber-200 hover:border-amber-400 hover:bg-amber-50 text-amber-600 dark:hover:bg-amber-950/30',
  },
  violet: {
    border: 'border-violet-300 dark:border-violet-700/50',
    text: 'text-violet-600 dark:text-violet-400',
    iconBg: 'bg-gradient-to-br from-violet-500 to-fuchsia-600',
    picker:
      'border-violet-200 hover:border-violet-400 hover:bg-violet-50 text-violet-600 dark:hover:bg-violet-950/30',
  },
  teal: {
    border: 'border-teal-300 dark:border-teal-700/50',
    text: 'text-teal-600 dark:text-teal-400',
    iconBg: 'bg-gradient-to-br from-teal-500 to-cyan-600',
    picker:
      'border-teal-200 hover:border-teal-400 hover:bg-teal-50 text-teal-600 dark:hover:bg-teal-950/30',
  },
  rose: {
    border: 'border-rose-300 dark:border-rose-700/50',
    text: 'text-rose-600 dark:text-rose-400',
    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600',
    picker:
      'border-rose-200 hover:border-rose-400 hover:bg-rose-50 text-rose-600 dark:hover:bg-rose-950/30',
  },
};

// One-line description per condition field. Surfaced via the `i` icon
// tooltip next to the Field select so the operator knows what each
// option actually checks. Also drives the per-option `title` so
// hovering an item inside the dropdown shows its hint without leaving
// the menu.
const FIELD_HELP = {
  'child.ageMonths':
    'Baby\'s age in completed months. Uses the trigger\'s child if available, otherwise the customer\'s oldest child on file.',
  'child.ageYears':
    'Baby\'s age in completed years (whole years only — a 23-month-old is 1).',
  'child.gender':
    'Baby\'s gender as recorded on the customer profile (Male / Female / Other).',
  'child.count':
    'How many children are on the customer\'s profile.',
  'customer.segment':
    'Loyalty tier — bronze, silver, gold, platinum, or new (first-time buyer).',
  'customer.starRating':
    'Stars 1–5 the operator gave this customer (quality / trust rating).',
  'customer.totalOrders':
    'Lifetime order count for this customer (all statuses).',
  'customer.completedOrders':
    'Lifetime count of orders that reached the "completed" status.',
  'customer.totalSpent':
    'Lifetime ৳ revenue from this customer (sum of completed-order totals).',
  'customer.cancelRate':
    'Fraction of this customer\'s orders that were cancelled (0–1 — e.g. 0.3 = 30%).',
  'order.total':
    'The order\'s grand total in ৳.',
  'order.status':
    'WooCommerce order status — pending / processing / completed / cancelled / refunded / on-hold / failed.',
};

// String fields where >/< don't make sense — restrict operator choices
// so the operator can't pick "Gender > 12" and silently get nothing.
// Numeric fields keep the comparators; everything not listed here
// falls back to the full op list.
const NUMERIC_FIELDS = new Set([
  'child.ageMonths',
  'child.ageYears',
  'child.count',
  'customer.starRating',
  'customer.totalOrders',
  'customer.completedOrders',
  'customer.totalSpent',
  'customer.cancelRate',
  'order.total',
]);

// Operator descriptions for the `i` tooltip next to the Op select.
const OP_HELP = {
  eq: 'Equals — left side exactly matches the value.',
  neq: 'Not equals — left side is anything OTHER than the value.',
  gt: 'Greater than — numeric > value (only useful for numeric fields).',
  lt: 'Less than — numeric < value (only useful for numeric fields).',
  contains:
    'Contains — text-only. Case-insensitive substring match (e.g. "pend" matches "pending").',
  in: 'In list — value is a comma-separated list, the left side must equal one of them.',
};

// Enum value sets so gender / segment / status get a dropdown instead
// of a free-text input — prevents typos like "Mael" or "compleated".
const ENUM_VALUE_OPTIONS = {
  'child.gender': ['Male', 'Female', 'Other'],
  'customer.segment': ['new', 'bronze', 'silver', 'gold', 'platinum'],
  'order.status': [
    'pending',
    'processing',
    'on-hold',
    'completed',
    'cancelled',
    'refunded',
    'failed',
  ],
};

// The operator set a field supports, mirroring the <option> lists rendered
// in both the single-condition and multi-condition branch editors: numeric
// fields allow >/< ; everything else allows `contains`. `in` + eq/neq are
// always allowed. Used to reset a now-invalid operator when the field changes.
function allowedOps(fld) {
  return [
    'eq',
    'neq',
    ...(NUMERIC_FIELDS.has(fld) ? ['gt', 'lt'] : ['contains']),
    'in',
  ];
}

// Build the patch for a condition/branch when its FIELD changes. Resets the
// operator if it's no longer valid for the new field type (e.g. switching from
// a numeric field with `gt` selected to an enum field that has no `gt`), and
// clears a value that no longer fits an enum field — otherwise the saved
// automation keeps a nonsensical comparison like `child.gender gt ""` that the
// backend silently never matches.
// Compact one-line summary of a branch's real condition, shown on the
// canvas under the branch's name.
//
// The pill itself is free text the operator types, so a branch called
// "Under 6 months" can quietly hold `= 6` — which matches ONLY
// six-month-olds, not everyone younger. Printing the actual rule beside
// the name makes that disagreement visible instead of silent.
const CONDITION_FIELD_SHORT = {
  'child.ageMonths': 'age (mo)',
  'child.ageYears': 'age (yr)',
  'child.gender': 'gender',
  'child.name': 'child name',
  'child.count': 'children',
  'customer.segment': 'segment',
  'customer.stars': 'stars',
  'customer.totalOrders': 'orders',
  'customer.totalSpent': 'spent',
  'customer.cancelRate': 'cancel rate',
  'order.total': 'order total',
  'order.status': 'order status',
};
const CONDITION_OP_SHORT = {
  eq: '=', neq: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤',
  contains: 'contains', in: 'in',
};

// Human-readable pill text generated FROM the condition, so the canvas
// can never disagree with the rule that runs. Age gets natural phrasing
// ("Only 6 months", "Under 6 months"); everything else falls back to the
// compact form.
const UNIT_LABEL = { 'child.ageMonths': 'month', 'child.ageYears': 'year' };

export function branchAutoLabel(branch) {
  const f = branch?.conditionField;
  if (!f) return 'Any';
  const op = branch.conditionOp || 'eq';
  const raw = branch.conditionValue;
  if (raw === '' || raw === undefined || raw === null) return 'Not set';

  const unit = UNIT_LABEL[f];
  if (unit) {
    const n = Number(raw);
    if (!Number.isFinite(n)) return describeBranchCondition(branch);
    const u = `${n} ${unit}${n === 1 ? '' : 's'}`;
    switch (op) {
      case 'eq': return `Only ${u}`;
      case 'neq': return `Not ${u}`;
      case 'lt': return `Under ${u}`;
      case 'lte': return `${u} or less`;
      case 'gt': return `Over ${u}`;
      case 'gte': return `${u} or more`;
      default: return u;
    }
  }

  if (f === 'child.gender') {
    const g = String(raw).toLowerCase();
    const noun = g === 'female' ? 'Girls' : g === 'male' ? 'Boys' : String(raw);
    return op === 'neq' ? `Not ${noun.toLowerCase()}` : noun;
  }

  return describeBranchCondition(branch);
}

export function describeBranchCondition(branch) {
  const f = branch?.conditionField;
  if (!f) return 'always';
  const field = CONDITION_FIELD_SHORT[f] || f.split('.').pop();
  const op = CONDITION_OP_SHORT[branch.conditionOp] || branch.conditionOp || '=';
  const val = branch.conditionValue;
  if (val === '' || val === undefined || val === null) return `${field} ${op} ?`;
  return `${field} ${op} ${val}`;
}

function conditionFieldChangePatch(newField, prevOp, prevValue) {
  return {
    conditionField: newField,
    conditionOp: allowedOps(newField).includes(prevOp) ? prevOp : 'eq',
    conditionValue: ENUM_VALUE_OPTIONS[newField] ? '' : prevValue,
  };
}

// Small `i` button rendered inline next to a label. Holds the full
// help text in a native `title` (browser tooltip) so it's visible on
// hover without any extra popover machinery. Keeps the editor tidy
// without committing to a third-party tooltip library.
function InfoIcon({ help }) {
  if (!help) return null;
  return (
    <button
      type="button"
      tabIndex={-1}
      title={help}
      onClick={(e) => e.preventDefault()}
      className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
      aria-label="What does this mean?"
    >
      <Info size={11} />
    </button>
  );
}

// Builds a multi-line summary of every key in `dict` for an aggregate
// `i` tooltip — e.g. one icon next to "Field" that shows what each
// option means at a glance, without forcing the operator to hover each
// dropdown row.
function summariseHelp(dict) {
  return Object.entries(dict)
    .map(([k, v]) => `• ${k} — ${v}`)
    .join('\n');
}

// Variables the backend's `buildTemplateVars()` exposes to every
// template render (services/automation.service.js). Grouped by source
// Catalogue moved to ../components/TemplateVariableReference.jsx so
// the Email page (template editor + Compose) can share the same list.
// Import path is at the top of this file.

const ACTION_META = {
  'send-email': {
    label: 'Send email',
    accent: 'sky',
    icon: Mail,
    description: 'Send a templated or inline email',
  },
  'send-whatsapp': {
    label: 'Send WhatsApp',
    accent: 'emerald',
    icon: MessageCircle,
    description: 'Send a WhatsApp message',
  },
  'send-facebook': {
    label: 'Send Facebook',
    accent: 'blue',
    icon: Facebook,
    description: 'Send a Messenger message',
  },
  'send-sms': {
    label: 'Send SMS',
    accent: 'teal',
    icon: MessageSquare,
    description: 'Send a text message',
  },
  'create-coupon': {
    label: 'Create coupon',
    accent: 'rose',
    icon: BadgePercent,
    description: 'Issue a coupon code for this customer — populates {{couponCode}} / {{discount}}',
  },
  wait: {
    label: 'Wait',
    accent: 'amber',
    icon: Clock,
    description: 'Pause before the next step',
  },
  condition: {
    label: 'If / else condition',
    accent: 'violet',
    icon: GitBranch,
    description: 'Two branches — yes goes one way, no goes the other',
  },
  'multi-condition': {
    label: 'Multi-branch switch',
    accent: 'violet',
    icon: GitBranch,
    description:
      'N branches — first matching condition runs (e.g. age ranges)',
  },
};

// Generate a stable client-side id used to key visual layout positions.
function makeNodeId() {
  return `n_${Math.random().toString(36).slice(2, 10)}`;
}

function blankAutomation() {
  return {
    title: '',
    description: '',
    triggers: [{ event: 'order_placed', params: {}, nodeId: makeNodeId() }],
    audience: {
      segments: [],
      includeTags: [],
      excludeTags: [],
      minStarRating: 0,
      minLifetimeOrders: 0,
      includeBlocked: false,
      includeDeleted: false,
      childGenders: [],
      childAgeMin: '',
      childAgeMax: '',
      childAgeUnit: 'month',
    },
    // Manual audience tweaks layered on top of the filter — hand-picked
    // customers to add or remove from this automation's target list.
    audienceOverrides: {
      includeIds: [],
      excludeIds: [],
    },
    actions: [],
    flowLayout: {},
    isActive: false,
  };
}

function newAction(type) {
  const base = { nodeId: makeNodeId() };
  switch (type) {
    case 'wait':
      return { ...base, type: 'wait', waitValue: 1, waitUnit: 'hour' };
    case 'send-whatsapp':
      return { ...base, type: 'send-whatsapp', templateId: '', messageBody: '' };
    case 'send-facebook':
      return { ...base, type: 'send-facebook', templateId: '', messageBody: '' };
    case 'send-sms':
      return { ...base, type: 'send-sms', templateId: '', messageBody: '' };
    case 'create-coupon':
      return { ...base, type: 'create-coupon', couponTemplateId: '' };
    case 'condition':
      return {
        ...base,
        type: 'condition',
        conditionField: 'customer.segment',
        conditionOp: 'eq',
        conditionValue: 'gold',
        yesActions: [],
        noActions: [],
      };
    case 'multi-condition':
      return {
        ...base,
        type: 'multi-condition',
        // Pre-seed two age-range branches so the operator has a head
        // start. Easy to delete / rename / add more.
        branches: [
          {
            branchId: makeNodeId(),
            label: 'Under 6 months',
            conditionField: 'child.ageMonths',
            conditionOp: 'lt',
            conditionValue: '6',
            actions: [],
          },
          {
            branchId: makeNodeId(),
            label: '6 – 12 months',
            conditionField: 'child.ageMonths',
            conditionOp: 'lt',
            conditionValue: '12',
            actions: [],
          },
        ],
        // Reused as the multi-condition's "else / default" branch so
        // the schema stays flat and parallel to the existing condition
        // type. Renamed in the editor as "Default" for clarity.
        noActions: [],
      };
    case 'send-email':
    default:
      return {
        ...base,
        type: 'send-email',
        templateId: '',
        inlineSubject: '',
        inlineBody: '',
      };
  }
}

// Ensure every trigger / action in a loaded automation has a stable nodeId.
// Older docs predate the field — generate one in-place so layout works.
function ensureNodeIds(form) {
  const next = { ...form };
  next.triggers = (next.triggers || []).map((t) => ({
    ...t,
    nodeId: t.nodeId || makeNodeId(),
  }));
  const walk = (actions) =>
    (actions || []).map((a) => {
      const fresh = { ...a, nodeId: a.nodeId || makeNodeId() };
      if (a.type === 'condition') {
        fresh.yesActions = walk(a.yesActions);
        fresh.noActions = walk(a.noActions);
      }
      if (a.type === 'multi-condition') {
        fresh.branches = (a.branches || []).map((b) => ({
          ...b,
          branchId: b.branchId || makeNodeId(),
          actions: walk(b.actions),
        }));
        fresh.noActions = walk(a.noActions);
      }
      return fresh;
    });
  next.actions = walk(next.actions);
  return next;
}

const hiddenHandle = { opacity: 0, pointerEvents: 'none' };

// ─── Nodes ────────────────────────────────────────────────────────────────

function TriggerNode({ data }) {
  const triggerLabel =
    data.triggers.find((t) => t.event === data.event)?.label || data.event;
  return (
    <>
      <div className="relative w-[280px] cursor-pointer rounded-2xl border border-emerald-300 bg-white px-5 py-4 shadow-lg transition hover:shadow-xl dark:border-emerald-700/50 dark:bg-slate-900">
        <button
          type="button"
          data-stop-node-click
          onClick={(e) => {
            e.stopPropagation();
            data.onToggleMenu();
          }}
          className="nodrag absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <Ellipsis size={16} />
        </button>
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow">
            <Sparkles size={18} />
          </span>
          <div className="min-w-0 pr-7">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Trigger {data.index != null ? `· ${data.index + 1}` : ''}
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-white">
              {triggerLabel}
            </div>
            {data.summary && (
              <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary}
              </div>
            )}
          </div>
        </div>
        {data.menuOpen && (
          <div
            data-stop-node-click
            className="nodrag absolute right-2 top-12 z-30 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              data-stop-node-click
              onClick={(e) => {
                e.stopPropagation();
                data.onEdit();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/60"
            >
              <PencilLine size={13} /> Update
            </button>
            {data.canDelete && (
              <button
                data-stop-node-click
                onClick={(e) => {
                  e.stopPropagation();
                  data.onDelete();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                <Trash2 size={13} /> Delete trigger
              </button>
            )}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} style={hiddenHandle} />
    </>
  );
}

function AddTriggerNode({ data }) {
  return (
    <>
      <div
        data-stop-node-click
        className="flex w-[260px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 px-5 py-3.5 shadow-sm transition hover:border-emerald-500 hover:bg-emerald-50 dark:border-emerald-700/50 dark:bg-slate-900"
        onClick={(e) => {
          e.stopPropagation();
          data.onAdd();
        }}
      >
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-emerald-600 shadow dark:bg-slate-800">
          <Plus size={18} />
        </span>
        <div>
          <div className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            Add New Trigger
          </div>
          <div className="text-[11px] text-slate-500">Another entry point</div>
        </div>
      </div>
      <Handle type="source" position={Position.Bottom} style={hiddenHandle} />
    </>
  );
}

function ActionNode({ data }) {
  const meta = ACTION_META[data.action.type] || ACTION_META['send-email'];
  const Icon = meta.icon;
  const accent = ACCENTS[meta.accent];
  // Live count of queued AutomationJobs paused at this wait. Only ever
  // non-zero for wait actions — other action types don't pause the engine.
  const liveCount = data.liveCount || 0;
  return (
    <>
      <Handle type="target" position={Position.Top} style={hiddenHandle} />
      <div
        className={clsx(
          'relative w-[280px] cursor-pointer rounded-2xl border bg-white px-5 py-4 shadow-lg transition hover:shadow-xl dark:bg-slate-900',
          accent.border,
          liveCount > 0 && 'ring-2 ring-amber-300/70 ring-offset-2 ring-offset-white dark:ring-offset-slate-950',
        )}
      >
        {liveCount > 0 && (
          <div
            title={`${liveCount} customer${liveCount === 1 ? '' : 's'} currently waiting at this step. The engine will resume them automatically when the wait elapses.`}
            className="absolute -top-2 -right-2 flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-lg ring-2 ring-white dark:ring-slate-950"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
            </span>
            {liveCount} waiting
          </div>
        )}
        <button
          type="button"
          data-stop-node-click
          onClick={(e) => {
            e.stopPropagation();
            data.onToggleMenu();
          }}
          className="nodrag absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <Ellipsis size={16} />
        </button>
        <div className="flex items-start gap-3">
          <span
            className={clsx(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow',
              accent.iconBg,
            )}
          >
            <Icon size={18} />
          </span>
          <div className="min-w-0 pr-7">
            <div
              className={clsx(
                'text-[11px] font-bold uppercase tracking-wider',
                accent.text,
              )}
            >
              {data.label}
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-white">
              {meta.label}
            </div>
            {data.summary && (
              <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {data.summary}
              </div>
            )}
          </div>
        </div>
        {data.menuOpen && (
          <div
            data-stop-node-click
            className="nodrag absolute right-2 top-12 z-30 w-40 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              data-stop-node-click
              onClick={(e) => {
                e.stopPropagation();
                data.onEdit();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700/60"
            >
              <PencilLine size={13} /> Update
            </button>
            <button
              data-stop-node-click
              onClick={(e) => {
                e.stopPropagation();
                data.onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} style={hiddenHandle} />
    </>
  );
}

function PlusNode() {
  return (
    <>
      <Handle type="target" position={Position.Top} style={hiddenHandle} />
      <div
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 border-slate-300 bg-white text-slate-500 shadow transition hover:border-emerald-500 hover:text-emerald-600 dark:border-slate-600 dark:bg-slate-900 dark:hover:border-emerald-500"
        title="Add step"
      >
        <Plus size={16} />
      </div>
      <Handle type="source" position={Position.Bottom} style={hiddenHandle} />
    </>
  );
}

function BranchLabelNode({ data }) {
  // Tone + text vary by branch kind. 'multi' branches use a violet
  // pill (matches the multi-condition node accent) and show the
  // operator's custom label, truncated; 'multi-default' is slate
  // ("DEFAULT"). Legacy 'yes' / 'no' kept for the existing condition
  // node.
  let tone = 'bg-emerald-500 text-white';
  let label = 'IF YES';
  if (data.kind === 'no') {
    tone = 'bg-rose-500 text-white';
    label = 'IF NO';
  } else if (data.kind === 'multi') {
    tone = 'bg-violet-500 text-white';
    label = (data.customLabel || 'BRANCH').toUpperCase();
  } else if (data.kind === 'multi-default') {
    tone = 'bg-slate-500 text-white';
    label = 'DEFAULT';
  }
  return (
    <>
      <Handle type="target" position={Position.Top} style={hiddenHandle} />
      <div className="flex flex-col items-center gap-1">
      <div
        className={clsx(
          'max-w-[140px] truncate rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider shadow',
          tone,
        )}
        title={data.customLabel || label}
      >
        {label}
      </div>
      {/* The pill above is generated from the condition, so it can never
          contradict the rule. This line is the operator's own name for
          the branch, shown only when they typed one. */}
      {data.condition && (
        <span
          className="max-w-[150px] truncate rounded bg-slate-900/80 px-1.5 py-0.5 font-mono text-[9px] font-medium text-slate-300 ring-1 ring-white/10"
          title={data.condition}
        >
          {data.condition}
        </span>
      )}
      </div>
      <Handle type="source" position={Position.Bottom} style={hiddenHandle} />
    </>
  );
}

// Live execution dashboard strip above the canvas. Shows total queued
// (paused at waits), running (currently executing), and today's terminal
// totals. Hidden for unsaved drafts since the endpoint requires an id.
function LiveStatsBar({ stats, editing }) {
  if (!editing) {
    return (
      <div className="mb-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/40 px-3 py-2 text-[11px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/30">
        Save this automation to start tracking live execution stats here.
      </div>
    );
  }
  if (!stats) {
    return (
      <div className="mb-3 h-9 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/40" />
    );
  }
  const { queuedJobs = 0, runningCount = 0, today = {}, nextRunAt } = stats;
  const totalToday =
    (today.success || 0) + (today.failed || 0) + (today.partial || 0);
  const formatRel = (iso) => {
    if (!iso) return '';
    const ms = new Date(iso).getTime() - Date.now();
    if (ms <= 0) return 'now';
    const mins = Math.round(ms / 60000);
    if (mins < 60) return `in ${mins} min`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `in ${hours} h`;
    const days = Math.round(hours / 24);
    return `in ${days} d`;
  };
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white/70 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900/60">
      <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-slate-500">
        <span className="relative flex h-2 w-2">
          <span
            className={clsx(
              'absolute inline-flex h-full w-full rounded-full opacity-75',
              queuedJobs + runningCount > 0
                ? 'animate-ping bg-emerald-500'
                : 'bg-slate-300',
            )}
          />
          <span
            className={clsx(
              'relative inline-flex h-2 w-2 rounded-full',
              queuedJobs + runningCount > 0
                ? 'bg-emerald-500'
                : 'bg-slate-300',
            )}
          />
        </span>
        Live
      </span>
      <StatChip
        label="Waiting"
        value={queuedJobs}
        tone={queuedJobs > 0 ? 'amber' : 'slate'}
        title="Customers paused at a wait step. Each will resume automatically when their wait elapses."
      />
      <StatChip
        label="Running"
        value={runningCount}
        tone={runningCount > 0 ? 'sky' : 'slate'}
        title="Automations currently executing an action."
      />
      <StatChip
        label="Sent today"
        value={today.success || 0}
        tone="emerald"
      />
      {(today.partial || 0) > 0 && (
        <StatChip
          label="Partial"
          value={today.partial}
          tone="amber"
          title="At least one action in the run succeeded but at least one failed."
        />
      )}
      {(today.failed || 0) > 0 && (
        <StatChip label="Failed" value={today.failed} tone="rose" />
      )}
      {totalToday === 0 && queuedJobs === 0 && (
        <span className="text-slate-400">No runs today yet</span>
      )}
      {nextRunAt && queuedJobs > 0 && (
        <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Clock size={11} /> Next resume {formatRel(nextRunAt)}
        </span>
      )}
    </div>
  );
}

function StatChip({ label, value, tone = 'slate', title }) {
  const tones = {
    slate:
      'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
    emerald:
      'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
    amber:
      'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300',
    rose:
      'bg-rose-500/10 text-rose-700 ring-rose-500/30 dark:text-rose-300',
    sky:
      'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  };
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold ring-1',
        tones[tone] || tones.slate,
      )}
    >
      <span className="text-[10px] uppercase tracking-wider opacity-70">
        {label}
      </span>
      <span className="text-sm">{value}</span>
    </span>
  );
}

function EndNode() {
  return (
    <>
      <Handle type="target" position={Position.Top} style={hiddenHandle} />
      <div className="rounded-full bg-slate-200 px-5 py-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        End
      </div>
    </>
  );
}

const nodeTypes = {
  trigger: TriggerNode,
  addTrigger: AddTriggerNode,
  action: ActionNode,
  plus: PlusNode,
  branchLabel: BranchLabelNode,
  end: EndNode,
};

// Custom "flowing" edge. When `data.flowing` is true, renders an emerald
// stroke with a CSS-driven dash animation (the "wire" effect) plus a
// traveling SVG dot that loops along the bezier path. Otherwise falls
// back to the slate stroke React Flow's default would draw.
function FlowingEdge(props) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    style = {},
    markerEnd,
    data,
  } = props;
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const flowing = !!data?.flowing;
  const stroke = flowing ? '#10b981' : style.stroke || '#94a3b8';
  const strokeWidth = flowing ? 3 : style.strokeWidth || 2;
  const dashAttrs = flowing
    ? { strokeDasharray: '8 6' }
    : style.strokeDasharray
      ? { strokeDasharray: style.strokeDasharray }
      : {};
  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke,
          strokeWidth,
          ...dashAttrs,
          filter: flowing
            ? 'drop-shadow(0 0 4px rgba(16,185,129,0.45))'
            : undefined,
        }}
        // React Flow toggles `animated` via this class; we also use it for
        // the flowing-dash effect when the edge is live.
        className={flowing ? 'flowing-edge-active' : undefined}
      />
      {flowing && (
        // Traveling dot — uses SVG animateMotion so it follows the exact
        // bezier curve produced by React Flow. Speed scales with edge
        // length so short and long wires both feel "alive" instead of
        // either too fast or barely moving.
        <g pointerEvents="none">
          <circle r="5" fill="#10b981" filter="drop-shadow(0 0 4px rgba(16,185,129,0.7))">
            <animateMotion
              dur="1.8s"
              repeatCount="indefinite"
              keyPoints="0;1"
              keyTimes="0;1"
              path={edgePath}
            />
          </circle>
          <circle r="2" fill="#ffffff" opacity="0.95">
            <animateMotion
              dur="1.8s"
              repeatCount="indefinite"
              keyPoints="0;1"
              keyTimes="0;1"
              path={edgePath}
            />
          </circle>
        </g>
      )}
    </>
  );
}

const edgeTypes = { default: FlowingEdge };

// ─── Layout ───────────────────────────────────────────────────────────────
// Lays out the trigger row at the top, then walks the action tree to place
// each chain. Every level (root or branch) gets exactly (N+1) plus buttons
// where N is the number of actions — one before each action plus one at the
// end. Conditions split into two columns whose last plus connects to the
// parent's next plus, forming a clean re-merge.
function layoutFlow(form, opts) {
  const { triggers: triggerEvents, layoutOverrides = {} } = opts;
  const triggersArr = form.triggers || [];
  const nodes = [];
  const edges = [];

  // 1. Triggers row, centered around x=0
  const triggerCount = triggersArr.length;
  const rowSlots = triggerCount + 1; // +1 for AddTriggerNode
  const totalRowWidth = rowSlots * NODE_W + (rowSlots - 1) * TRIGGER_GAP_X;
  const rowStartX = -totalRowWidth / 2;
  const triggerY = 0;
  const centerX = -NODE_W / 2;

  triggersArr.forEach((trigger, i) => {
    const nodeId = trigger.nodeId || `trigger-${i}`;
    nodes.push({
      id: nodeId,
      type: 'trigger',
      position: layoutOverrides[nodeId] || {
        x: rowStartX + i * (NODE_W + TRIGGER_GAP_X),
        y: triggerY,
      },
      data: {
        event: trigger.event,
        triggers: triggerEvents,
        summary: describeTrigger(trigger),
        index: i,
        canDelete: triggersArr.length > 1,
        menuOpen: opts.menuId === nodeId,
        onEdit: () => {
          opts.onSelect(`trigger:${i}`);
          opts.onToggleMenu(null);
        },
        onDelete: () => opts.onDeleteTrigger(i),
        onToggleMenu: () =>
          opts.onToggleMenu(opts.menuId === nodeId ? null : nodeId),
      },
      draggable: true,
    });
  });

  // 2. "Add New Trigger" dashed card at the end of the row
  const addTriggerId = 'add-trigger';
  nodes.push({
    id: addTriggerId,
    type: 'addTrigger',
    position: layoutOverrides[addTriggerId] || {
      x: rowStartX + triggerCount * (NODE_W + TRIGGER_GAP_X),
      y: triggerY + 4,
    },
    data: { onAdd: opts.onAddTrigger },
    draggable: false,
    selectable: false,
  });

  // 3. Root action chain — layoutChain emits its own leading + so we don't
  // also add a "plus-root" here (that's the double-plus bug). All triggers
  // wire to the chain's first plus instead.
  const chainStartY = triggerY + STEP_GAP;
  const chainResult = layoutChain(
    form.actions || [],
    [],
    centerX,
    chainStartY,
    opts,
  );
  nodes.push(...chainResult.nodes);
  edges.push(...chainResult.edges);
  triggersArr.forEach((trigger) => {
    const triggerNodeId = trigger.nodeId;
    edges.push({
      id: `e-${triggerNodeId}-${chainResult.firstId}`,
      source: triggerNodeId,
      target: chainResult.firstId,
      type: 'default',
      style: { stroke: '#94a3b8', strokeWidth: 2 },
    });
  });

  // 4. END node — the chain's trailing plus connects to it
  const endId = 'end-node';
  nodes.push({
    id: endId,
    type: 'end',
    position: layoutOverrides[endId] || {
      x: centerX + (NODE_W - END_W) / 2,
      y: chainResult.lastY + STEP_GAP / 2,
    },
    data: {},
    draggable: false,
    selectable: false,
  });
  edges.push({
    id: `e-${chainResult.lastId}-end`,
    source: chainResult.lastId,
    target: endId,
    type: 'default',
    style: { stroke: '#94a3b8', strokeWidth: 2, strokeDasharray: '4 4' },
  });

  return { nodes, edges };
}

// Layout one level of the chain (root or a branch). Always emits N+1 plus
// nodes interleaved with N action nodes:
//   plus_0 → action_0 → plus_1 → action_1 → ... → plus_N
// Returns { firstId, lastId, lastY, nodes, edges }. The caller wires its
// own predecessor to firstId and its successor to lastId.
function layoutChain(actions, basePath, x, startY, opts) {
  const { layoutOverrides = {} } = opts;
  const PLUS_HALF = STEP_GAP / 2;
  const ACTION_GAP = STEP_GAP * 0.7;
  const BRANCH_TOP_GAP = 40;
  const nodes = [];
  const edges = [];
  let curY = startY;
  let firstId = null;
  // Sources that should connect to the next plus we emit. Normally [lastPlus]
  // or [lastAction]; after a condition it's [yesEnd, noEnd] (re-merge).
  let pendingSources = [];

  const plusKey = (i) =>
    `${basePath.length === 0 ? 'root' : basePath.join('-')}-plus-${i}`;

  const connect = (target, sources, color = '#94a3b8') => {
    for (const src of sources) {
      edges.push({
        id: `e-${src}-${target}`,
        source: src,
        target,
        type: 'default',
        style: { stroke: color, strokeWidth: 2 },
      });
    }
  };

  for (let i = 0; i <= actions.length; i++) {
    // Plus_i — sits BEFORE action_i (or after the last action when i===N).
    const plusId = plusKey(i);
    nodes.push({
      id: plusId,
      type: 'plus',
      position: layoutOverrides[plusId] || {
        x: x + (NODE_W - PLUS_SIZE) / 2,
        y: curY,
      },
      data: { plusPath: basePath, plusBefore: i },
      draggable: false,
    });
    if (firstId === null) firstId = plusId;
    if (pendingSources.length) connect(plusId, pendingSources);
    pendingSources = [plusId];
    curY += PLUS_HALF;

    if (i >= actions.length) break; // trailing plus — nothing after it

    const action = actions[i];
    const actionPath = [...basePath, i];
    const actionNodeId = action.nodeId;

    nodes.push({
      id: actionNodeId,
      type: 'action',
      position: layoutOverrides[actionNodeId] || { x, y: curY },
      data: {
        action,
        label: `Step ${i + 1}`,
        path: actionPath,
        summary: describeAction(action, opts.templates, opts.coupons),
        menuOpen: opts.menuId === actionNodeId,
        onEdit: () => {
          opts.onSelect(`action:${actionPath.join('.')}`);
          opts.onToggleMenu(null);
        },
        onDelete: () => opts.onDeleteAction(actionPath),
        onToggleMenu: () =>
          opts.onToggleMenu(opts.menuId === actionNodeId ? null : actionNodeId),
      },
      draggable: true,
    });
    connect(actionNodeId, pendingSources);
    pendingSources = [actionNodeId];
    curY += ACTION_GAP;

    if (action.type === 'condition') {
      // Branch labels sit just below the condition. Each branch's
      // horizontal offset depends on the OTHER branch's subtree width so
      // nested conditions don't overlap their siblings.
      const yW = getChainSpan(action.yesActions);
      const nW = getChainSpan(action.noActions);
      const yesX = x - (nW * COL_WIDTH) / 2;
      const noX = x + (yW * COL_WIDTH) / 2;
      const branchY = curY;
      const yesLabelId = `${actionNodeId}-yes-label`;
      const noLabelId = `${actionNodeId}-no-label`;
      nodes.push({
        id: yesLabelId,
        type: 'branchLabel',
        position: layoutOverrides[yesLabelId] || {
          x: yesX + (NODE_W - 70) / 2,
          y: branchY,
        },
        data: { kind: 'yes' },
        draggable: false,
        selectable: false,
      });
      nodes.push({
        id: noLabelId,
        type: 'branchLabel',
        position: layoutOverrides[noLabelId] || {
          x: noX + (NODE_W - 70) / 2,
          y: branchY,
        },
        data: { kind: 'no' },
        draggable: false,
        selectable: false,
      });
      connect(yesLabelId, [actionNodeId], '#10b981');
      connect(noLabelId, [actionNodeId], '#f43f5e');

      const yesResult = layoutChain(
        action.yesActions || [],
        [...actionPath, 'yes'],
        yesX,
        branchY + BRANCH_TOP_GAP,
        opts,
      );
      nodes.push(...yesResult.nodes);
      edges.push(...yesResult.edges);
      connect(yesResult.firstId, [yesLabelId], '#10b981');

      const noResult = layoutChain(
        action.noActions || [],
        [...actionPath, 'no'],
        noX,
        branchY + BRANCH_TOP_GAP,
        opts,
      );
      nodes.push(...noResult.nodes);
      edges.push(...noResult.edges);
      connect(noResult.firstId, [noLabelId], '#f43f5e');

      // Both branch ends feed into the NEXT plus (plus_{i+1}) that the next
      // iteration emits — this is the re-merge point. Advance curY past
      // the deepest branch so the next plus sits below everything.
      pendingSources = [yesResult.lastId, noResult.lastId];
      curY = Math.max(yesResult.lastY, noResult.lastY) + PLUS_HALF;
    }

    if (action.type === 'multi-condition') {
      // N-branch switch — render each branch as its own column, plus a
      // "Default" column for the noActions fallback. Width per column
      // mirrors that subtree's getChainSpan so siblings don't overlap.
      const branches = Array.isArray(action.branches) ? action.branches : [];
      const branchSpans = branches.map((b) =>
        getChainSpan(b?.actions),
      );
      const defSpan = getChainSpan(action.noActions);
      const allSpans = [...branchSpans, defSpan];
      const totalSpan = allSpans.reduce((s, w) => s + w, 0) || 1;
      // Compute the starting x of each column so the whole strip is
      // centred on `x` (the multi-condition node's x).
      const totalWidth = totalSpan * COL_WIDTH;
      let cursorX = x - totalWidth / 2 + COL_WIDTH / 2;
      const branchY = curY;
      const lastIds = [];
      let deepestY = curY;
      const drawColumn = (colSpan, sub, labelKind, labelText, color, key, conditionText) => {
        const colCenterX = cursorX + (colSpan * COL_WIDTH) / 2 - COL_WIDTH / 2;
        const labelId = `${actionNodeId}-${key}-label`;
        nodes.push({
          id: labelId,
          type: 'branchLabel',
          position: layoutOverrides[labelId] || {
            x: colCenterX + (NODE_W - 70) / 2,
            y: branchY,
          },
          data: { kind: labelKind, customLabel: labelText, condition: conditionText },
          draggable: false,
          selectable: false,
        });
        connect(labelId, [actionNodeId], color);
        const result = layoutChain(
          sub || [],
          [...actionPath, key],
          colCenterX,
          branchY + BRANCH_TOP_GAP,
          opts,
        );
        nodes.push(...result.nodes);
        edges.push(...result.edges);
        connect(result.firstId, [labelId], color);
        lastIds.push(result.lastId);
        deepestY = Math.max(deepestY, result.lastY);
        cursorX += colSpan * COL_WIDTH;
      };
      for (let bIdx = 0; bIdx < branches.length; bIdx++) {
        const b = branches[bIdx];
        drawColumn(
          branchSpans[bIdx],
          b?.actions,
          'multi',
          // Pill text comes from the CONDITION, not the typed name, so
          // it always matches the rule. The typed name (if any) renders
          // underneath as the operator's own note.
          branchAutoLabel(b),
          '#8b5cf6', // violet — matches condition node accent
          `branch:${bIdx}`,
          b?.label || '',
        );
      }
      drawColumn(
        defSpan,
        action.noActions,
        'multi-default',
        'Default',
        '#94a3b8', // slate
        'default',
        'when nothing above matched',
      );
      pendingSources = lastIds;
      curY = deepestY + PLUS_HALF;
    }
  }

  return {
    nodes,
    edges,
    firstId,
    lastId: pendingSources[0] || firstId,
    lastY: curY,
  };
}

function describeTrigger(trigger) {
  if (!trigger?.event) return '';
  // Lead-time suffix shared by every date-based trigger so the
  // operator can see at a glance whether this automation is a
  // heads-up fire (e.g. "1 week before") or a day-of fire.
  const lead = Number(trigger.params?.daysBefore) || 0;
  const leadSuffix =
    lead > 0
      ? ` · ${lead} day${lead === 1 ? '' : 's'} before`
      : lead < 0
        ? ` · ${-lead} day${lead === -1 ? '' : 's'} after`
        : '';
  if (trigger.event === 'recurring_date') {
    const p = trigger.params || {};
    const d = Number(p.day) || 1;
    const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return p.mode === 'yearly'
      ? `Every ${MON[(Number(p.month) || 1) - 1]} ${d}`
      : `Day ${d} of every month`;
  }
  if (trigger.event === 'calendar_event') {
    const n = trigger.params?.dates?.length || 0;
    return (n > 0 ? `${n} calendar date${n === 1 ? '' : 's'}` : 'No dates picked') + leadSuffix;
  }
  if (trigger.event === 'child_birthday') {
    if (lead > 0) return `${lead} day${lead === 1 ? '' : 's'} before birthday`;
    if (lead < 0) return `${-lead} day${lead === -1 ? '' : 's'} after birthday`;
    return '';
  }
  if (trigger.event === 'review_request_due') {
    return `${trigger.params?.daysAfter ?? 7} days after delivery`;
  }
  if (trigger.event === 'customer_inactive') {
    return `${trigger.params?.daysInactive ?? 60} days inactive`;
  }
  if (trigger.event === 'cart_abandoned') {
    return `${trigger.params?.hoursInactive ?? 3} hours inactive`;
  }
  return '';
}

function describeAction(a, templates, coupons = []) {
  if (a.type === 'wait') {
    return `Wait ${a.waitValue || 0} ${a.waitUnit || 'hour'}${(a.waitValue || 0) === 1 ? '' : 's'}`;
  }
  if (a.type === 'condition') {
    if (!a.conditionField) return 'No condition set';
    return `${a.conditionField} ${a.conditionOp} ${a.conditionValue || '""'}`;
  }
  if (a.type === 'create-coupon') {
    const c = coupons.find((c) => c.id === a.couponTemplateId);
    return c ? `Coupon: ${c.code}` : 'Pick a coupon';
  }
  if (a.templateId) {
    const t = templates.find((t) => t.id === a.templateId);
    return t ? `Template: ${t.name}` : 'Template selected';
  }
  if (a.type === 'send-email' && a.inlineSubject) return a.inlineSubject;
  if (
    (a.type === 'send-whatsapp' || a.type === 'send-facebook' || a.type === 'send-sms') &&
    a.messageBody
  ) {
    return a.messageBody.slice(0, 60);
  }
  return 'Pick a template or write inline';
}

// ─── Path helpers for nested action mutations ─────────────────────────────
// path is an array like [2, 'yes', 1]. Returns a new actions tree with the
// callback applied to the action at that path. If path is empty/root,
// callback receives the array itself.
function mutateActionAtPath(actions, path, cb) {
  if (path.length === 0) return cb([...actions]);
  const [headIdx, branch, ...rest] = path;
  const next = [...actions];
  if (branch === undefined) {
    // Mutate the action at headIdx
    next[headIdx] = cb({ ...next[headIdx] });
    return next;
  }
  // Descend into branch. 'yes' / 'no' → yesActions / noActions on a
  // single condition. 'branch:N' / 'default' → branches[N].actions /
  // noActions on a multi-condition switch.
  const parent = { ...next[headIdx] };
  if (branch === 'yes' || branch === 'no') {
    const branchKey = branch === 'yes' ? 'yesActions' : 'noActions';
    parent[branchKey] = mutateActionAtPath(parent[branchKey] || [], rest, cb);
  } else if (typeof branch === 'string' && branch.startsWith('branch:')) {
    const bIdx = Number(branch.slice('branch:'.length));
    const branches = [...(parent.branches || [])];
    branches[bIdx] = {
      ...branches[bIdx],
      actions: mutateActionAtPath(branches[bIdx]?.actions || [], rest, cb),
    };
    parent.branches = branches;
  } else if (branch === 'default') {
    parent.noActions = mutateActionAtPath(parent.noActions || [], rest, cb);
  }
  next[headIdx] = parent;
  return next;
}

function spliceAtPath(actions, parentPath, insertIndex, item) {
  return mutateActionAtPath(actions, parentPath, (arr) => {
    const copy = Array.isArray(arr) ? [...arr] : [];
    copy.splice(insertIndex, 0, item);
    return copy;
  });
}

function removeAtPath(actions, path) {
  if (path.length === 0) return actions;
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1];
  return mutateActionAtPath(actions, parentPath, (arr) => {
    const copy = Array.isArray(arr) ? [...arr] : [];
    copy.splice(idx, 1);
    return copy;
  });
}

function getActionAtPath(actions, path) {
  if (path.length === 0) return null;
  let cur = actions;
  for (let i = 0; i < path.length - 1; i++) {
    const idx = path[i];
    const branch = path[i + 1];
    if (typeof idx !== 'number') return null;
    // Descend through branch tokens, mirroring mutateActionAtPath:
    // 'yes' / 'no' → yes/noActions on a single condition; 'branch:N' /
    // 'default' → branches[N].actions / noActions on a multi-condition switch.
    if (branch === 'yes' || branch === 'no') {
      cur = cur[idx]?.[branch === 'yes' ? 'yesActions' : 'noActions'] || [];
      i++; // skip branch token
    } else if (typeof branch === 'string' && branch.startsWith('branch:')) {
      const bIdx = Number(branch.slice('branch:'.length));
      cur = cur[idx]?.branches?.[bIdx]?.actions || [];
      i++; // skip branch token
    } else if (branch === 'default') {
      cur = cur[idx]?.noActions || [];
      i++; // skip branch token
    } else {
      // last segment was just the index
      return cur[idx];
    }
  }
  const lastIdx = path[path.length - 1];
  return typeof lastIdx === 'number' ? cur[lastIdx] : null;
}

function setActionAtPath(actions, path, patch) {
  if (path.length === 0) return actions;
  const parentPath = path.slice(0, -1);
  const idx = path[path.length - 1];
  return mutateActionAtPath(actions, parentPath, (arr) => {
    const copy = Array.isArray(arr) ? [...arr] : [];
    copy[idx] = { ...copy[idx], ...patch };
    return copy;
  });
}

// ─── Main page ────────────────────────────────────────────────────────────
export default function AutomationFlowBuilder() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const dialog = useDialog();
  const editing = !!id;

  // Pre-fill support for deep-linking from the Calendar page. The
  // calendar lets the operator click a date and create an automation
  // for it — landing here with the right trigger event and date
  // already populated. Only honoured for /new (not for editing an
  // existing automation).
  const [form, setForm] = useState(() => {
    const blank = blankAutomation();
    if (editing) return blank;
    const event = searchParams.get('event');
    const date = searchParams.get('date'); // YYYY-MM-DD
    const name = searchParams.get('name') || '';
    if (event === 'calendar_event' && date) {
      blank.title = name ? `${name} campaign` : 'Calendar event campaign';
      blank.triggers = [
        {
          event: 'calendar_event',
          params: {
            dates: [{ date, name: name || 'Custom event' }],
            daysBefore: 0,
          },
          nodeId: makeNodeId(),
        },
      ];
    }
    return blank;
  });
  const [triggerEvents, setTriggerEvents] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [coupons, setCoupons] = useState([]);
  const [senders, setSenders] = useState({ items: [], main: null });
  const [customTags, setCustomTags] = useState([]);
  const [drawer, setDrawer] = useState(null); // 'trigger:N' | 'action:0.yes.1' | 'settings' | null
  const [menuId, setMenuId] = useState(null);
  const [pickerAt, setPickerAt] = useState(null); // { parentPath, insertIndex }
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  // Live execution stats — refreshed every 5s while the builder is open
  // and the document is visible. Empty when the automation hasn't been
  // saved yet (no id to query).
  const [liveStats, setLiveStats] = useState(null);

  useEffect(() => {
    fetchAutomations()
      .then((r) => setTriggerEvents(r.triggers || []))
      .catch(() => {});
    fetchEmailTemplates()
      .then((r) => setTemplates(r.items || []))
      .catch(() => {});
    fetchCoupons()
      .then((r) => setCoupons(r.items || []))
      .catch(() => {});
    fetchEmailSenders()
      .then((r) => setSenders({ items: r.items || [], main: r.main || null }))
      .catch(() => {});
    // Pull the company's customTags so the audience dropdowns include them.
    // Failure is non-fatal — built-in tags still work.
    fetchCustomerSettings()
      .then((r) => {
        const tags = Array.isArray(r?.settings?.customTags)
          ? r.settings.customTags
          : [];
        setCustomTags(
          tags.map((t) => ({
            value: t.name,
            label: t.name,
            description: t.description || '',
          })),
        );
      })
      .catch(() => {});
  }, []);

  // Poll live execution stats (queued waits + today's totals) every 5s
  // while the page is visible. Skipped for unsaved drafts since the
  // endpoint is keyed on a saved automation id. Pause polling when the
  // tab is hidden so we don't hammer the backend from background tabs.
  useEffect(() => {
    if (!editing || !id) return undefined;
    let cancelled = false;
    const tick = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        const data = await fetchAutomationLiveStats(id);
        if (!cancelled) setLiveStats(data);
      } catch {
        // Silent — transient errors shouldn't disrupt editing.
      }
    };
    tick();
    const handle = setInterval(tick, 5000);
    const onVis = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      clearInterval(handle);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [editing, id]);

  useEffect(() => {
    if (!editing) return;
    setLoading(true);
    fetchAutomation(id)
      .then((a) => {
        const blank = blankAutomation();
        // Normalise legacy single-trigger docs into the new triggers[] shape
        const triggers = Array.isArray(a.triggers) && a.triggers.length
          ? a.triggers
          : a.trigger?.event
            ? [a.trigger]
            : blank.triggers;
        setForm(
          ensureNodeIds({
            ...blank,
            ...a,
            audience: { ...blank.audience, ...(a.audience || {}) },
            audienceOverrides: {
              ...blank.audienceOverrides,
              ...(a.audienceOverrides || {}),
            },
            triggers,
            actions: Array.isArray(a.actions) ? a.actions : [],
            flowLayout: a.flowLayout || {},
          }),
        );
      })
      .catch((e) => toast.error(e.response?.data?.error || e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // ── Mutations ─────────────────────────────────────────────────────────
  const setField = (path, value) =>
    setForm((f) => {
      const next = { ...f };
      const keys = path.split('.');
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) {
        cur[keys[i]] = { ...(cur[keys[i]] || {}) };
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = value;
      return next;
    });

  const toggleArray = (path, value) => {
    const cur = path
      .split('.')
      .reduce((o, k) => (o ? o[k] : undefined), form);
    const arr = Array.isArray(cur) ? cur : [];
    const next = arr.includes(value)
      ? arr.filter((v) => v !== value)
      : [...arr, value];
    setField(path, next);
  };

  const addTrigger = () => {
    setForm((f) => ({
      ...f,
      triggers: [
        ...f.triggers,
        { event: 'order_placed', params: {}, nodeId: makeNodeId() },
      ],
    }));
    setDrawer(`trigger:${form.triggers.length}`);
  };

  const deleteTrigger = async (i) => {
    if (form.triggers.length <= 1) {
      toast.error('An automation needs at least one trigger');
      return;
    }
    const ok = await dialog.confirm({
      title: 'Delete this trigger?',
      message: 'The other triggers and the action chain stay.',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    setForm((f) => ({
      ...f,
      triggers: f.triggers.filter((_, j) => j !== i),
    }));
    setMenuId(null);
  };

  const updateTrigger = (i, patch) =>
    setForm((f) => ({
      ...f,
      triggers: f.triggers.map((t, j) => (j === i ? { ...t, ...patch } : t)),
    }));

  const insertActionAt = (parentPath, insertIndex, type) => {
    const action = newAction(type);
    setForm((f) => ({
      ...f,
      actions: spliceAtPath(f.actions, parentPath, insertIndex, action),
    }));
    setPickerAt(null);
    // Open drawer for the new action
    const newPath = [...parentPath, insertIndex];
    setDrawer(`action:${newPath.join('.')}`);
  };

  const deleteAction = async (path) => {
    const ok = await dialog.confirm({
      title: 'Delete this step?',
      message: 'The step will be removed from the flow.',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    setForm((f) => ({ ...f, actions: removeAtPath(f.actions, path) }));

    // Close the open drawer if it points at the deleted node, a DESCENDANT of
    // it (deleting a condition/switch drops its whole sub-tree), or a SIBLING
    // at/after the deleted index in the same parent chain (siblings shift down
    // one after the splice, so the open path would silently edit a different
    // step). The trailing '.' boundary stops 'action:2' falsely matching
    // 'action:20'.
    if (drawer?.startsWith('action:')) {
      const openPath = drawer
        .slice('action:'.length)
        .split('.')
        .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
      const deletedKey = path.join('.');
      const openKey = openPath.join('.');
      const isSelfOrDescendant =
        openKey === deletedKey || openKey.startsWith(`${deletedKey}.`);
      const sameParent =
        openPath.length === path.length &&
        path.slice(0, -1).join('.') === openPath.slice(0, -1).join('.');
      const leafShifted =
        sameParent &&
        typeof openPath[openPath.length - 1] === 'number' &&
        openPath[openPath.length - 1] >= path[path.length - 1];
      if (isSelfOrDescendant || leafShifted) setDrawer(null);
    }
    setMenuId(null);
  };

  const updateActionAt = (path, patch) =>
    setForm((f) => ({
      ...f,
      actions: setActionAtPath(f.actions, path, patch),
    }));

  // Remove branch `bIdx` from the multi-condition switch at `switchPath`, then
  // fix up any open drawer / pending picker that pointed into this switch's
  // branches — their `branch:N` indices shift after the splice, so without
  // this the operator would silently edit/insert into the WRONG branch.
  const removeBranchAt = (switchPath, bIdx) => {
    setForm((f) => {
      const actions = setActionAtPath(f.actions, switchPath, {
        branches: (
          getActionAtPath(f.actions, switchPath)?.branches || []
        ).filter((_, j) => j !== bIdx),
      });
      // Prune flowLayout entries for this switch's branch:bIdx and every higher
      // branch (their column indices all shift down by one after the splice),
      // so remaining columns don't inherit the removed branch's saved
      // coordinates and the layout map doesn't grow unbounded dead keys.
      // Layout ids embed the branch token as e.g. "<switchNodeId>-branch:N-..."
      // or "<...>-branch:N-plus-i"; match the branch token segment.
      const branchRe = /(?:^|[-])branch:(\d+)(?:[-]|$)/;
      const flowLayout = {};
      for (const [k, v] of Object.entries(f.flowLayout || {})) {
        const m = k.match(branchRe);
        if (m && Number(m[1]) >= bIdx) continue; // drop removed/shifted columns
        flowLayout[k] = v;
      }
      return { ...f, actions, flowLayout };
    });

    const switchPrefix = switchPath.join('.');
    // Returns the new path string after the branch removal, or null if the
    // path pointed into the removed branch (caller should close it).
    const remapAffected = (key) => {
      if (typeof key !== 'string' || !key.startsWith('action:')) return key;
      const tokens = key.slice('action:'.length).split('.');
      // The branch token sits right after the switch's own path segments.
      const branchTokenIdx = switchPath.length;
      const tok = tokens[branchTokenIdx];
      // Only touch paths that descend into THIS switch's branches.
      if (
        tokens.slice(0, switchPath.length).join('.') !== switchPrefix ||
        typeof tok !== 'string' ||
        !tok.startsWith('branch:')
      ) {
        return key;
      }
      const n = Number(tok.slice('branch:'.length));
      if (n === bIdx) return null; // inside the removed branch → close
      if (n > bIdx) {
        tokens[branchTokenIdx] = `branch:${n - 1}`;
        return `action:${tokens.join('.')}`;
      }
      return key; // lower branch → unaffected
    };

    setDrawer((d) => remapAffected(d));
    setPickerAt((p) => {
      if (!p) return p;
      const remapped = remapAffected(`action:${(p.parentPath || []).join('.')}`);
      if (remapped === null) return null; // picker was inside the removed branch
      if (remapped === `action:${(p.parentPath || []).join('.')}`) return p;
      return {
        ...p,
        parentPath: remapped
          .slice('action:'.length)
          .split('.')
          .map((s) => (/^\d+$/.test(s) ? Number(s) : s)),
      };
    });
  };

  // ── ReactFlow click routing ──────────────────────────────────────────
  const handleNodeClick = useCallback((event, node) => {
    if (event.target.closest('[data-stop-node-click]')) return;
    if (node.type === 'trigger') {
      setMenuId(null);
      // Find which trigger this is by nodeId
      const triggers = (formRef.current?.triggers || []);
      const idx = triggers.findIndex((t) => t.nodeId === node.id);
      if (idx >= 0) setDrawer(`trigger:${idx}`);
    } else if (node.type === 'action') {
      setMenuId(null);
      const path = node.data.path;
      setDrawer(`action:${path.join('.')}`);
    } else if (node.type === 'plus') {
      setMenuId(null);
      setPickerAt({
        parentPath: node.data.plusPath || [],
        insertIndex: node.data.plusBefore || 0,
      });
    } else if (node.type === 'addTrigger') {
      setMenuId(null);
      addTrigger();
    }
    // branchLabel + end are non-interactive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mirror form state in a ref so handleNodeClick (stable) can read latest.
  const formRef = useRef(form);
  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const handlePaneClick = useCallback(() => {
    setMenuId(null);
  }, []);

  // Apply node drag changes — persist positions for nodes the user moved.
  const onNodesChange = useCallback((changes) => {
    const positions = {};
    for (const c of changes) {
      if (c.type === 'position' && c.position && !c.dragging) {
        positions[c.id] = c.position;
      }
    }
    if (Object.keys(positions).length === 0) return;
    setForm((f) => ({
      ...f,
      flowLayout: { ...(f.flowLayout || {}), ...positions },
    }));
  }, []);

  const resetLayout = () => {
    setForm((f) => ({ ...f, flowLayout: {} }));
    toast.success('Layout reset');
  };

  // ── Builders for nodes/edges ─────────────────────────────────────────
  const { nodes: rawNodes, edges: rawEdges } = useMemo(
    () =>
      layoutFlow(form, {
        triggers: triggerEvents,
        templates,
        coupons,
        menuId,
        layoutOverrides: form.flowLayout || {},
        onSelect: setDrawer,
        onToggleMenu: setMenuId,
        onDeleteAction: deleteAction,
        onDeleteTrigger: deleteTrigger,
        onAddTrigger: addTrigger,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, triggerEvents, templates, coupons, menuId],
  );

  // Decorate action nodes with their live wait-queue count (if any). The
  // backend keys counts by the WAIT-action's own path; here we look up
  // each action node's `data.path` against that map. Done as a separate
  // memo so layout doesn't recompute on every live-stats poll.
  const nodes = useMemo(() => {
    const byPath = liveStats?.byWaitPath || {};
    if (!byPath || Object.keys(byPath).length === 0) return rawNodes;
    return rawNodes.map((n) => {
      if (n.type !== 'action' || !n.data?.path) return n;
      const count = byPath[JSON.stringify(n.data.path)];
      if (!count) return n;
      return { ...n, data: { ...n.data, liveCount: count } };
    });
  }, [rawNodes, liveStats]);

  // Mark edges leading INTO any wait node that's currently holding
  // customers as "flowing". The custom FlowingEdge component reads
  // `data.flowing` and switches to the emerald dashed + traveling-dot
  // visual — the GHL-style "wire is carrying contacts" effect.
  const edges = useMemo(() => {
    const byPath = liveStats?.byWaitPath || {};
    if (!byPath || Object.keys(byPath).length === 0) return rawEdges;
    // Build the set of action-node ids that are currently holding jobs.
    const liveTargetIds = new Set();
    for (const n of rawNodes) {
      if (n.type !== 'action' || !n.data?.path) continue;
      if (byPath[JSON.stringify(n.data.path)]) liveTargetIds.add(n.id);
    }
    if (liveTargetIds.size === 0) return rawEdges;
    return rawEdges.map((e) =>
      liveTargetIds.has(e.target)
        ? { ...e, data: { ...(e.data || {}), flowing: true } }
        : e,
    );
  }, [rawEdges, rawNodes, liveStats]);

  // Apply drag changes to nodes for live preview (xyflow expects controlled
  // nodes when onNodesChange is used).
  const [nodesLive, setNodesLive] = useState([]);
  useEffect(() => {
    setNodesLive(nodes);
  }, [nodes]);

  const handleNodesChange = useCallback(
    (changes) => {
      setNodesLive((nds) => applyNodeChanges(changes, nds));
      onNodesChange(changes);
    },
    [onNodesChange],
  );

  // ── Save ─────────────────────────────────────────────────────────────
  const save = async () => {
    if (!form.title.trim()) {
      toast.error('Title is required');
      return;
    }
    if (!form.triggers.length || !form.triggers[0].event) {
      toast.error('Add at least one trigger');
      return;
    }
    if (!form.actions.length) {
      toast.error('Add at least one step');
      return;
    }
    setSaving(true);
    try {
      const saved = editing
        ? await updateAutomation(id, form)
        : await createAutomation(form);
      toast.success(editing ? 'Saved' : 'Automation created');
      if (!editing) navigate(`/automations/flow/${saved.id}/edit`, { replace: true });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  // ── Drawer content selection ─────────────────────────────────────────
  let drawerContent = null;
  if (drawer === 'settings') {
    drawerContent = (
      <SettingsDrawer
        form={form}
        setField={setField}
        tagOptions={[...COMMON_TAGS, ...customTags]}
        segmentOptions={SEGMENT_OPTIONS}
        onClose={() => setDrawer(null)}
        automationId={editing ? id : null}
        onSave={save}
        saving={saving}
      />
    );
  } else if (drawer?.startsWith('trigger:')) {
    const idx = Number(drawer.split(':')[1]);
    drawerContent = (
      <TriggerDrawer
        triggerEvents={triggerEvents}
        trigger={form.triggers[idx]}
        triggerCount={form.triggers.length}
        audience={form.audience}
        tagOptions={[...COMMON_TAGS, ...customTags]}
        segmentOptions={SEGMENT_OPTIONS}
        onChange={(patch) => updateTrigger(idx, patch)}
        onAudienceField={(p, v) => setField(p, v)}
        onClose={() => setDrawer(null)}
      />
    );
  } else if (drawer?.startsWith('action:')) {
    // Only strip the leading "action:" prefix — the path itself can contain
    // colons (a multi-condition branch token is "branch:N"), so splitting on
    // every ':' would truncate the path at the first branch and resolve to the
    // switch node instead of the nested action.
    const path = drawer
      .slice('action:'.length)
      .split('.')
      .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
    const action = getActionAtPath(form.actions, path);
    drawerContent = action ? (
      <ActionDrawer
        action={action}
        path={path}
        templates={templates}
        coupons={coupons}
        senders={senders}
        onChange={(patch) => updateActionAt(path, patch)}
        onClose={() => setDrawer(null)}
        onDelete={() => deleteAction(path)}
        onRemoveBranch={(bIdx) => removeBranchAt(path, bIdx)}
        onTemplateChange={() =>
          fetchEmailTemplates().then((r) => setTemplates(r.items || []))
        }
      />
    ) : null;
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-2rem)] flex-col">
      <TopBar
        title={editing ? `Edit · ${form.title || 'Automation'}` : 'New automation'}
        subtitle="Visual flow builder · drag nodes to rearrange · click + or … to edit"
        right={
          <>
            <Link
              to="/automations"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <ArrowLeft size={13} /> Back
            </Link>
            <button
              onClick={() => setDrawer('settings')}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            >
              <Settings size={13} /> Settings
            </button>
            <button
              onClick={resetLayout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
              title="Discard custom positions and re-auto-layout"
            >
              <RefreshCw size={13} /> Reset layout
            </button>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={!!form.isActive}
                onChange={(e) => setField('isActive', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Active
            </label>
            <button
              onClick={save}
              disabled={saving}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow-md disabled:opacity-50"
            >
              <Save size={13} /> {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      />

      <div className="-mt-2 mb-3 flex flex-wrap items-center gap-2">
        <input
          value={form.title}
          onChange={(e) => setField('title', e.target.value)}
          placeholder="Automation title…"
          className="h-9 min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
        <input
          value={form.description}
          onChange={(e) => setField('description', e.target.value)}
          placeholder="Short description (optional)"
          className="h-9 min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>

      <LiveStatsBar stats={liveStats} editing={editing} />

      <div className="relative flex-1 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40">
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodesLive}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.3, maxZoom: 1.1 }}
            proOptions={{ hideAttribution: true }}
            nodesConnectable={false}
            nodesDraggable
            edgesFocusable={false}
            elementsSelectable
            selectNodesOnDrag={false}
            onNodesChange={handleNodesChange}
            onNodeClick={handleNodeClick}
            onPaneClick={handlePaneClick}
            panOnScroll
            zoomOnScroll={false}
            zoomOnPinch
            panOnDrag
            minZoom={0.4}
            maxZoom={1.5}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#cbd5e1" />
          </ReactFlow>
        </ReactFlowProvider>

        {drawer && (
          <>
            <div
              className="absolute inset-0 z-20 bg-slate-900/20 backdrop-blur-sm"
              onClick={() => setDrawer(null)}
            />
            <div className="absolute right-0 top-0 z-30 flex h-full w-full max-w-lg flex-col overflow-y-auto overflow-x-hidden border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              {drawerContent}
            </div>
          </>
        )}

        {pickerAt && (
          <ActionPicker
            onPick={(type) =>
              insertActionAt(pickerAt.parentPath, pickerAt.insertIndex, type)
            }
            onClose={() => setPickerAt(null)}
          />
        )}
      </div>
    </div>
  );
}

// ─── Action picker modal ──────────────────────────────────────────────────
function ActionPicker({ onPick, onClose }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Pick a step
          </h3>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {Object.entries(ACTION_META).map(([type, meta]) => {
            const Icon = meta.icon;
            const accent = ACCENTS[meta.accent];
            return (
              <button
                key={type}
                onClick={() => onPick(type)}
                className={clsx(
                  'flex items-start gap-2 rounded-xl border bg-white p-3 text-left transition dark:bg-slate-900',
                  accent.picker,
                )}
              >
                <Icon size={18} className="mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {meta.label}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {meta.description}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Drawers ──────────────────────────────────────────────────────────────
function DrawerHeader({ title, subtitle, onClose, accent = 'emerald' }) {
  const text = ACCENTS[accent]?.text || ACCENTS.emerald.text;
  return (
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="min-w-0">
        <div className={clsx('text-[10px] font-bold uppercase tracking-wider', text)}>
          {subtitle}
        </div>
        <div className="truncate text-base font-bold text-slate-900 dark:text-white">
          {title}
        </div>
      </div>
      <button
        onClick={onClose}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <X size={16} />
      </button>
    </div>
  );
}

function TriggerDrawer({
  trigger,
  triggerEvents,
  triggerCount,
  audience,
  tagOptions,
  segmentOptions,
  onChange,
  onAudienceField,
  onClose,
}) {
  if (!trigger) return null;
  const label =
    triggerEvents.find((t) => t.event === trigger.event)?.label || trigger.event;
  return (
    <>
      <DrawerHeader
        title={label}
        subtitle="Update trigger"
        onClose={onClose}
        accent="emerald"
      />
      <div className="space-y-4 p-5">
        <div>
          <FieldLabel>When this happens</FieldLabel>
          <select
            value={trigger.event}
            onChange={(e) => onChange({ event: e.target.value, params: {} })}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {triggerEvents.map((t) => (
              <option key={t.event} value={t.event}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {trigger.event === 'review_request_due' && (
          <NumberField
            label="Days after delivery"
            value={trigger.params?.daysAfter ?? 7}
            min={1}
            max={365}
            onChange={(v) =>
              onChange({ params: { ...(trigger.params || {}), daysAfter: v } })
            }
          />
        )}
        {trigger.event === 'customer_inactive' && (
          <NumberField
            label="Days without an order"
            value={trigger.params?.daysInactive ?? 60}
            min={7}
            max={730}
            onChange={(v) =>
              onChange({ params: { ...(trigger.params || {}), daysInactive: v } })
            }
          />
        )}
        {trigger.event === 'cart_abandoned' && (
          <NumberField
            label="Hours of cart inactivity"
            value={trigger.params?.hoursInactive ?? 3}
            min={1}
            max={168}
            onChange={(v) =>
              onChange({ params: { ...(trigger.params || {}), hoursInactive: v } })
            }
          />
        )}
        {trigger.event === 'calendar_event' && (
          <div>
            <FieldLabel>Event dates</FieldLabel>
            <HolidayPicker
              value={trigger.params?.dates || []}
              onChange={(dates) =>
                onChange({ params: { ...(trigger.params || {}), dates } })
              }
            />
          </div>
        )}

        {/* Lead-time picker — only shown for date-based triggers (the
            cron driving them knows how to shift the match date back by
            `daysBefore` days). Day-of (0) keeps the original behaviour. */}
        {trigger.event === 'recurring_date' && (
          <RecurringDateField
            params={trigger.params}
            onChange={(next) =>
              onChange({ params: { ...(trigger.params || {}), ...next } })
            }
          />
        )}

        {(trigger.event === 'child_birthday' ||
          trigger.event === 'calendar_event') && (
          <EventOffsetField
            event={trigger.event}
            value={trigger.params?.daysBefore ?? 0}
            onChange={(v) =>
              onChange({
                params: { ...(trigger.params || {}), daysBefore: v },
              })
            }
          />
        )}

        {/* Audience filter — same shared filter for every trigger in this
            automation. Surfacing it here so the trigger drawer has parity
            with the form-based builder. */}
        <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <div className="mb-2 flex items-center gap-2">
            <UsersIcon size={14} className="text-slate-500" />
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Audience filter
            </div>
          </div>
          <p className="mb-3 text-[11px] text-slate-500">
            Optional — empty means every customer the trigger fires for.
            {triggerCount > 1
              ? ' Shared across all triggers in this automation.'
              : ''}
          </p>

          <FieldLabel>Segments</FieldLabel>
          <div className="mb-3">
            <TagSelect
              value={audience.segments || []}
              onChange={(v) => onAudienceField('audience.segments', v)}
              options={segmentOptions}
              placeholder="Pick segments (empty = any)"
            />
          </div>

          <FieldLabel>Must have all tags</FieldLabel>
          <div className="mb-3">
            <TagSelect
              value={audience.includeTags || []}
              onChange={(v) => onAudienceField('audience.includeTags', v)}
              options={tagOptions}
              creatable
              placeholder="Search tags or type to create…"
            />
          </div>

          <FieldLabel>Must NOT have any of</FieldLabel>
          <div className="mb-3">
            <TagSelect
              value={audience.excludeTags || []}
              onChange={(v) => onAudienceField('audience.excludeTags', v)}
              options={tagOptions}
              creatable
              placeholder="Search tags or type to create…"
              accent="rose"
            />
          </div>

          <div className="mb-3 grid grid-cols-2 gap-2">
            <NumberField
              label="Min ★ rating"
              value={audience.minStarRating || 0}
              min={0}
              max={5}
              onChange={(v) => onAudienceField('audience.minStarRating', v)}
            />
            <NumberField
              label="Min lifetime orders"
              value={audience.minLifetimeOrders || 0}
              min={0}
              max={999}
              onChange={(v) => onAudienceField('audience.minLifetimeOrders', v)}
            />
          </div>

          <div className="mb-3">
            <ChildAudienceFields audience={audience} onField={onAudienceField} />
          </div>

          <label className="mt-1 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={!!audience.includeBlocked}
              onChange={(e) =>
                onAudienceField('audience.includeBlocked', e.target.checked)
              }
              className="h-4 w-4 rounded border-slate-300"
            />
            Include blocked customers
          </label>
          <label className="mt-1 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={!!audience.includeDeleted}
              onChange={(e) =>
                onAudienceField('audience.includeDeleted', e.target.checked)
              }
              className="h-4 w-4 rounded border-slate-300"
            />
            Include soft-deleted customers
          </label>
        </div>

        <p className="text-[11px] text-slate-500">
          Audience preview, test fire, and fire-all controls are in the{' '}
          <strong>Settings</strong> button at the top.
        </p>
      </div>
    </>
  );
}

function SettingsDrawer({
  form,
  setField,
  tagOptions,
  segmentOptions,
  onClose,
  automationId,
  onSave,
  saving,
}) {
  const toast = useToast();
  const dialog = useDialog();
  const [audiencePreview, setAudiencePreview] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [testCustomerId, setTestCustomerId] = useState('');
  const [busyPreview, setBusyPreview] = useState(false);
  const [busyTest, setBusyTest] = useState(false);
  const [busyFire, setBusyFire] = useState(false);

  // Load all customers (server caps at 500). For tenants larger than the
  // cap, the search input also debounces a server-side `q` query so the
  // operator can still find anyone by name / phone / email.
  useEffect(() => {
    fetchCustomers({ limit: 500 })
      .then((r) => setCustomers(r.items || []))
      .catch(() => {});
  }, []);

  // Auto-load the audience preview when the drawer opens (and an id is
  // available). The operator can still hit "Reload" to re-sync after
  // changing audience filters elsewhere.
  useEffect(() => {
    if (!automationId) return;
    setBusyPreview(true);
    previewAutomationAudience(automationId)
      .then((r) => setAudiencePreview(r))
      .catch(() => {})
      .finally(() => setBusyPreview(false));
  }, [automationId]);

  const doPreview = async () => {
    if (!automationId) {
      toast.error('Save the automation first to preview the audience');
      return;
    }
    setBusyPreview(true);
    try {
      const r = await previewAutomationAudience(automationId);
      setAudiencePreview(r);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusyPreview(false);
    }
  };

  // Test fire always sends to the chosen customer using the CURRENT
  // in-memory automation form — no save / active flag required. Audience
  // filtering is bypassed server-side. Waits are skipped so the whole
  // chain fires immediately and the operator can see the result.
  const doTestFire = async () => {
    if (!testCustomerId) {
      toast.error('Pick a customer to test fire to');
      return;
    }
    if (!form.actions?.length) {
      toast.error('Add at least one step to the automation first');
      return;
    }
    if (!form.triggers?.[0]?.event) {
      toast.error('Pick a trigger event first');
      return;
    }
    setBusyTest(true);
    try {
      const r = await testFireDraftAutomation(form, testCustomerId);
      toast.success(
        r.fired
          ? 'Test fired ✓ — check the recipient\'s inbox / logs'
          : 'Test ran but no action sent (channel disabled or template missing)',
      );
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusyTest(false);
    }
  };

  // Fire-for-audience hits a real-customers send. We make the operator
  // type the exact recipient count before we'll do it — copy/paste-proof
  // and impossible to bump by an accidental Enter / double-click.
  const doFireAll = async () => {
    if (!automationId) {
      toast.error('Save the automation first to fire for the audience');
      return;
    }
    const total = audiencePreview?.total ?? null;
    if (total === null) {
      toast.error('Click "Reload" first so you can see who you\'re firing for');
      return;
    }
    if (total === 0) {
      toast.error('Audience is empty — nothing to fire');
      return;
    }
    const typed = await dialog.prompt({
      title: `Fire for ${total} customer${total === 1 ? '' : 's'}?`,
      message:
        `This sends a REAL email / message to every customer in the list — ${total} send${total === 1 ? '' : 's'} right now. ` +
        `It cannot be undone, and recipients will see it in their inbox.\n\n` +
        `Type the number ${total} below to confirm.`,
      placeholder: String(total),
      confirmLabel: `Fire ${total} now`,
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (typed === null || typed === '' || String(typed).trim() !== String(total)) {
      if (typed !== null) {
        toast.error(`Number did not match (${typed} vs ${total}) — fire cancelled`);
      }
      return;
    }
    setBusyFire(true);
    try {
      const r = await fireAutomationForAll(automationId);
      toast.success(
        `Fired for ${r.fired} of ${r.audienceSize} customers`,
        { category: 'automations' },
      );
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusyFire(false);
    }
  };

  return (
    <>
      <DrawerHeader
        title="Settings & audience"
        subtitle="Automation"
        onClose={onClose}
        accent="emerald"
      />
      <div className="space-y-5 p-5">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-700">
          <UsersIcon size={14} className="text-slate-500" />
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Audience filter
          </div>
        </div>

        <div>
          <FieldLabel>Segments</FieldLabel>
          <TagSelect
            value={form.audience.segments || []}
            onChange={(v) => setField('audience.segments', v)}
            options={segmentOptions}
            placeholder="Pick segments (empty = any)"
          />
        </div>

        <div>
          <FieldLabel>Must have all tags</FieldLabel>
          <TagSelect
            value={form.audience.includeTags || []}
            onChange={(v) => setField('audience.includeTags', v)}
            options={tagOptions}
            creatable
            placeholder="Search tags or type to create…"
          />
        </div>

        <div>
          <FieldLabel>Must NOT have any of</FieldLabel>
          <TagSelect
            value={form.audience.excludeTags || []}
            onChange={(v) => setField('audience.excludeTags', v)}
            options={tagOptions}
            creatable
            placeholder="Search tags or type to create…"
            accent="rose"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label="Min ★ rating"
            value={form.audience.minStarRating || 0}
            min={0}
            max={5}
            onChange={(v) => setField('audience.minStarRating', v)}
          />
          <NumberField
            label="Min lifetime orders"
            value={form.audience.minLifetimeOrders || 0}
            min={0}
            max={999}
            onChange={(v) => setField('audience.minLifetimeOrders', v)}
          />
        </div>

        <ChildAudienceFields audience={form.audience} onField={setField} />

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={!!form.audience.includeBlocked}
              onChange={(e) => setField('audience.includeBlocked', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Include blocked customers
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={!!form.audience.includeDeleted}
              onChange={(e) => setField('audience.includeDeleted', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Include soft-deleted customers
          </label>
        </div>

        <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Audience members
            </div>
            <button
              onClick={doPreview}
              disabled={busyPreview || !automationId}
              title={
                !automationId
                  ? 'Save the automation first to preview'
                  : 'Reload from server'
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <UsersIcon size={11} /> {busyPreview ? 'Loading…' : 'Reload'}
            </button>
          </div>
          {!automationId && (
            <p className="mb-3 text-[11px] text-slate-500">
              Save the automation first to load + edit its audience.
            </p>
          )}
          {audiencePreview && (
            <AudienceEditor
              preview={audiencePreview}
              customers={customers}
              setCustomers={setCustomers}
              includeIds={form.audienceOverrides?.includeIds || []}
              excludeIds={form.audienceOverrides?.excludeIds || []}
              onRemove={(c) => {
                // Filter-matched customer → push to excludeIds.
                // Manually-added customer → drop from includeIds.
                if (c.source === 'manual') {
                  setField(
                    'audienceOverrides.includeIds',
                    (form.audienceOverrides?.includeIds || []).filter(
                      (id) => id !== c.id,
                    ),
                  );
                } else {
                  const next = [
                    ...(form.audienceOverrides?.excludeIds || []),
                  ];
                  if (!next.includes(c.id)) next.push(c.id);
                  setField('audienceOverrides.excludeIds', next);
                }
                // Optimistic — drop from local preview so the UI feels
                // immediate. A Reload click will re-sync from server.
                setAudiencePreview((p) => ({
                  ...p,
                  items: (p.items || []).filter((x) => x.id !== c.id),
                  total: Math.max(0, (p.total || 1) - 1),
                }));
              }}
              onAdd={(customer) => {
                if (!customer?.id) return;
                const incNext = [
                  ...(form.audienceOverrides?.includeIds || []),
                ];
                if (!incNext.includes(customer.id)) incNext.push(customer.id);
                setField('audienceOverrides.includeIds', incNext);
                // Also drop from excludes if they were excluded previously
                const exc = (
                  form.audienceOverrides?.excludeIds || []
                ).filter((id) => id !== customer.id);
                setField('audienceOverrides.excludeIds', exc);
                // Optimistic — append locally with the manual source tag.
                setAudiencePreview((p) => {
                  const has = (p.items || []).some(
                    (x) => x.id === customer.id,
                  );
                  if (has) return p;
                  return {
                    ...p,
                    items: [
                      ...(p.items || []),
                      { ...customer, source: 'manual' },
                    ],
                    total: (p.total || 0) + 1,
                  };
                });
              }}
            />
          )}
          <p className="my-3 text-[11px] text-slate-500">
            Changes to the audience save when you click <strong>Save</strong> on the automation.
          </p>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Manual fire
          </div>

          <FieldLabel>Test fire for a single customer</FieldLabel>
          <div className="mb-2 flex items-start gap-2">
            <CustomerPicker
              customers={customers}
              setCustomers={setCustomers}
              value={testCustomerId}
              onChange={setTestCustomerId}
            />
            <button
              onClick={doTestFire}
              disabled={busyTest || !testCustomerId}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-500 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
            >
              <Play size={12} /> Test
            </button>
          </div>
          <div className="flex gap-2">
            {/* Save lives here too so the operator can persist edits
                without scrolling back up to the topbar — especially
                useful right before firing. */}
            <button
              onClick={onSave}
              disabled={saving}
              title="Persist the current automation to the server"
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <Save size={12} /> {saving ? 'Saving…' : 'Save automation'}
            </button>
            <button
              onClick={doFireAll}
              disabled={busyFire}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
            >
              <Send size={12} /> {busyFire ? 'Firing…' : 'Fire for audience'}
            </button>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            "Fire all" sends to every matching customer right now — use it sparingly.
          </p>
        </div>
      </div>
    </>
  );
}

function ActionDrawer({
  action,
  path,
  templates,
  coupons,
  senders,
  onChange,
  onClose,
  onDelete,
  onRemoveBranch,
  onTemplateChange,
}) {
  const [templateModal, setTemplateModal] = useState(null);
  // Read-only preview of the selected template — opens a sandboxed
  // iframe so the operator can sanity-check the rendered HTML before
  // sending. Distinct from `templateModal` (the editor) so peeking
  // doesn't put the template into edit mode.
  const [previewing, setPreviewing] = useState(null);
  if (!action) return null;
  const meta = ACTION_META[action.type] || ACTION_META['send-email'];
  const channel =
    action.type === 'send-email'
      ? 'email'
      : action.type === 'send-whatsapp'
        ? 'whatsapp'
        : action.type === 'send-facebook'
          ? 'facebook'
          : action.type === 'send-sms'
            ? 'sms'
            : null;
  const channelTemplates = channel
    ? templates.filter((t) => (t.channel || 'email') === channel)
    : [];
  const selectedTemplate = action.templateId
    ? channelTemplates.find((t) => t.id === action.templateId)
    : null;
  const stepLabel = path
    .map((p) => {
      if (typeof p === 'number') return p + 1;
      if (p === 'yes') return 'yes →';
      if (p === 'no') return 'no →';
      if (p === 'default') return 'default →';
      // multi-condition branch token 'branch:N' → 1-based "branch N →".
      if (typeof p === 'string' && p.startsWith('branch:'))
        return `branch ${Number(p.slice('branch:'.length)) + 1} →`;
      return String(p);
    })
    .join(' ');

  return (
    <>
      <DrawerHeader
        title={meta.label}
        subtitle={`Step ${stepLabel}`}
        onClose={onClose}
        accent={meta.accent}
      />
      <div className="flex-1 space-y-4 p-5">
        {(action.type === 'send-email' ||
          action.type === 'send-whatsapp' ||
          action.type === 'send-facebook' ||
          action.type === 'send-sms') && (
          <>
            {action.type === 'send-email' && (
              <SenderField action={action} senders={senders} onChange={onChange} />
            )}

            {action.type !== 'send-facebook' && (
              <RecipientField action={action} onChange={onChange} />
            )}

            <div>
              <FieldLabel>Template</FieldLabel>
              <TemplatePicker
                value={action.templateId || ''}
                templates={channelTemplates}
                onChange={(id) => onChange({ templateId: id || null })}
                onPreview={(id) =>
                  setPreviewing(channelTemplates.find((t) => t.id === id))
                }
                onEdit={(id) => setTemplateModal({ mode: 'edit', id })}
                onCreate={() => setTemplateModal({ mode: 'create' })}
              />
            </div>

            {!action.templateId && action.type === 'send-email' && (
              <>
                <div>
                  <FieldLabel>Subject</FieldLabel>
                  <input
                    value={action.inlineSubject || ''}
                    onChange={(e) => onChange({ inlineSubject: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <VariableReference />
                <div>
                  <FieldLabel>HTML body</FieldLabel>
                  <textarea
                    value={action.inlineBody || ''}
                    onChange={(e) => onChange({ inlineBody: e.target.value })}
                    rows={10}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            {!action.templateId &&
              (action.type === 'send-whatsapp' ||
                action.type === 'send-facebook' ||
                action.type === 'send-sms') && (
                <div>
                  <FieldLabel>Message body</FieldLabel>
                  <textarea
                    value={action.messageBody || ''}
                    onChange={(e) => onChange({ messageBody: e.target.value })}
                    rows={6}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    placeholder="Hi {{customerFirstName}}, …"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    {action.type === 'send-whatsapp'
                      ? 'Sends via your connected WhatsApp Business number (Settings → Messaging). If WhatsApp isn’t configured yet, runs log as skipped.'
                      : action.type === 'send-facebook'
                        ? 'Facebook Messenger sending isn’t wired to a provider yet — runs log as skipped.'
                        : 'SMS sending isn’t wired to a provider yet — runs log as skipped (logged for record-keeping).'}
                  </p>
                </div>
              )}
          </>
        )}

        {action.type === 'create-coupon' && (
          <>
            <div>
              <FieldLabel>Coupon</FieldLabel>
              <CouponPicker
                value={action.couponTemplateId || ''}
                coupons={coupons}
                onChange={(id) => onChange({ couponTemplateId: id || null })}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              {(() => {
                const c = coupons.find((c) => c.id === action.couponTemplateId);
                if (!c) {
                  return 'Pick a coupon created on the Coupons page. Its own settings decide what happens here.';
                }
                return c.popupCodeMode === 'unique'
                  ? `Every customer gets their own one-time code cloned from ${c.code} (or their existing one, if this already ran for them before).`
                  : `Every customer gets the same code — ${c.code} — straight from this coupon.`;
              })()}
            </p>
            <p className="text-[11px] text-slate-500">
              Populates <code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">{'{{couponCode}}'}</code>{' '}
              and <code className="rounded bg-slate-100 px-1 py-0.5 font-mono dark:bg-slate-800">{'{{discount}}'}</code> for
              any send-email / send-WhatsApp / send-SMS step later in this chain.
            </p>
            <Link
              to="/coupons"
              target="_blank"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Manage coupons →
            </Link>
          </>
        )}

        {action.type === 'wait' && (
          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="Wait for"
              value={action.waitValue || 0}
              min={0}
              max={9999}
              onChange={(v) => onChange({ waitValue: v })}
            />
            <div>
              <FieldLabel>Unit</FieldLabel>
              <select
                value={action.waitUnit || 'hour'}
                onChange={(e) => onChange({ waitUnit: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="minute">Minutes</option>
                <option value="hour">Hours</option>
                <option value="day">Days</option>
              </select>
            </div>
          </div>
        )}

        {action.type === 'condition' && (
          <>
            <div>
              <FieldLabel>
                If field
                <InfoIcon
                  help={`What each field checks:\n\n${summariseHelp(FIELD_HELP)}`}
                />
              </FieldLabel>
              <select
                value={action.conditionField || ''}
                onChange={(e) =>
                  onChange(
                    conditionFieldChangePatch(
                      e.target.value,
                      action.conditionOp,
                      action.conditionValue,
                    ),
                  )
                }
                title={
                  FIELD_HELP[action.conditionField] ||
                  'Pick what to check on the customer / order / baby.'
                }
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">— Pick a field —</option>
                <optgroup label="Customer">
                  <option value="customer.segment" title={FIELD_HELP['customer.segment']}>
                    Customer segment
                  </option>
                  <option value="customer.starRating" title={FIELD_HELP['customer.starRating']}>
                    Customer star rating
                  </option>
                  <option value="customer.totalOrders" title={FIELD_HELP['customer.totalOrders']}>
                    Customer total orders
                  </option>
                  <option value="customer.completedOrders" title={FIELD_HELP['customer.completedOrders']}>
                    Customer completed orders
                  </option>
                  <option value="customer.totalSpent" title={FIELD_HELP['customer.totalSpent']}>
                    Customer total spent
                  </option>
                  <option value="customer.cancelRate" title={FIELD_HELP['customer.cancelRate']}>
                    Customer cancel rate
                  </option>
                </optgroup>
                <optgroup label="Order">
                  <option value="order.total" title={FIELD_HELP['order.total']}>
                    Order total
                  </option>
                  <option value="order.status" title={FIELD_HELP['order.status']}>
                    Order status
                  </option>
                </optgroup>
                <optgroup label="Baby / child">
                  <option value="child.ageMonths" title={FIELD_HELP['child.ageMonths']}>
                    Baby age (months)
                  </option>
                  <option value="child.ageYears" title={FIELD_HELP['child.ageYears']}>
                    Baby age (years)
                  </option>
                  <option value="child.gender" title={FIELD_HELP['child.gender']}>
                    Baby gender
                  </option>
                  <option value="child.count" title={FIELD_HELP['child.count']}>
                    Number of children on file
                  </option>
                </optgroup>
              </select>
              {/* Inline guidance for age fields — explains how the
                  fallback rule picks which child to evaluate, so the
                  operator isn't surprised that order-event automations
                  target the customer's oldest baby. */}
              {(action.conditionField === 'child.ageMonths' ||
                action.conditionField === 'child.ageYears' ||
                action.conditionField === 'child.gender' ||
                action.conditionField === 'child.count') && (
                <p className="mt-1 text-[11px] text-slate-500">
                  Uses the trigger's child when available (e.g. the
                  birthday job's specific kid); otherwise falls back to
                  the customer's <strong>oldest child on file</strong>.
                  Customers with no children always fail child.* checks.
                </p>
              )}
            </div>
            {(() => {
              // Operator + value editor adapts to the selected field's
              // type. Numeric → numeric input + >/< allowed. Enum
              // (gender / segment / status) → dropdown picker, no >/<.
              const fld = action.conditionField;
              const isNumeric = NUMERIC_FIELDS.has(fld);
              const enumOptions = ENUM_VALUE_OPTIONS[fld];
              return (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <FieldLabel>
                      Operator
                      <InfoIcon
                        help={`What each operator does:\n\n${Object.entries(
                          OP_HELP,
                        )
                          .map(([k, v]) => `• ${k} — ${v}`)
                          .join('\n')}`}
                      />
                    </FieldLabel>
                    <select
                      value={action.conditionOp || ''}
                      onChange={(e) =>
                        onChange({ conditionOp: e.target.value })
                      }
                      title={
                        OP_HELP[action.conditionOp] ||
                        'Pick how to compare the field to the value.'
                      }
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      <option value="eq" title={OP_HELP.eq}>
                        equals
                      </option>
                      <option value="neq" title={OP_HELP.neq}>
                        not equals
                      </option>
                      {isNumeric && (
                        <option value="gt" title={OP_HELP.gt}>
                          greater than
                        </option>
                      )}
                      {isNumeric && (
                        <option value="lt" title={OP_HELP.lt}>
                          less than
                        </option>
                      )}
                      {!isNumeric && (
                        <option value="contains" title={OP_HELP.contains}>
                          contains
                        </option>
                      )}
                      <option value="in" title={OP_HELP.in}>
                        in (comma list)
                      </option>
                    </select>
                  </div>
                  <div>
                    <FieldLabel>
                      Value
                      {fld === 'child.ageMonths' && ' (months)'}
                      {fld === 'child.ageYears' && ' (years)'}
                    </FieldLabel>
                    {enumOptions ? (
                      <select
                        value={action.conditionValue || ''}
                        onChange={(e) =>
                          onChange({ conditionValue: e.target.value })
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="">— Pick —</option>
                        {enumOptions.map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={isNumeric ? 'number' : 'text'}
                        min={isNumeric ? '0' : undefined}
                        step={isNumeric ? '1' : undefined}
                        placeholder={
                          fld === 'child.ageMonths'
                            ? 'e.g. 6'
                            : fld === 'child.ageYears'
                              ? 'e.g. 2'
                              : ''
                        }
                        value={action.conditionValue || ''}
                        onChange={(e) =>
                          onChange({ conditionValue: e.target.value })
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    )}
                  </div>
                </div>
              );
            })()}
            <p className="text-[11px] text-slate-500">
              Two branches appear on the canvas. Add steps to each by clicking the + below the
              "IF YES" or "IF NO" label.
            </p>
          </>
        )}

        {action.type === 'multi-condition' && (
          <>
            <div>
              <FieldLabel>Branches</FieldLabel>
              <p className="mb-2 text-[11px] text-slate-500">
                Each branch has its own condition. They're evaluated
                top-to-bottom — the FIRST matching branch runs. When
                none match, the <strong>Default</strong> column runs.
                Tip for age ranges: order branches from{' '}
                <em>youngest → oldest</em> so each branch implicitly
                excludes the ones below it.
              </p>
              <p className="mb-2 text-[11px] text-amber-700 dark:text-amber-400">
                The name box is only a label for the canvas &mdash; it never
                affects who matches. Use <code>&lt;</code> for &ldquo;under
                N&rdquo; and <code>=</code> for &ldquo;exactly N&rdquo;.
              </p>
              <ul className="space-y-2">
                {(action.branches || []).map((b, bIdx) => (
                  <li
                    key={b.branchId || bIdx}
                    className="rounded-lg border border-violet-200 bg-violet-50/40 p-2 dark:border-violet-900/50 dark:bg-violet-950/20"
                  >
                    <div className="flex items-center gap-1">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-violet-500 text-[10px] font-bold text-white">
                        {bIdx + 1}
                      </span>
                      {/* Free-text NAME only — it labels the column on the
                          canvas and has no effect on matching. The rule
                          below is what actually runs, and the two can
                          disagree (a branch called "Under 6 months"
                          holding `= 6`), so say so plainly here. */}
                      <input
                        value={b.label || ''}
                        placeholder={`Branch ${bIdx + 1} name (label only)`}
                        title={'Just a name for the canvas - the condition below decides who matches.'}
                        onChange={(e) => {
                          const next = [...(action.branches || [])];
                          next[bIdx] = { ...next[bIdx], label: e.target.value };
                          onChange({ branches: next });
                        }}
                        className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => onRemoveBranch(bIdx)}
                        title="Remove branch"
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    {(() => {
                      const fld = b.conditionField || '';
                      const isNumeric = NUMERIC_FIELDS.has(fld);
                      const enumOptions = ENUM_VALUE_OPTIONS[fld];
                      const update = (patch) => {
                        const next = [...(action.branches || [])];
                        next[bIdx] = { ...next[bIdx], ...patch };
                        onChange({ branches: next });
                      };
                      // Operator menu adapts to the field type so the
                      // operator can't pick `gender > 12` (which would
                      // silently match nothing).
                      const opOptions = [
                        { value: 'eq', label: '=' },
                        { value: 'neq', label: '≠' },
                        ...(isNumeric
                          ? [
                              { value: 'gt', label: '>' },
                              { value: 'lt', label: '<' },
                            ]
                          : [{ value: 'contains', label: 'contains' }]),
                        { value: 'in', label: 'in' },
                      ];
                      return (
                        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                          <div className="flex items-center gap-1">
                            <select
                              value={fld}
                              onChange={(e) =>
                                update(
                                  conditionFieldChangePatch(
                                    e.target.value,
                                    b.conditionOp,
                                    b.conditionValue,
                                  ),
                                )
                              }
                              title={
                                FIELD_HELP[fld] ||
                                'Pick what to check on the customer / order / baby.'
                              }
                              className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            >
                              <option value="">— field —</option>
                              <optgroup label="Baby">
                                <option
                                  value="child.ageMonths"
                                  title={FIELD_HELP['child.ageMonths']}
                                >
                                  Age (months)
                                </option>
                                <option
                                  value="child.ageYears"
                                  title={FIELD_HELP['child.ageYears']}
                                >
                                  Age (years)
                                </option>
                                <option
                                  value="child.gender"
                                  title={FIELD_HELP['child.gender']}
                                >
                                  Gender
                                </option>
                                <option
                                  value="child.count"
                                  title={FIELD_HELP['child.count']}
                                >
                                  Number of children
                                </option>
                              </optgroup>
                              <optgroup label="Customer">
                                <option
                                  value="customer.segment"
                                  title={FIELD_HELP['customer.segment']}
                                >
                                  Segment
                                </option>
                                <option
                                  value="customer.starRating"
                                  title={FIELD_HELP['customer.starRating']}
                                >
                                  Star rating
                                </option>
                                <option
                                  value="customer.totalOrders"
                                  title={FIELD_HELP['customer.totalOrders']}
                                >
                                  Total orders
                                </option>
                                <option
                                  value="customer.totalSpent"
                                  title={FIELD_HELP['customer.totalSpent']}
                                >
                                  Total spent
                                </option>
                                <option
                                  value="customer.cancelRate"
                                  title={FIELD_HELP['customer.cancelRate']}
                                >
                                  Cancel rate
                                </option>
                              </optgroup>
                              <optgroup label="Order">
                                <option
                                  value="order.total"
                                  title={FIELD_HELP['order.total']}
                                >
                                  Total
                                </option>
                                <option
                                  value="order.status"
                                  title={FIELD_HELP['order.status']}
                                >
                                  Status
                                </option>
                              </optgroup>
                            </select>
                            <InfoIcon
                              help={`What each field checks:\n\n${summariseHelp(FIELD_HELP)}`}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="flex items-center gap-1">
                              <select
                                value={b.conditionOp || ''}
                                onChange={(e) =>
                                  update({ conditionOp: e.target.value })
                                }
                                title={
                                  OP_HELP[b.conditionOp] ||
                                  'Pick how to compare the field to the value.'
                                }
                                className="h-8 flex-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="">op</option>
                                {opOptions.map((o) => (
                                  <option
                                    key={o.value}
                                    value={o.value}
                                    title={OP_HELP[o.value]}
                                  >
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                              <InfoIcon
                                help={`What each operator does:\n\n${Object.entries(
                                  OP_HELP,
                                )
                                  .map(([k, v]) => `• ${k} — ${v}`)
                                  .join('\n')}`}
                              />
                            </div>
                            {enumOptions ? (
                              <select
                                value={b.conditionValue || ''}
                                onChange={(e) =>
                                  update({ conditionValue: e.target.value })
                                }
                                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              >
                                <option value="">— pick —</option>
                                {enumOptions.map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={isNumeric ? 'number' : 'text'}
                                min={isNumeric ? '0' : undefined}
                                step={isNumeric ? '1' : undefined}
                                value={b.conditionValue || ''}
                                placeholder={
                                  fld === 'child.ageMonths'
                                    ? 'e.g. 6'
                                    : fld === 'child.ageYears'
                                      ? 'e.g. 2'
                                      : 'value'
                                }
                                onChange={(e) =>
                                  update({ conditionValue: e.target.value })
                                }
                                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-[11px] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => {
                  const next = [...(action.branches || [])];
                  next.push({
                    branchId: `n_${Math.random()
                      .toString(36)
                      .slice(2, 10)}`,
                    label: `Branch ${next.length + 1}`,
                    conditionField: 'child.ageMonths',
                    conditionOp: 'lt',
                    conditionValue: '12',
                    actions: [],
                  });
                  onChange({ branches: next });
                }}
                className="mt-2 inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-white px-2 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-50 dark:border-violet-700 dark:bg-slate-900 dark:text-violet-300"
              >
                <Plus size={12} /> Add branch
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Each branch + a "Default" column appear on the canvas. Add
              steps under each label with its <code>+</code> button.
              Deleting a branch here also removes its column from the
              canvas (sub-actions are dropped).
            </p>
          </>
        )}

        <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
          <button
            onClick={onDelete}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
          >
            <Trash2 size={14} /> Delete this step
          </button>
        </div>
      </div>

      {templateModal && (
        <TemplateModal
          mode={templateModal.mode}
          templateId={templateModal.id}
          channel={channel}
          templates={templates}
          onClose={() => setTemplateModal(null)}
          onSaved={async (saved) => {
            setTemplateModal(null);
            await onTemplateChange?.();
            onChange({ templateId: saved.id });
          }}
        />
      )}

      {previewing && (
        <TemplatePreviewModal
          template={previewing}
          onClose={() => setPreviewing(null)}
          onEdit={() => {
            setTemplateModal({ mode: 'edit', id: previewing.id });
            setPreviewing(null);
          }}
        />
      )}
    </>
  );
}

// Searchable template picker — replaces the old native <select>.
// Shows the entire (channel-filtered) catalogue with kind chips, an
// always-visible search box, and Edit + New action buttons. Closes
// on selection, on Escape, or on outside-click.
function TemplatePicker({ value, templates, onChange, onEdit, onCreate, onPreview }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const selected = templates.find((t) => t.id === value) || null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) => {
      const hay = `${t.name || ''} ${t.kind || ''} ${t.subject || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [templates, query]);

  // Outside-click + Escape close the panel. Re-focus the search box
  // on every open so the operator can start typing immediately.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    inputRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-stretch gap-2">
        <div ref={wrapRef} className="relative flex-1 min-w-0">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <span className="min-w-0 flex-1 truncate">
              {selected ? (
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium">{selected.name}</span>
                  <KindChip kind={selected.kind} />
                </span>
              ) : (
                <span className="text-slate-500">— Inline content —</span>
              )}
            </span>
            <ChevronsUpDown size={14} className="shrink-0 text-slate-400" />
          </button>

          {open && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
              <div className="border-b border-slate-200 p-2 dark:border-slate-700">
                <div className="relative">
                  <Search
                    size={12}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${templates.length} template${templates.length === 1 ? '' : 's'}…`}
                    className="h-8 w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto p-1">
                <button
                  type="button"
                  onClick={() => pick('')}
                  className={clsx(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition',
                    !value
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                  )}
                >
                  <span className="italic">— Inline content (write below) —</span>
                  {!value && <Check size={12} />}
                </button>
                {filtered.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-slate-500">
                    No templates match "{query}".
                  </div>
                ) : (
                  filtered.map((t) => {
                    const active = t.id === value;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => pick(t.id)}
                        className={clsx(
                          'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition',
                          active
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                              {t.name}
                            </span>
                            <KindChip kind={t.kind} />
                            {t.isActive === false && (
                              <span className="rounded-full bg-slate-200 px-1.5 py-0 text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                                Off
                              </span>
                            )}
                          </div>
                          {t.subject && (
                            <div className="mt-0.5 truncate text-[10px] text-slate-500">
                              {t.subject}
                            </div>
                          )}
                        </div>
                        {active && (
                          <Check size={12} className="mt-0.5 shrink-0" />
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
        {selected && onPreview && (
          <button
            type="button"
            onClick={() => onPreview(selected.id)}
            title="Preview rendered template"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-violet-300 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-700/60 dark:bg-violet-950/30 dark:text-violet-300 dark:hover:bg-violet-950/50"
          >
            <Eye size={14} />
          </button>
        )}
        {selected && (
          <button
            type="button"
            onClick={() => onEdit(selected.id)}
            title="Edit this template"
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <PencilLine size={12} /> Edit
          </button>
        )}
        <button
          type="button"
          onClick={onCreate}
          title="Create a new template for this channel"
          className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-white shadow"
        >
          <Plus size={12} /> New
        </button>
      </div>
    </div>
  );
}

function couponValueLabel(c) {
  if (c.type === 'free_shipping') return 'Free shipping';
  if (c.type === 'percentage') return `${c.value}% off`;
  return `৳${c.value} off`;
}

// Select-only — unlike TemplatePicker, there's no "inline" fallback (a
// create-coupon action always needs a real coupon) and no new/edit-inline
// flow; coupons are created on the Coupons page (linked below the picker
// in ActionDrawer) so this stays a simple search + pick.
function CouponPicker({ value, coupons, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const selected = coupons.find((c) => c.id === value) || null;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return coupons;
    return coupons.filter((c) => {
      const hay = `${c.code || ''} ${c.description || ''} ${c.type || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [coupons, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    inputRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (id) => {
    onChange(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left text-sm transition hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      >
        <span className="min-w-0 flex-1 truncate">
          {selected ? (
            <span className="flex items-center gap-1.5">
              <span className="truncate font-mono font-medium">{selected.code}</span>
              <span className="shrink-0 text-[10px] text-slate-500">
                {couponValueLabel(selected)} ·{' '}
                {selected.popupCodeMode === 'unique' ? 'unique per person' : 'shared code'}
              </span>
            </span>
          ) : (
            <span className="text-slate-500">— Pick a coupon —</span>
          )}
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
          <div className="border-b border-slate-200 p-2 dark:border-slate-700">
            <div className="relative">
              <Search
                size={12}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${coupons.length} coupon${coupons.length === 1 ? '' : 's'}…`}
                className="h-8 w-full rounded-md border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
          <div className="max-h-64 overflow-y-auto p-1">
            {coupons.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                No coupons yet — create one on the Coupons page first.
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">
                No coupons match "{query}".
              </div>
            ) : (
              filtered.map((c) => {
                const active = c.id === value;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => pick(c.id)}
                    className={clsx(
                      'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition',
                      active
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-xs font-medium text-slate-800 dark:text-slate-100">
                          {c.code}
                        </span>
                        {c.isActive === false && (
                          <span className="rounded-full bg-slate-200 px-1.5 py-0 text-[9px] font-bold uppercase tracking-wide text-slate-500 dark:bg-slate-700 dark:text-slate-300">
                            Off
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-500">
                        {couponValueLabel(c)} ·{' '}
                        {c.popupCodeMode === 'unique' ? 'unique per person' : 'shared code'}
                      </div>
                    </div>
                    {active && <Check size={12} className="mt-0.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Read-only preview of an existing template — renders the HTML body
// inside a sandboxed iframe so the template's own styles can't leak
// into the app shell, and the app's styles can't influence what the
// recipient will see. Subject sits in the header.
function TemplatePreviewModal({ template, onClose, onEdit }) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-violet-500/30 dark:text-violet-300">
                <Eye size={11} /> Preview
              </span>
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {template.name}
              </h3>
              <KindChip kind={template.kind} />
            </div>
            {template.subject && (
              <p className="mt-1 truncate text-xs text-slate-500">
                <span className="font-semibold">Subject:</span> {template.subject}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close preview"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-[300px] flex-1 overflow-hidden bg-slate-50 p-3 dark:bg-slate-950">
          <iframe
            title={`Preview: ${template.name}`}
            srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;line-height:1.5;padding:16px;margin:0;background:#fff;}img{max-width:100%;height:auto;}a{color:#0ea5e9;}</style></head><body>${template.body || '<p style="color:#94a3b8">(empty body)</p>'}</body></html>`}
            sandbox=""
            className="h-[60vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
            >
              <PencilLine size={12} /> Edit
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function KindChip({ kind }) {
  if (!kind) return null;
  return (
    <span className="inline-flex shrink-0 rounded-full bg-slate-100 px-1.5 py-0 text-[9px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
      {kind.replace(/_/g, ' ')}
    </span>
  );
}

function TemplateModal({ mode, templateId, channel, templates, onClose, onSaved }) {
  const toast = useToast();
  const existing = templateId ? templates.find((t) => t.id === templateId) : null;
  const [form, setForm] = useState(() => ({
    name: existing?.name || '',
    subject: existing?.subject || '',
    body: existing?.body || '',
    kind: existing?.kind || 'custom',
    channel: existing?.channel || channel || 'email',
    isActive: existing?.isActive !== false,
  }));
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  // Inline test-send — only enabled in edit mode (we need a saved
  // template id to POST to). `testTo` persists across re-renders so
  // the operator doesn't lose the address while typing the body.
  const [testTo, setTestTo] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const needsSubject = form.channel === 'email';

  const save = async () => {
    if (!form.name.trim()) return toast.error('Name is required');
    if (!form.body.trim()) return toast.error('Body is required');
    if (needsSubject && !form.subject.trim())
      return toast.error('Subject is required for email');
    setBusy(true);
    try {
      const saved =
        mode === 'edit'
          ? await updateEmailTemplate(templateId, form)
          : await createEmailTemplate(form);
      toast.success(mode === 'edit' ? 'Template updated' : 'Template created');
      onSaved(saved);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  // Send a rendered test of the CURRENTLY-SAVED template (we don't
  // include unsaved edits — the operator should hit Save first so
  // there's a single source of truth). Backend's `test-send` uses
  // `sampleTemplateVars` to merge realistic stub data in.
  const sendTest = async () => {
    if (!/.+@.+\..+/.test(testTo.trim())) {
      return toast.error('Enter a valid email address');
    }
    setTestBusy(true);
    try {
      await testSendEmailTemplate(templateId, testTo.trim());
      toast.success(`Test email sent to ${testTo.trim()}`);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {mode === 'edit' ? 'Edit template' : `New ${form.channel} template`}
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>Name</FieldLabel>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <FieldLabel>Channel</FieldLabel>
              <select
                value={form.channel}
                onChange={(e) => setForm({ ...form, channel: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="email">Email</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="facebook">Facebook</option>
              </select>
            </div>
          </div>
          {needsSubject && (
            <div>
              <FieldLabel>Subject</FieldLabel>
              <input
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          )}
          <VariableReference />
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <FieldLabel>{needsSubject ? 'HTML body' : 'Message body'}</FieldLabel>
              {needsSubject && (
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-600 hover:underline dark:text-violet-400"
                >
                  {showPreview ? (
                    <>
                      <EyeOff size={11} /> Hide preview
                    </>
                  ) : (
                    <>
                      <Eye size={11} /> Show preview
                    </>
                  )}
                </button>
              )}
            </div>
            <textarea
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
              rows={needsSubject ? 12 : 6}
              className={clsx(
                'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100',
                needsSubject ? 'font-mono text-xs' : 'text-sm',
              )}
              placeholder={
                needsSubject
                  ? '<h1>Hello {{customerFirstName}}</h1>'
                  : 'Hi {{customerFirstName}}, …'
              }
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Paste a variable from above with one click — they're swapped in at send time.
            </p>
            {showPreview && needsSubject && (
              <div className="mt-2 overflow-hidden rounded-lg border border-violet-200 bg-slate-50 dark:border-violet-700/60 dark:bg-slate-950">
                <div className="flex items-center gap-1.5 border-b border-violet-200 bg-violet-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700 dark:border-violet-700/60 dark:bg-violet-950/40 dark:text-violet-300">
                  <Eye size={11} /> Live preview · variables left un-substituted
                </div>
                <iframe
                  title="Template preview"
                  srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#0f172a;line-height:1.5;padding:16px;margin:0;background:#fff;}img{max-width:100%;height:auto;}a{color:#0ea5e9;}</style></head><body>${form.body || '<p style="color:#94a3b8">(empty body)</p>'}</body></html>`}
                  sandbox=""
                  className="h-72 w-full bg-white"
                />
              </div>
            )}
          </div>

          {/* Test-send — only available once the template has an id.
              For a brand-new template the operator needs to hit Save
              first; we show a hint instead of the form so the
              affordance is still visible. */}
          {needsSubject && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-700/60 dark:bg-sky-950/30">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                <Send size={11} /> Send test email
              </div>
              {mode === 'edit' ? (
                <>
                  <p className="mb-2 text-[11px] text-sky-700/80 dark:text-sky-300/80">
                    Sends the SAVED version of this template (so hit Save first if you've edited). Sample customer / order data is merged in so it looks like a real send.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      value={testTo}
                      onChange={(e) => setTestTo(e.target.value)}
                      placeholder="you@example.com"
                      className="h-9 flex-1 rounded-lg border border-sky-200 bg-white px-3 text-xs dark:border-sky-700/60 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={sendTest}
                      disabled={testBusy || !testTo.trim()}
                      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white shadow hover:bg-sky-700 disabled:opacity-50"
                    >
                      {testBusy ? (
                        <Spinner size={11} />
                      ) : (
                        <Send size={11} />
                      )}
                      {testBusy ? 'Sending…' : 'Send test'}
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-sky-700/80 dark:text-sky-300/80">
                  Save the template first — test send needs a saved template id to render against.
                </p>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          <button
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            onClick={save}
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
          >
            <Save size={12} /> {busy ? 'Saving…' : 'Save template'}
          </button>
        </div>
      </div>
    </div>
  );
}

// "Send from" picker on send-email steps: the store's main email (default)
// or one of the extra sender emails from Email → Settings. A step whose
// sender was since deleted sends from the main email — said so here.
function SenderField({ action, senders, onChange }) {
  const items = senders?.items || [];
  const main = senders?.main;
  const selectedId = action.senderId || '';
  const missing = selectedId && !items.some((s) => s.id === selectedId);
  const mainLabel = main?.fromAddress
    ? `Main email — ${main.fromName ? `${main.fromName} <${main.fromAddress}>` : main.fromAddress}`
    : 'Main email';
  return (
    <div>
      <FieldLabel>Send from</FieldLabel>
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 dark:border-slate-700 dark:bg-slate-800">
        <AtSign size={13} className="shrink-0 text-slate-400" />
        <select
          value={selectedId}
          onChange={(e) => onChange({ senderId: e.target.value || null })}
          className="h-10 w-full bg-transparent text-sm outline-none dark:text-slate-100"
        >
          <option value="">{mainLabel} (default)</option>
          {items.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label ? `${s.label} — ` : ''}
              {s.fromName ? `${s.fromName} <${s.fromAddress}>` : s.fromAddress}
            </option>
          ))}
          {missing && <option value={selectedId}>Deleted sender — sends from main email</option>}
        </select>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        {missing
          ? 'The sender picked here was deleted, so this step sends from your main email. Pick another to change it.'
          : items.length === 0
            ? 'Sends from your main email. Add more sender emails in Email → Settings.'
            : 'Leave on the main email, or pick one of your sender emails.'}{' '}
        <Link
          to="/email?tab=settings"
          target="_blank"
          className="font-medium text-emerald-600 hover:underline dark:text-emerald-400"
        >
          Manage sender emails →
        </Link>
      </p>
    </div>
  );
}

// "Send to: Customer / Specific address" toggle shown on send-email /
// send-whatsapp / send-sms actions. Picking "Specific" targets a fixed
// operator-entered email or phone number instead of whoever triggered
// the automation — e.g. "notify admin@store.com on every new order".
// Not shown for send-facebook (Messenger addresses by PSID, not
// something an operator can type in — see automation.model.js).
function RecipientField({ action, onChange }) {
  const isEmail = action.type === 'send-email';
  const mode = action.recipientMode === 'fixed' ? 'fixed' : 'customer';
  return (
    <div>
      <FieldLabel>Send to</FieldLabel>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onChange({ recipientMode: 'customer' })}
          className={`flex-1 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
            mode === 'customer'
              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          Customer
          <div className="mt-0.5 text-[10px] font-normal text-slate-500">
            Whoever triggered this automation
          </div>
        </button>
        <button
          type="button"
          onClick={() => onChange({ recipientMode: 'fixed' })}
          className={`flex-1 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
            mode === 'fixed'
              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
          }`}
        >
          Specific {isEmail ? 'email(s)' : 'number(s)'}
          <div className="mt-0.5 text-[10px] font-normal text-slate-500">
            One or more fixed {isEmail ? 'addresses' : 'numbers'} — e.g. an internal alert
          </div>
        </button>
      </div>
      {mode === 'fixed' && (
        <div className="mt-2">
          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
            {isEmail ? (
              <AtSign size={13} className="mt-1 shrink-0 text-slate-400" />
            ) : (
              <Phone size={13} className="mt-1 shrink-0 text-slate-400" />
            )}
            <textarea
              value={
                isEmail ? action.overrideEmail || '' : action.overridePhone || ''
              }
              onChange={(e) =>
                onChange(
                  isEmail
                    ? { overrideEmail: e.target.value }
                    : { overridePhone: e.target.value },
                )
              }
              rows={2}
              placeholder={
                isEmail
                  ? 'admin@yourstore.com, ops@yourstore.com'
                  : '+8801XXXXXXXXX, +8801YYYYYYYYY'
              }
              className="w-full resize-y bg-transparent text-sm outline-none dark:text-slate-100"
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            {isEmail
              ? 'Multiple addresses go on one email (comma or new line to separate).'
              : 'Multiple numbers each get their own message (comma or new line to separate).'}
          </p>
        </div>
      )}
    </div>
  );
}

function FieldLabel({ children }) {
  return (
    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
      {children}
    </div>
  );
}

function NumberField({ label, value, min, max, onChange }) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      />
    </div>
  );
}

// Child gender + age targeting for the audience filter. `onField` takes
// a dotted path like 'audience.childGenders'. Matches customers who have
// at least one child satisfying both the chosen gender(s) and age range.
const CHILD_GENDERS = [
  { value: 'Male', label: 'Boy' },
  { value: 'Female', label: 'Girl' },
  { value: 'Other', label: 'Other' },
];

function ChildAudienceFields({ audience, onField }) {
  const genders = audience.childGenders || [];
  const unit = audience.childAgeUnit || 'month';

  const toggleGender = (g) => {
    const next = genders.includes(g)
      ? genders.filter((x) => x !== g)
      : [...genders, g];
    onField('audience.childGenders', next);
  };

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-800/40">
      <FieldLabel>Child filter (optional)</FieldLabel>

      {/* Gender */}
      <div>
        <span className="mb-1 block text-[11px] text-slate-500">
          Child gender
        </span>
        <div className="flex flex-wrap gap-1.5">
          {CHILD_GENDERS.map((g) => {
            const active = genders.includes(g.value);
            return (
              <button
                key={g.value}
                type="button"
                onClick={() => toggleGender(g.value)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {g.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Age range */}
      <div>
        <span className="mb-1 block text-[11px] text-slate-500">Child age</span>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            placeholder="Min"
            value={audience.childAgeMin ?? ''}
            onChange={(e) =>
              onField(
                'audience.childAgeMin',
                e.target.value === '' ? '' : Number(e.target.value),
              )
            }
            className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="number"
            min={0}
            placeholder="Max"
            value={audience.childAgeMax ?? ''}
            onChange={(e) =>
              onField(
                'audience.childAgeMax',
                e.target.value === '' ? '' : Number(e.target.value),
              )
            }
            className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          <select
            value={unit}
            onChange={(e) => onField('audience.childAgeUnit', e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="month">months</option>
            <option value="year">years</option>
          </select>
        </div>
        <p className="mt-1 text-[10px] text-slate-400">
          Leave blank for any age. Gender + age apply to the same child.
        </p>
      </div>
    </div>
  );
}

// Schedule picker for the `recurring_date` trigger: a day that repeats
// every month, or a day + month that repeats every year.
//
// Unlike calendar_event this needs no date list — nothing to top up each
// year. A day past the end of a short month (the 31st in April, 29 Feb
// in a common year) fires on that month's LAST day rather than being
// skipped, so an end-of-month automation never silently misses a month.
function RecurringDateField({ params, onChange }) {
  const mode = params?.mode === 'yearly' ? 'yearly' : 'monthly';
  const day = Number(params?.day) || 1;
  const month = Number(params?.month) || 1;
  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const ordinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  const set = (patch) => onChange({ mode, day, month, ...patch });

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 dark:border-sky-800/60 dark:bg-sky-950/20">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
        <CalendarIcon size={11} /> Repeat schedule
      </div>

      <div className="mb-2 inline-flex overflow-hidden rounded-lg border border-sky-300 dark:border-sky-700/60">
        {[
          ['monthly', 'Every month'],
          ['yearly', 'Every year'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => set({ mode: id })}
            className={clsx(
              'px-3 py-1.5 text-[11px] font-semibold transition',
              mode === id
                ? 'bg-sky-500 text-white'
                : 'bg-white text-sky-700 hover:bg-sky-100 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-sky-950/40',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {mode === 'yearly' && (
          <select
            value={month}
            onChange={(e) => set({ month: Number(e.target.value) })}
            className="h-8 rounded-lg border border-sky-300 bg-white px-2 text-xs dark:border-sky-700/60 dark:bg-slate-900 dark:text-slate-100"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </select>
        )}
        <select
          value={day}
          onChange={(e) => set({ day: Number(e.target.value) })}
          className="h-8 rounded-lg border border-sky-300 bg-white px-2 text-xs dark:border-sky-700/60 dark:bg-slate-900 dark:text-slate-100"
        >
          {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>{ordinal(d)}</option>
          ))}
        </select>
        <span className="text-[11px] text-sky-800/80 dark:text-sky-200/80">
          {mode === 'yearly'
            ? `every year on ${MONTHS[month - 1]} ${ordinal(day)}`
            : `the ${ordinal(day)} of every month`}
        </span>
      </div>

      {day > 28 && (
        <p className="mt-2 text-[10px] text-sky-700/80 dark:text-sky-300/80">
          Months without {ordinal(day)}
          {mode === 'yearly' ? ' (29 Feb outside a leap year)' : ''} fire on
          that month&rsquo;s last day instead of being skipped.
        </p>
      )}
    </div>
  );
}

// Offset picker for date-based triggers.
//
// The stored value is a SIGNED number of days on `params.daysBefore`:
// positive fires that many days BEFORE the date, 0 fires on the day,
// and negative fires that many days AFTER. Keeping it one signed field
// (rather than adding a separate direction flag) means every existing
// automation keeps working untouched — an old value of 7 still means
// "7 days before".
function EventOffsetField({ event, value, onChange }) {
  const cur = Number(value) || 0;
  const dir = cur > 0 ? 'before' : cur < 0 ? 'after' : 'on';
  const mag = Math.abs(cur);
  const eventLabel =
    event === 'child_birthday' ? "the child's birthday" : 'the event';

  const CHIPS = [
    { v: 7, label: '1 week before' },
    { v: 3, label: '3 days before' },
    { v: 1, label: '1 day before' },
    { v: 0, label: 'Day of' },
    { v: -1, label: '1 day after' },
    { v: -3, label: '3 days after' },
    { v: -7, label: '1 week after' },
  ];

  const setDir = (d) => {
    if (d === 'on') return onChange(0);
    // Coming off "Day of" there is no magnitude to preserve, so start
    // at 1 rather than silently staying on 0 and ignoring the click.
    const n = mag || 1;
    onChange(d === 'before' ? n : -n);
  };

  const setMag = (raw) => {
    const n = Math.max(0, Math.min(365, Number(raw) || 0));
    if (n === 0) return onChange(0);
    onChange(dir === 'after' ? -n : n);
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 dark:border-amber-700/60 dark:bg-amber-950/20">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
        <Send size={11} /> When should this fire?
      </div>
      <p className="mb-2 text-[11px] text-amber-800/80 dark:text-amber-200/80">
        Fire before {eventLabel} as a heads-up, on the day itself, or after
        it as a follow-up. Use several automations on the same event to
        send a chain &mdash; say a week-before reminder, a day-of greeting,
        and a thank-you three days after.
      </p>

      <div className="mb-2 flex flex-wrap gap-1.5">
        {CHIPS.map((c) => (
          <button
            key={c.v}
            type="button"
            onClick={() => onChange(c.v)}
            className={clsx(
              'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
              cur === c.v
                ? 'border-amber-500 bg-amber-500 text-white shadow'
                : 'border-amber-300 bg-white text-amber-700 hover:bg-amber-100 dark:border-amber-700/60 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-950/40',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-lg border border-amber-300 dark:border-amber-700/60">
          {[
            ['before', 'Before'],
            ['on', 'Day of'],
            ['after', 'After'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setDir(id)}
              className={clsx(
                'px-2.5 py-1.5 text-[11px] font-semibold transition',
                dir === id
                  ? 'bg-amber-500 text-white'
                  : 'bg-white text-amber-700 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-300 dark:hover:bg-amber-950/40',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="number"
          min={0}
          max={365}
          value={mag}
          disabled={dir === 'on'}
          onChange={(e) => setMag(e.target.value)}
          className="h-8 w-20 rounded-lg border border-amber-300 bg-white px-2 text-xs disabled:opacity-40 dark:border-amber-700/60 dark:bg-slate-900 dark:text-slate-100"
        />
        <span className="text-[11px] text-amber-800/80 dark:text-amber-200/80">
          {dir === 'on'
            ? `on ${eventLabel}`
            : `day${mag === 1 ? '' : 's'} ${dir} ${eventLabel}`}
        </span>
      </div>

      <p className="mt-2 text-[10px] text-amber-700/70 dark:text-amber-300/70">
        Templates can read{' '}
        <code className="rounded bg-amber-100 px-1 py-0.5 dark:bg-amber-900/40">
          {`{{daysUntilEvent}}`}
        </code>{' '}
        and{' '}
        <code className="rounded bg-amber-100 px-1 py-0.5 dark:bg-amber-900/40">
          {`{{daysAfterEvent}}`}
        </code>{' '}
        to vary copy by timing.
      </p>
    </div>
  );
}

// Searchable customer combobox used by the Test-fire input. Filters
// against the locally-cached customer list (first / last name, phone,
// email) and falls back to a debounced server-side search via
// fetchCustomers({ q }) when the operator types something not in cache —
// useful for tenants larger than the server's 500-row cap.
function CustomerPicker({ customers, setCustomers, value, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  // Direction the dropdown panel opens — flipped to 'up' when there isn't
  // enough room below the input but there's room above.
  const [direction, setDirection] = useState('down');
  const wrapRef = useRef(null);
  const debounceRef = useRef(null);
  const selected = useMemo(
    () => customers.find((c) => c.id === value) || null,
    [customers, value],
  );

  // Measure space above / below the input and choose the open direction
  // when the dropdown becomes visible (and again on window resize).
  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = wrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const PANEL_HEIGHT = 280; // ~max-h-64 panel + a little slack
      const spaceBelow = vh - rect.bottom;
      const spaceAbove = rect.top;
      // Flip up only when there's clearly less space below than the panel
      // needs AND there's more room above. Otherwise default to down so
      // tall lists still fit naturally.
      if (spaceBelow < PANEL_HEIGHT && spaceAbove > spaceBelow) {
        setDirection('up');
      } else {
        setDirection('down');
      }
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Debounced server-side search — kicks in for queries with 2+ chars so
  // the operator can find customers beyond the initial 500 cached.
  useEffect(() => {
    if (!query.trim() || query.trim().length < 2) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const r = await fetchCustomers({ q: query.trim(), limit: 100 });
        const seen = new Set(customers.map((c) => c.id));
        const merged = [
          ...customers,
          ...(r.items || []).filter((c) => !seen.has(c.id)),
        ];
        setCustomers(merged);
      } catch {
        /* network blip — local filter still works */
      }
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return customers.slice(0, 50);
    return customers
      .filter((c) => {
        const name = `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase();
        return (
          name.includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.email || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 50);
  }, [customers, query]);

  const display = () => {
    if (open) return query;
    if (!selected) return '';
    return `${selected.firstName || ''} ${selected.lastName || ''}`.trim() || selected.phone;
  };

  return (
    <div ref={wrapRef} className="relative flex-1">
      <div className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800">
        <Search size={12} className="shrink-0 text-slate-400" />
        <input
          type="text"
          value={display()}
          placeholder="Search by name, phone, or email…"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className="flex-1 bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400 dark:text-slate-100"
        />
        {selected && !open && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setQuery('');
            }}
            className="text-slate-400 hover:text-rose-500"
            title="Clear selection"
          >
            <X size={12} />
          </button>
        )}
        <ChevronDown
          size={12}
          className={clsx(
            'shrink-0 text-slate-400 transition',
            open && 'rotate-180',
          )}
        />
      </div>

      {open && (
        <div
          className={clsx(
            'absolute left-0 right-0 z-50 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-2xl dark:border-slate-700 dark:bg-slate-800',
            direction === 'up' ? 'bottom-full mb-1' : 'top-full mt-1',
          )}
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-slate-500">
              {query.trim()
                ? 'No customers match — try a different search'
                : 'No customers loaded yet'}
            </div>
          ) : (
            filtered.map((c) => {
              const name = `${c.firstName || ''} ${c.lastName || ''}`.trim();
              const isActive = c.id === value;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={clsx(
                    'flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition',
                    isActive
                      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-700/60',
                  )}
                >
                  <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                    {name || '(no name)'}
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-[10px] text-slate-500">
                    {c.phone && <span>📞 {c.phone}</span>}
                    {c.email && <span>✉ {c.email}</span>}
                  </div>
                </button>
              );
            })
          )}
          <div className="border-t border-slate-100 px-2.5 py-1 text-[10px] text-slate-400 dark:border-slate-700">
            {customers.length} customer{customers.length === 1 ? '' : 's'} loaded
            {query.trim() && filtered.length > 0 && (
              <> · showing {filtered.length} match{filtered.length === 1 ? '' : 'es'}</>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Editable audience list — every row is a real customer pulled from the
// backend preview. The operator can remove anyone (which adds them to
// excludeIds for filter-matched rows, or drops them from includeIds for
// manually-added rows) and add anyone via a search picker (which goes
// into includeIds and bypasses the filter).
function AudienceEditor({
  preview,
  customers,
  setCustomers,
  includeIds,
  excludeIds,
  onRemove,
  onAdd,
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [pickerValue, setPickerValue] = useState('');
  const items = preview?.items || [];

  const handleAdd = () => {
    if (!pickerValue) return;
    const c = customers.find((x) => x.id === pickerValue);
    if (c) onAdd(c);
    setPickerValue('');
    setAddOpen(false);
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-800">
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <div className="text-[11px] text-slate-500">
          {items.length} member{items.length === 1 ? '' : 's'}
          {excludeIds.length > 0 && (
            <> · {excludeIds.length} excluded</>
          )}
          {includeIds.length > 0 && (
            <> · {includeIds.length} manual</>
          )}
        </div>
        <button
          type="button"
          onClick={() => setAddOpen((v) => !v)}
          className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-700/50 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          <Plus size={11} /> Add customer
        </button>
      </div>

      {addOpen && (
        <div className="mb-2 flex items-start gap-2 rounded-md bg-slate-50 p-2 dark:bg-slate-900">
          <CustomerPicker
            customers={customers}
            setCustomers={setCustomers}
            value={pickerValue}
            onChange={setPickerValue}
          />
          <button
            type="button"
            onClick={handleAdd}
            disabled={!pickerValue}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(false)}
            className="inline-flex h-9 items-center rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="px-2 py-4 text-center text-[11px] text-slate-500">
          No one matches yet. Adjust the audience filter above, or use
          "Add customer" to hand-pick someone.
        </div>
      ) : (
        <div className="max-h-72 overflow-y-auto pr-1">
          {items.map((c) => {
            const name = `${c.firstName || ''} ${c.lastName || ''}`.trim();
            const isManual = c.source === 'manual';
            return (
              <div
                key={c.id || c._id}
                className="group flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700/40"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {name || '(no name)'}
                    </span>
                    {isManual && (
                      <span className="rounded-full bg-emerald-500/15 px-1.5 py-px text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        manual
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-[10px] text-slate-500">
                    {c.phone && <span>📞 {c.phone}</span>}
                    {c.email && <span>✉ {c.email}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(c)}
                  title={
                    isManual
                      ? 'Remove from this automation'
                      : 'Skip this customer for this automation'
                  }
                  className="invisible flex h-7 w-7 items-center justify-center rounded-md text-rose-500 hover:bg-rose-50 group-hover:visible dark:hover:bg-rose-950/30"
                >
                  <X size={13} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 transition',
        active
          ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
          : 'bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
      )}
    >
      {children}
    </button>
  );
}
