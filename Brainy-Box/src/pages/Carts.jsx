import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ShoppingCart, X, Copy, Mail, Phone, Trash2, RotateCcw,
  Settings as SettingsIcon, Send, MessageCircle, Search, Archive,
  Facebook, MessageSquare, BadgePercent, Zap, SlidersHorizontal, FilterX,
} from 'lucide-react';
import clsx from 'clsx';
import TopBar from '../components/TopBar.jsx';
import DataTable from '../components/DataTable.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import {
  fetchCarts,
  deleteCartApi,
  restoreCartApi,
  resolveAssetUrl,
  previewCartFollowUp,
  sendCartFollowUpEmail,
  recordCartFollowUp,
  fetchEmailLogEntry,
  resendEmailLog,
  sendEmailManual,
  fetchCoupons,
  issueCartCoupon,
} from '../api/client.js';
import CartFollowUpSettings from '../components/CartFollowUpSettings.jsx';
import DateRangeFilter from '../components/DateRangeFilter.jsx';
import Spinner from '../components/Spinner.jsx';
import RichTextEditor from '../components/RichTextEditor.jsx';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(n) || 0);

function customerName(cart) {
  const c = cart.customerId;
  const fromCustomer = c ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : '';
  return fromCustomer || cart.identity?.fullName || 'Anonymous';
}

function relativeTime(iso) {
  if (!iso) return '—';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'abandoned', label: 'Abandoned' },
  { id: 'ordered', label: 'Converted' },
];

function StatusPill({ status }) {
  const map = {
    active: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    abandoned: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    ordered: 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  };
  return (
    <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${map[status] || map.active}`}>
      {status}
    </span>
  );
}

// Icon per automation action type — matches the icons used for the same
// action types in the flow builder (AutomationFlowBuilder.jsx's
// ACTION_META), so a merchant recognizes the same shape in both places.
const STAGE_ICON = {
  'send-email': Mail,
  'send-whatsapp': MessageCircle,
  'send-facebook': Facebook,
  'send-sms': MessageSquare,
  'create-coupon': BadgePercent,
};

const STAGE_STATUS_LABEL = {
  done: 'Sent',
  waiting: 'Scheduled',
  upcoming: 'Not reached yet',
  failed: 'Failed',
  skipped: 'Skipped',
};

const STAGE_DOT_CLASS = {
  done: 'border-emerald-500 bg-emerald-500 text-white shadow-sm shadow-emerald-500/30',
  waiting:
    'border-amber-400 bg-amber-50 text-amber-600 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-400',
  upcoming:
    'border-dashed border-slate-200 bg-white text-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-700',
  failed:
    'border-rose-400 bg-rose-50 text-rose-600 dark:border-rose-500 dark:bg-rose-950/50 dark:text-rose-400',
  skipped:
    'border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500',
};

// Email and coupon stages open a detail view whether they succeeded,
// failed, or were skipped — a failed/skipped one shows WHY and lets the
// merchant fix it right there (edit + resend the email, or pick a coupon
// to issue by hand). Only "upcoming"/"waiting" (nothing has happened yet)
// and the other channels (no detail viewer built for them yet) stay inert.
const STAGE_DETAIL_TYPES = new Set(['send-email', 'create-coupon']);
const STAGE_DETAIL_STATUSES = new Set(['done', 'failed', 'skipped']);

function StageDot({ stage, onOpenDetail }) {
  const Icon = STAGE_ICON[stage.type] || Zap;
  const when = stage.at ? new Date(stage.at).toLocaleString() : '';
  const statusLabel = STAGE_STATUS_LABEL[stage.status] || stage.status;
  const clickable =
    STAGE_DETAIL_STATUSES.has(stage.status) && STAGE_DETAIL_TYPES.has(stage.type);

  const dotRef = useRef(null);
  const [tooltip, setTooltip] = useState(null);

  // Ported to document.body with position:fixed — DataTable gives every
  // cell overflow-hidden + a fixed row height (see DataTable.jsx), which
  // clips an in-flow tooltip on any row that doesn't have enough spare
  // room above/below it, most visibly the first couple of rows in the
  // table. Flip below the dot when there isn't enough room above.
  const showTooltip = () => {
    const rect = dotRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estHeight = when ? 40 : 24;
    const flipUp = rect.top - estHeight - 8 >= 0;
    const left = Math.min(Math.max(rect.left + rect.width / 2, 92), window.innerWidth - 92);
    setTooltip({ top: flipUp ? rect.top - 6 : rect.bottom + 6, left, flipUp });
  };
  const hideTooltip = () => setTooltip(null);

  // A fixed-position tooltip is captured once on hover, so it'd float
  // away from the dot if the table scrolls underneath a stationary
  // cursor — close it rather than let it drift (same guard FollowUpMenu
  // below uses for the same reason).
  useEffect(() => {
    if (!tooltip) return undefined;
    window.addEventListener('scroll', hideTooltip, true);
    window.addEventListener('resize', hideTooltip);
    return () => {
      window.removeEventListener('scroll', hideTooltip, true);
      window.removeEventListener('resize', hideTooltip);
    };
  }, [tooltip]);

  return (
    <div ref={dotRef} className="relative shrink-0" onMouseEnter={showTooltip} onMouseLeave={hideTooltip}>
      <button
        type="button"
        disabled={!clickable}
        onClick={() => {
          hideTooltip();
          if (clickable) onOpenDetail(stage);
        }}
        className={clsx(
          'flex h-6 w-6 items-center justify-center rounded-full border transition',
          stage.status === 'waiting' && 'animate-pulse',
          clickable ? 'cursor-pointer hover:scale-110' : 'cursor-default',
          STAGE_DOT_CLASS[stage.status] || STAGE_DOT_CLASS.upcoming,
        )}
      >
        <Icon size={11} strokeWidth={2.5} />
      </button>
      {tooltip &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: tooltip.top,
              left: tooltip.left,
              transform: `translate(-50%, ${tooltip.flipUp ? '-100%' : '0'})`,
              zIndex: 70,
            }}
            className="pointer-events-none w-max max-w-[180px] rounded-lg bg-slate-900 px-2 py-1 text-center text-[10px] font-medium leading-tight text-white shadow-lg dark:bg-slate-700"
          >
            {stage.label} · {statusLabel}
            {when ? <div className="text-[9px] font-normal text-slate-300">{when}</div> : null}
            {clickable ? <div className="text-[9px] font-normal text-slate-300">Click to view</div> : null}
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * The Carts list's "Recovery" column — one dot per meaningful step (send-*
 * or create-coupon) of the ONE automation attached in Settings → Automation,
 * in order, connected by a line that fills in emerald as steps complete.
 * `wait` steps are the gaps between dots, not dots themselves — see
 * cartRecovery.service.js on the backend for how stages are computed.
 */
function RecoveryStepper({ stages, automationTitle, hasCustomer, onOpenDetail }) {
  if (!stages || stages.length === 0) {
    return (
      <span
        className="text-xs text-slate-300 dark:text-slate-700"
        title={hasCustomer ? '' : 'No linked customer to track'}
      >
        —
      </span>
    );
  }
  return (
    <div className="flex items-center" title={automationTitle}>
      {stages.map((s, i) => (
        <div key={i} className="flex items-center">
          <StageDot stage={s} onOpenDetail={onOpenDetail} />
          {i < stages.length - 1 && (
            <div
              className={clsx(
                'h-0.5 w-4 shrink-0 rounded-full',
                s.status === 'done'
                  ? 'bg-emerald-400 dark:bg-emerald-600'
                  : 'bg-slate-200 dark:bg-slate-700',
              )}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Opened by clicking an Email or Coupon dot in the Recovery column —
 * whatever its status:
 *   · done    — shows exactly what went out (fetched the same way
 *               Email → Sent log's "View" modal does) or the coupon
 *               code/discount the create-coupon step issued.
 *   · failed / skipped — shows WHY (the automation's own error message)
 *               and lets the merchant fix it right here: edit + resend
 *               the email if one was actually attempted (an EmailLog
 *               exists — SMTP itself failed), compose a fresh one if
 *               nothing was ever attempted (e.g. no email on file at the
 *               time), or pick a coupon to issue by hand.
 */
function StageDetailModal({ stage, onClose, onCopy, onResendEmail, onSendFreshEmail, onIssueCoupon }) {
  const isCoupon = stage.type === 'create-coupon';
  // A log only exists once sendEmail() actually reached SMTP — the two
  // pre-flight failures (email disabled / no address on file) throw
  // before that, so there's nothing to fetch or view, only stage.error.
  const hasLog = !isCoupon && !!stage.detail?.logId;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {stage.label} {stage.at ? `· ${new Date(stage.at).toLocaleString()}` : ''}
              {(stage.status === 'failed' || stage.status === 'skipped') && (
                <span
                  className={clsx(
                    'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide',
                    stage.status === 'failed'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                  )}
                >
                  {stage.status}
                </span>
              )}
            </div>
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {isCoupon ? 'Coupon' : 'Email'}
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        {isCoupon ? (
          stage.detail?.code ? (
            <div className="p-6 text-center">
              <p className="mb-3 text-xs text-slate-500">
                The code this step created for this shopper — a {stage.detail.discount} discount.
              </p>
              <button
                type="button"
                onClick={() => onCopy(stage.detail.code, 'Coupon code')}
                className="group inline-flex items-center gap-2 rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-50 px-6 py-3 dark:border-emerald-600 dark:bg-emerald-950/30"
                title="Copy code"
              >
                <span className="font-mono text-lg font-bold tracking-wider text-emerald-800 dark:text-emerald-300">
                  {stage.detail.code}
                </span>
                <Copy size={14} className="text-emerald-600 transition group-hover:scale-110 dark:text-emerald-400" />
              </button>
              <p className="mt-3 text-lg font-bold text-slate-900 dark:text-white">{stage.detail.discount}</p>
            </div>
          ) : (
            <CouponIssueForm stage={stage} onIssueCoupon={onIssueCoupon} onCopy={onCopy} />
          )
        ) : hasLog ? (
          <EmailLogView stage={stage} onResendEmail={onResendEmail} />
        ) : (
          <FreshEmailForm stage={stage} onSendFreshEmail={onSendFreshEmail} />
        )}
      </div>
    </div>
  );
}

/** send-email branch with a real EmailLog (sent OR SMTP-failed) — view + edit/resend. */
function EmailLogView({ stage, onResendEmail }) {
  const [entry, setEntry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ to: '', subject: '', html: '' });
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchEmailLogEntry(stage.detail.logId)
      .then((full) => !cancelled && setEntry(full))
      .catch((err) => !cancelled && setLoadError(err.response?.data?.error || err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.detail?.logId]);

  useEffect(() => {
    if (!entry) return;
    setDraft({ to: (entry.to || []).join(', '), subject: entry.subject || '', html: entry.bodyHtml || '' });
  }, [entry]);

  const resend = async () => {
    const toList = draft.to.split(',').map((s) => s.trim()).filter(Boolean);
    if (toList.length === 0) return;
    setSending(true);
    try {
      const ok = await onResendEmail(entry.id, { to: toList, subject: draft.subject, html: draft.html });
      if (ok) setEditing(false);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center text-sm text-slate-500">
        <Spinner /> <span className="ml-2">Loading…</span>
      </div>
    );
  }
  if (loadError) return <div className="p-6 text-sm text-rose-600">{loadError}</div>;

  // The AutomationLog step itself can report "success" even when the
  // underlying send actually failed (SMTP is only reached, not verified,
  // by executeSendEmail) — the EmailLog's own status is the real word on
  // whether it went out. Surface it whenever it's not a plain 'sent'.
  const deliveryProblem = entry.status && entry.status !== 'sent' ? entry : null;

  return (
    <>
      {deliveryProblem && (
        <div className="border-b border-rose-100 bg-rose-50 px-5 py-2.5 text-xs text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-400">
          <span className="font-semibold uppercase">{deliveryProblem.status}</span>
          {deliveryProblem.error ? ` — ${deliveryProblem.error}` : ''}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-2 dark:border-slate-700">
        <div className="truncate text-xs text-slate-500">
          {editing ? 'Editing — resend creates a new log entry' : `To: ${(entry.to || []).join(', ')}`}
        </div>
        <button
          type="button"
          onClick={() => setEditing((v) => !v)}
          className="shrink-0 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
        >
          {editing ? 'Cancel' : 'Edit & resend'}
        </button>
      </div>

      {editing ? (
        <div className="flex-1 space-y-3 overflow-auto p-5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              To (comma-separated)
            </label>
            <input
              value={draft.to}
              onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Subject
            </label>
            <input
              value={draft.subject}
              onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Body
            </label>
            <RichTextEditor value={draft.html} onChange={(html) => setDraft((d) => ({ ...d, html }))} minHeight={200} />
          </div>
          <button
            type="button"
            onClick={resend}
            disabled={sending || !draft.to.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {sending ? <Spinner size={12} /> : <Send size={12} />}
            Send
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950">
          {entry.bodyHtml ? (
            <iframe
              title="Sent email preview"
              srcDoc={entry.bodyHtml}
              sandbox="allow-same-origin"
              className="h-full min-h-[380px] w-full border-0 bg-white"
            />
          ) : (
            <div className="p-6 text-sm text-slate-500">
              No stored body for this email.
              {entry.bodyPreview ? <p className="mt-2 font-mono text-xs">{entry.bodyPreview}</p> : null}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** send-email branch with NO log at all — a pre-flight failure (email off,
 * or this customer had no address at the time). Nothing to view, so this
 * is a blank compose form instead of an edit-existing one. */
function FreshEmailForm({ stage, onSendFreshEmail }) {
  const [to, setTo] = useState(stage.customerEmail || '');
  const [subject, setSubject] = useState('');
  const [html, setHtml] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!to.trim()) return;
    setSending(true);
    try {
      await onSendFreshEmail({ to: to.trim(), subject, body: html });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 space-y-3 overflow-auto p-5">
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-400">
        {stage.error || "This step didn't run."}
      </p>
      <div>
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">To</label>
        <input
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="shopper@example.com"
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
      </div>
      <div>
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Subject</label>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />
      </div>
      <div>
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Body</label>
        <RichTextEditor value={html} onChange={setHtml} minHeight={200} />
      </div>
      <button
        type="button"
        onClick={send}
        disabled={sending || !to.trim()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
      >
        {sending ? <Spinner size={12} /> : <Send size={12} />}
        Send
      </button>
    </div>
  );
}

/** create-coupon branch that failed/was skipped — pick a coupon and issue
 * it by hand. Same resolveCouponForLead() logic the automation itself
 * uses, just triggered manually instead of by the failed step. */
function CouponIssueForm({ stage, onIssueCoupon, onCopy }) {
  const [coupons, setCoupons] = useState([]);
  const [couponId, setCouponId] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState(null);

  useEffect(() => {
    fetchCoupons({ active: 'true' })
      .then((d) => setCoupons(d.items || []))
      .catch(() => {});
  }, []);

  const issue = async () => {
    if (!couponId) return;
    setIssuing(true);
    try {
      const result = await onIssueCoupon(stage.cartId, couponId);
      if (result) setIssued(result);
    } finally {
      setIssuing(false);
    }
  };

  if (issued) {
    return (
      <div className="p-6 text-center">
        <p className="mb-3 text-xs text-slate-500">Issued just now — a {issued.discount} discount.</p>
        <button
          type="button"
          onClick={() => onCopy(issued.code, 'Coupon code')}
          className="group inline-flex items-center gap-2 rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-50 px-6 py-3 dark:border-emerald-600 dark:bg-emerald-950/30"
        >
          <span className="font-mono text-lg font-bold tracking-wider text-emerald-800 dark:text-emerald-300">
            {issued.code}
          </span>
          <Copy size={14} className="text-emerald-600 transition group-hover:scale-110 dark:text-emerald-400" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-5">
      <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-400">
        {stage.error || "This step didn't create a coupon."}
      </p>
      <div>
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Issue a coupon by hand
        </label>
        <select
          value={couponId}
          onChange={(e) => setCouponId(e.target.value)}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        >
          <option value="">— Pick a coupon —</option>
          {coupons.map((c) => (
            <option key={c.id || c._id} value={c.id || c._id}>
              {c.code} ({c.type === 'percentage' ? `${c.value}%` : c.type === 'fixed' ? `৳${c.value}` : 'free shipping'})
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        onClick={issue}
        disabled={issuing || !couponId}
        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
      >
        {issuing ? <Spinner size={12} /> : <BadgePercent size={14} />}
        Issue coupon
      </button>
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function Carts() {
  const toast = useToast();
  const dialog = useDialog();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  // Everything below the status tabs. All applied server-side (the list
  // endpoint caps at 500 rows, so filtering in the browser would quietly
  // only filter the rows that happened to make the cut).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [identified, setIdentified] = useState('all'); // all | true | false
  const [contactable, setContactable] = useState('all'); // has a phone/email
  const [contacted, setContacted] = useState('all'); // followed up by hand yet
  // Typed bounds are debounced into min/maxValue the same way the search
  // box is — otherwise every digit fires a request.
  const [minInput, setMinInput] = useState('');
  const [maxInput, setMaxInput] = useState('');
  const [minValue, setMinValue] = useState('');
  const [maxValue, setMaxValue] = useState('');
  const [range, setRange] = useState({ startDate: '', endDate: '' }); // last active
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Which cart's follow-up menu is open. Holds { id, rect } — the rect
  // anchors a portalled menu, because DataTable's cells are
  // overflow-hidden and would clip an absolutely-positioned dropdown.
  const [followUpFor, setFollowUpFor] = useState(null);
  const [sending, setSending] = useState(null);
  // The Recovery column's stage clicked open — { type, label, at, detail }.
  const [stageDetail, setStageDetail] = useState(null);

  // WhatsApp cannot be sent server-side, so the flow is: ask the API to
  // render the message (it needs the company templates + cart lines the
  // browser doesn't have), open wa.me, then log that it happened.
  const onFollowUpWhatsApp = async (cart) => {
    setFollowUpFor(null);
    setSending(cart.id);
    try {
      const { whatsapp } = await previewCartFollowUp(cart.id);
      if (!whatsapp?.link) {
        toast.error('This cart has no phone number to message.');
        return;
      }
      // Opened BEFORE the await below — browsers block window.open that
      // happens after an async gap following a click.
      window.open(whatsapp.link, '_blank', 'noopener');
      await recordCartFollowUp(cart.id, 'whatsapp');
      toast.success('WhatsApp opened — follow-up logged');
      load();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not open WhatsApp');
    } finally {
      setSending(null);
    }
  };

  const onFollowUpEmail = async (cart) => {
    setFollowUpFor(null);
    setSending(cart.id);
    try {
      const { sentTo } = await sendCartFollowUpEmail(cart.id);
      toast.success(`Follow-up email sent to ${sentTo}`);
      load();
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not send the email');
    } finally {
      setSending(null);
    }
  };

  const [detail, setDetail] = useState(null);

  const load = () => {
    setLoading(true);
    return fetchCarts({
      ...(status === 'all' ? {} : { status }),
      ...(showArchived ? { onlyDeleted: 'true' } : {}),
      ...(search ? { q: search } : {}),
      ...(identified === 'all' ? {} : { identified }),
      ...(contactable === 'all' ? {} : { contactable }),
      ...(contacted === 'all' ? {} : { contacted }),
      ...(minValue !== '' ? { minValue } : {}),
      ...(maxValue !== '' ? { maxValue } : {}),
      ...(range.startDate ? { from: range.startDate } : {}),
      ...(range.endDate ? { to: range.endDate } : {}),
    })
      .then((r) => setItems(r.items || []))
      .catch((err) => toast.error(err.response?.data?.error || 'Failed to load carts.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    status,
    showArchived,
    search,
    identified,
    contactable,
    contacted,
    minValue,
    maxValue,
    range.startDate,
    range.endDate,
  ]);

  const activeFilterCount =
    (identified !== 'all' ? 1 : 0) +
    (contactable !== 'all' ? 1 : 0) +
    (contacted !== 'all' ? 1 : 0) +
    (minInput !== '' || maxInput !== '' ? 1 : 0) +
    (range.startDate || range.endDate ? 1 : 0);

  const resetFilters = () => {
    setIdentified('all');
    setContactable('all');
    setContacted('all');
    setMinInput('');
    setMaxInput('');
    setRange({ startDate: '', endDate: '' });
  };

  // Debounce typing into the fetch so a search doesn't fire a request
  // per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => {
      setMinValue(minInput.trim());
      setMaxValue(maxInput.trim());
    }, 400);
    return () => clearTimeout(t);
  }, [minInput, maxInput]);

  const copy = (text, label) => {
    navigator.clipboard?.writeText(text);
    toast.success(`${label} copied`);
  };

  // The three "make it editable from here" actions the Recovery column's
  // failed/skipped stage detail modal can trigger. Each mirrors an
  // existing send path (Email page's resend/compose, the automation
  // engine's create-coupon) — this is a manual trigger for the same
  // backend logic, not a new one. All refresh the list afterward so the
  // Recovery column can pick up e.g. the next AutomationLog on its own;
  // a manual fix here doesn't retroactively rewrite the automation's own
  // run, so the dot itself stays as history recorded it.
  const onResendStageEmail = async (entryId, overrides) => {
    try {
      await resendEmailLog(entryId, overrides);
      toast.success('Email resent — new log entry created');
      load();
      return true;
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
      return false;
    }
  };

  const onSendFreshStageEmail = async (payload) => {
    try {
      await sendEmailManual(payload);
      toast.success('Email sent');
      load();
      return true;
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
      return false;
    }
  };

  const onIssueStageCoupon = async (cartId, couponTemplateId) => {
    try {
      const result = await issueCartCoupon(cartId, couponTemplateId);
      toast.success(`Coupon ${result.code} issued`);
      load();
      return result;
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
      return null;
    }
  };

  const onArchiveRow = async (e, cart) => {
    e.stopPropagation();
    const ok = await dialog.confirm({
      title: `Archive this cart?`,
      message:
        "This soft-deletes the cart from the list. It's kept on record and can be restored any time from the Archived view.",
      variant: 'danger',
      confirmLabel: 'Archive cart',
    });
    if (!ok) return;
    try {
      await deleteCartApi(cart.id);
      toast.success('Cart archived');
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const onRestoreRow = async (e, cart) => {
    e.stopPropagation();
    try {
      await restoreCartApi(cart.id);
      toast.success('Cart restored');
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  // Only worth a column once a recovery automation is actually attached
  // (Settings → Automation) — until then every row would just show dashes.
  const hasRecovery = items.some((c) => c.recoveryAutomationTitle);

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title="Carts"
        right={
          <>
            <div className="relative w-full sm:w-56 lg:w-64">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search carts"
                className="h-9 w-full rounded-xl border border-slate-200 bg-white/70 py-1.5 pl-7 pr-7 text-xs backdrop-blur outline-none transition focus:border-emerald-400 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-100"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              title={
                showArchived
                  ? 'Show active carts only'
                  : 'Show only archived carts — restore any from there'
              }
              className={clsx(
                'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border px-0 xl:px-3 w-9 xl:w-auto text-xs font-semibold backdrop-blur transition',
                showArchived
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300',
              )}
            >
              <Archive size={13} />
              <span className="hidden xl:inline">
                {showArchived ? 'Showing archived' : 'Archived'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Edit the follow-up email and WhatsApp templates"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-0 xl:px-3 w-9 xl:w-auto text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <SettingsIcon size={13} />
              <span className="hidden xl:inline">Settings</span>
            </button>
          </>
        }
      />
      <div className="flex items-center gap-2 border-b border-slate-200 px-4 dark:border-slate-700">
        <div className="flex gap-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatus(t.id)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${
                status === t.id
                  ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Filters live behind a toggle so the list keeps its full height
            when nobody's filtering; the count keeps them visible when they
            ARE on and the panel is collapsed. */}
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          className={clsx(
            'ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition',
            activeFilterCount > 0
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'border-slate-200 bg-white/70 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300',
          )}
        >
          <SlidersHorizontal size={13} />
          Filters
          {activeFilterCount > 0 && (
            <span className="rounded bg-emerald-600 px-1.5 text-[10px] font-bold text-white">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {filtersOpen && (
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/40">
          <FilterSelect
            label="Shopper"
            value={identified}
            onChange={setIdentified}
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'true', label: 'Identified' },
              { value: 'false', label: 'Anonymous' },
            ]}
          />
          <FilterSelect
            label="Contact details"
            value={contactable}
            onChange={setContactable}
            options={[
              { value: 'all', label: 'Any' },
              { value: 'true', label: 'Has phone or email' },
              { value: 'false', label: 'No way to reach them' },
            ]}
          />
          <FilterSelect
            label="Follow-up"
            value={contacted}
            onChange={setContacted}
            options={[
              { value: 'all', label: 'Any' },
              { value: 'false', label: 'Not contacted yet' },
              { value: 'true', label: 'Already contacted' },
            ]}
          />
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Cart value (৳)
            </div>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
                placeholder="Min"
                className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                value={maxInput}
                onChange={(e) => setMaxInput(e.target.value)}
                placeholder="Max"
                className="h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Last active
            </div>
            <DateRangeFilter value={range} onChange={setRange} />
          </div>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <FilterX size={13} />
              Reset
            </button>
          )}
          <span className="ml-auto self-center text-[11px] text-slate-500">
            {loading ? 'Loading…' : `${items.length} cart${items.length === 1 ? '' : 's'}`}
          </span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        <DataTable
          loading={loading}
          rows={items}
          rowLabel="carts"
          onRowClick={(c) => setDetail(c)}
          emptyState={{
            icon: ShoppingCart,
            title: 'No carts yet',
            message: 'Cart activity from the shop will show up here as shoppers add items.',
          }}
          columns={[
            {
              key: 'shopper',
              label: 'Shopper',
              render: (c) => (
                <div>
                  <div className="font-medium text-slate-900 dark:text-white">
                    {customerName(c)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {c.customerId?.phone || c.identity?.phone || c.customerId?.email || c.identity?.email || '—'}
                  </div>
                </div>
              ),
            },
            {
              key: 'items',
              label: 'Items',
              accessor: (c) => c.lines?.length || 0,
              sortable: true,
              render: (c) => (
                <div className="flex items-center -space-x-2">
                  {(c.lines || []).slice(0, 4).map((l, i) => (
                    <div
                      key={i}
                      className="h-8 w-8 shrink-0 overflow-hidden rounded-lg ring-2 ring-white dark:ring-slate-950"
                    >
                      {l.imageSrc ? (
                        <img
                          src={resolveAssetUrl(l.imageSrc)}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="h-full w-full bg-slate-100 dark:bg-slate-800" />
                      )}
                    </div>
                  ))}
                  {(c.lines?.length || 0) > 4 && (
                    <span className="pl-3 text-[11px] text-slate-500">
                      +{c.lines.length - 4}
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'value',
              label: 'Cart value',
              accessor: (c) => c.subtotal || 0,
              sortable: true,
              render: (c) => (
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  ৳ {fmt(c.subtotal)}
                </span>
              ),
            },
            {
              key: 'lastActiveAt',
              label: 'Last active',
              accessor: (c) => new Date(c.lastActiveAt || 0).getTime(),
              sortable: true,
              render: (c) => (
                <span className="text-xs text-slate-500">{relativeTime(c.lastActiveAt)}</span>
              ),
            },
            {
              key: 'status',
              label: 'Status',
              render: (c) => <StatusPill status={c.status} />,
            },
            ...(hasRecovery
              ? [
                  {
                    key: 'recovery',
                    label: (
                      <span className="inline-flex items-center gap-1">
                        Recovery
                        <Zap size={10} className="text-emerald-500" />
                      </span>
                    ),
                    stopRowClick: true,
                    render: (c) => (
                      <RecoveryStepper
                        stages={c.recoveryStages}
                        automationTitle={c.recoveryAutomationTitle}
                        hasCustomer={!!c.customerId}
                        onOpenDetail={(stage) =>
                          setStageDetail({
                            ...stage,
                            cartId: c.id,
                            customerEmail: c.customerId?.email || c.identity?.email || '',
                          })
                        }
                      />
                    ),
                  },
                ]
              : []),
            {
              key: 'lastFollowUpAt',
              label: 'Last follow-up',
              render: (c) =>
                c.lastFollowUpAt ? (
                  <div className="leading-tight">
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      {new Date(c.lastFollowUpAt).toLocaleString()}
                    </div>
                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      {c.lastFollowUpChannel === 'whatsapp' ? (
                        <MessageCircle size={9} />
                      ) : (
                        <Mail size={9} />
                      )}
                      {c.lastFollowUpChannel || 'email'}
                      {c.followUps?.length > 1 ? ` · ${c.followUps.length}x` : ''}
                    </div>
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">Never</span>
                ),
            },
            {
              key: 'actions',
              label: '',
              stopRowClick: true,
              align: 'right',
              render: (c) =>
                c.isDeleted ? (
                  <button
                    type="button"
                    onClick={(e) => onRestoreRow(e, c)}
                    title="Restore this cart"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                  >
                    <RotateCcw size={13} />
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={sending === c.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (followUpFor?.id === c.id) return setFollowUpFor(null);
                        setFollowUpFor({
                          id: c.id,
                          rect: e.currentTarget.getBoundingClientRect(),
                        });
                      }}
                      title="Follow up with this shopper"
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                    >
                      {sending === c.id ? <Spinner size={12} /> : <Send size={12} />}
                      Follow up
                    </button>

                    {followUpFor?.id === c.id && (
                      <FollowUpMenu
                        rect={followUpFor.rect}
                        onClose={() => setFollowUpFor(null)}
                        onWhatsApp={() => onFollowUpWhatsApp(c)}
                        onEmail={() => onFollowUpEmail(c)}
                      />
                    )}

                    <button
                      type="button"
                      onClick={(e) => onArchiveRow(e, c)}
                      title="Archive this cart (restorable from Archived view)"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ),
            },
          ]}
        />
      </div>

      {detail && <CartDetailDrawer cart={detail} onClose={() => setDetail(null)} onCopy={copy} />}
      {stageDetail && (
        <StageDetailModal
          stage={stageDetail}
          onClose={() => setStageDetail(null)}
          onCopy={copy}
          onResendEmail={onResendStageEmail}
          onSendFreshEmail={onSendFreshStageEmail}
          onIssueCoupon={onIssueStageCoupon}
        />
      )}
      <CartFollowUpSettings open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

function CartDetailDrawer({ cart, onClose, onCopy }) {
  const phone = cart.customerId?.phone || cart.identity?.phone || '';
  const email = cart.customerId?.email || cart.identity?.email || '';
  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div>
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {customerName(cart)}
            </div>
            <StatusPill status={cart.status} />
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {(phone || email) && (
            <div className="mb-5 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              {phone && (
                <button
                  type="button"
                  onClick={() => onCopy(phone, 'Phone')}
                  className="flex w-full items-center justify-between gap-2 text-sm"
                >
                  <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <Phone size={13} /> {phone}
                  </span>
                  <Copy size={13} className="text-slate-400" />
                </button>
              )}
              {email && (
                <button
                  type="button"
                  onClick={() => onCopy(email, 'Email')}
                  className="flex w-full items-center justify-between gap-2 text-sm"
                >
                  <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <Mail size={13} /> {email}
                  </span>
                  <Copy size={13} className="text-slate-400" />
                </button>
              )}
            </div>
          )}

          <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-slate-500">
            Cart items
          </div>
          <div className="space-y-2">
            {(cart.lines || []).map((l, i) => (
              <div
                key={i}
                className="flex items-center gap-3 rounded-lg border border-slate-200 p-2 dark:border-slate-800"
              >
                {l.imageSrc ? (
                  <img
                    src={resolveAssetUrl(l.imageSrc)}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                    {l.name}
                    {l.variantLabel ? ` · ${l.variantLabel}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    × {l.qty} @ ৳ {fmt(l.unitPrice)}
                  </div>
                </div>
                <div className="shrink-0 font-mono text-sm font-semibold text-slate-900 dark:text-white">
                  ৳ {fmt(l.unitPrice * l.qty)}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-slate-700">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Cart total</span>
            <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
              ৳ {fmt(cart.subtotal)}
            </span>
          </div>

          {cart.status === 'ordered' && cart.convertedOrderId && (
            <p className="mt-3 text-xs text-slate-500">
              Converted to order #{cart.convertedOrderId}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Follow-up channel menu.
 *
 * Rendered through a portal with position:fixed rather than as an
 * absolutely-positioned child. DataTable gives every cell
 * `overflow-hidden` (and the scroll container `overflow-x-auto`), which
 * clips an in-flow dropdown — that was the menu appearing as a grey
 * sliver underneath each row.
 *
 * Because fixed coordinates are captured once, any scroll or resize
 * would leave the menu floating away from its button, so both close it.
 */
function FollowUpMenu({ rect, onClose, onWhatsApp, onEmail }) {
  useEffect(() => {
    const close = () => onClose();
    // `true` = capture phase, so a scroll inside the table's own
    // scroll container is caught too, not just window scroll.
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const WIDTH = 208;
  const HEIGHT = 116;
  // Right-align to the button, and flip above it when there isn't room
  // below — otherwise the last rows open a menu off-screen.
  const flipUp = rect.bottom + HEIGHT + 8 > window.innerHeight;
  const style = {
    position: 'fixed',
    top: flipUp ? Math.max(8, rect.top - HEIGHT - 6) : rect.bottom + 6,
    left: Math.max(8, Math.min(rect.right - WIDTH, window.innerWidth - WIDTH - 8)),
    width: WIDTH,
    zIndex: 60,
  };

  return createPortal(
    <>
      <div className="fixed inset-0 z-[59]" onClick={onClose} />
      <div
        style={style}
        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800"
      >
        <button
          type="button"
          onClick={onWhatsApp}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <MessageCircle size={13} className="shrink-0 text-emerald-600" />
          <span>
            WhatsApp
            <span className="block text-[10px] font-normal text-slate-400">
              Opens chat with the message ready
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={onEmail}
          className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Mail size={13} className="shrink-0 text-sky-600" />
          <span>
            Email
            <span className="block text-[10px] font-normal text-slate-400">
              Sends immediately
            </span>
          </span>
        </button>
      </div>
    </>,
    document.body,
  );
}
