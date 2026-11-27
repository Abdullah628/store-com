import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Flag,
  AlertTriangle,
  StickyNote,
  Activity,
  Copy,
  Check,
  ExternalLink,
  FileDown,
  Truck,
  CheckCircle2,
  Package,
  XCircle,
  Pencil,
} from 'lucide-react';
import EditConsignmentDrawer from '../components/EditConsignmentDrawer.jsx';
import Spinner from '../components/Spinner.jsx';
import clsx from 'clsx';
import {
  fetchMerchantOrderDetail,
  trackConsignmentTimeline,
  cancelMerchantOrder,
  merchantOrderPodBlob,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import RefreshButton from '../components/RefreshButton.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';

const STATUS_PILL = {
  Delivered: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-400',
  'Pickup On Hold': 'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-400',
  'At Delivery Hub': 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/30 dark:text-indigo-400',
  'In Transit': 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/30 dark:text-indigo-400',
  Picked: 'bg-cyan-500/10 text-cyan-700 ring-cyan-500/30 dark:text-cyan-400',
  'Pickup Cancel': 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-400',
  'Returned To Merchant': 'bg-purple-500/10 text-purple-700 ring-purple-500/30 dark:text-purple-400',
  'Paid Return': 'bg-purple-500/10 text-purple-700 ring-purple-500/30 dark:text-purple-400',
  Exchange: 'bg-fuchsia-500/10 text-fuchsia-700 ring-fuchsia-500/30 dark:text-fuchsia-400',
};

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

// Map an `order_status` to the stage index in our 5-step pipeline.
// -1 means status isn't on this happy-path (e.g. cancelled / returned).
function stageIndex(status) {
  switch (status) {
    case 'Pickup Requested':
    case 'Pickup On Hold':
    case 'Pickup Cancel':
    case 'Accepted':
      return 0;
    case 'Picked':
    case 'Picked Up':
    case 'At Pickup Hub':
      return 1;
    case 'In Transit':
    case 'At Sorting Hub':
      return 2;
    case 'At Delivery Hub':
    case 'Out For Delivery':
    case 'Ready For Delivery':
    case 'Assigned For Delivery':
      return 3;
    case 'Delivered':
    case 'Partial Delivery':
      return 4;
    default:
      return -1;
  }
}

const STAGES = [
  { key: 'accepted', label: 'Accepted', icon: CheckCircle2 },
  { key: 'picked', label: 'Picked', icon: Package },
  { key: 'transit', label: 'In Transit', icon: Truck },
  { key: 'ready', label: 'Ready for Delivery', icon: Activity },
  { key: 'delivered', label: 'Delivered', icon: CheckCircle2 },
];

// Pathao only accepts cancellation while the consignment is in the
// pickup-stage. Anything past pickup (Picked / In Transit / At Hub /
// Delivered / Returned / already-cancelled) gets rejected by the API.
const CANCELLABLE_STATUSES = new Set([
  'Pickup Requested',
  'Pickup_Requested',
  'Accepted',
  'Pickup On Hold',
  'Pickup_On_Hold',
  'Pending',
]);

function CopyId({ value }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1200);
      }}
      title="Copy"
      className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
    >
      {done ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
    </button>
  );
}

function Card({ title, right, children, className }) {
  return (
    <section
      className={clsx(
        'glass overflow-hidden rounded-2xl p-5 shadow-sm',
        className,
      )}
    >
      {(title || right) && (
        <div className="mb-4 flex items-center justify-between">
          {title && (
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {title}
            </h3>
          )}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

function Field({ label, children, action }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {label}
        {action}
      </div>
      <div className="mt-0.5 text-sm text-slate-900 dark:text-slate-100">
        {children || <span className="text-slate-400">—</span>}
      </div>
    </div>
  );
}

function CostRow({ label, value, accent }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-slate-600 dark:text-slate-400">{label}</span>
      <span
        className={clsx(
          'font-medium',
          accent === 'discount'
            ? 'text-emerald-600'
            : 'text-slate-900 dark:text-white',
        )}
      >
        {accent === 'discount' && value > 0 ? '- ' : ''}৳ {fmt(value)}
      </span>
    </div>
  );
}

export default function DeliveryDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [downloadingPod, setDownloadingPod] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const toast = useToast();
  const dialog = useDialog();

  // Granular activity timeline — populated separately from the basic
  // order info because Pathao serves these on different endpoints (and
  // the timeline endpoint can legitimately come back empty for some
  // older / inactive consignments without that being a hard error).
  const [timeline, setTimeline] = useState({
    events: [],
    source: null,
    rawInfo: null,
    state: null,
  });
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [showRawFields, setShowRawFields] = useState(false);

  const load = (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    return fetchMerchantOrderDetail(id)
      .then((d) => setOrder(d?.data || d))
      .catch((e) => setError(e.response?.data?.error || e.message))
      .finally(() => {
        setLoading(false);
        setRefreshing(false);
      });
  };

  const loadTimeline = () => {
    setTimelineLoading(true);
    trackConsignmentTimeline(id)
      .then((d) =>
        setTimeline({
          events: Array.isArray(d?.events) ? d.events : [],
          source: d?.source || null,
          rawInfo: d?.rawInfo || null,
          // state.{name,id} comes from Pathao's public tracking
          // endpoint and is authoritative for the horizontal progress
          // bar — it knows the exact transition (Accepted/Picked/
          // In-Transit/Ready For Delivery/Delivered) rather than us
          // guessing from the order_status string.
          state: d?.state || null,
        }),
      )
      .catch(() =>
        setTimeline({ events: [], source: null, rawInfo: null, state: null }),
      )
      .finally(() => setTimelineLoading(false));
  };

  useEffect(() => {
    load();
    loadTimeline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const onCancel = async () => {
    const ok = await dialog.confirm({
      title: `Cancel ${order.order_consignment_id}?`,
      message:
        'This calls the Pathao cancellation API. Cancellation is only accepted while the consignment is in the pickup stage — once it leaves the merchant hub, Pathao will reject the request.',
      confirmLabel: 'Cancel shipment',
      cancelLabel: 'Keep shipment',
      variant: 'danger',
    });
    if (!ok) return;
    setCancelling(true);
    try {
      const r = await cancelMerchantOrder(id);
      toast.success(r?.message || 'Shipment cancelled', {
        title: 'Cancelled',
      });
      load(true);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Cancellation failed',
      });
    } finally {
      setCancelling(false);
    }
  };

  const downloadPod = async () => {
    setDownloadingPod(true);
    try {
      const blob = await merchantOrderPodBlob(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `POD-${id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'POD download failed',
      });
    } finally {
      setDownloadingPod(false);
    }
  };

  if (loading) {
    return (
      <>
        <TopBar title="Delivery Details" subtitle="Loading…" />
        <Spinner.Block label="Loading delivery…" />
      </>
    );
  }

  if (error || !order) {
    return (
      <>
        <TopBar title="Delivery Details" subtitle="" />
        <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error || 'Order not found.'}
        </div>
      </>
    );
  }

  // Prefer the live state from Pathao's public tracking endpoint —
  // it returns the exact stage id (1=Accepted, 2=Picked, 3=In-Transit,
  // 4=Ready For Delivery, 5=Delivered) so the progress bar matches
  // what Pathao's own tracking page shows. Fall back to the order
  // status string when the public endpoint didn't respond (e.g. the
  // recipient phone wasn't on the order record).
  const stateFromApi = timeline.state?.id ? timeline.state.id - 1 : null;
  const currentStage =
    stateFromApi != null ? stateFromApi : stageIndex(order.order_status);
  const isHappyPath = currentStage >= 0;

  return (
    <>
      <TopBar
        title={`Order #${order.order_consignment_id}`}
        subtitle={`${order.store_name}${
          order.merchant_order_id ? ` · Order ID ${order.merchant_order_id}` : ''
        }`}
        right={
          <>
            <RefreshButton
              onClick={() => load(true)}
              spinning={refreshing}
            />
            <a
              href={`https://merchant.pathao.com/courier/orders/${order.order_consignment_id}?isShowingActive=1`}
              target="_blank"
              rel="noreferrer"
              title="Open on Pathao panel"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
            >
              <ExternalLink size={12} /> Pathao
            </a>
            {order.order_status === 'Delivered' && (
              <button
                onClick={downloadPod}
                disabled={downloadingPod}
                title="Download proof of delivery"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 backdrop-blur transition hover:bg-white disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
              >
                {downloadingPod ? <Spinner size={12} /> : <FileDown size={12} />}
                POD
              </button>
            )}
            {order.contact_collectable_amount_update_status?.can_update && (
              <button
                onClick={() => setEditOpen(true)}
                title="Edit recipient, location, parcel info, or COD amount"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
              >
                <Pencil size={12} />
                Edit
              </button>
            )}
            {CANCELLABLE_STATUSES.has(order.order_status) && (
              <button
                onClick={onCancel}
                disabled={cancelling}
                title="Cancel this Pathao shipment"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/50"
              >
                {cancelling ? <Spinner size={12} /> : <XCircle size={12} />}
                Cancel shipment
              </button>
            )}
          </>
        }
      />

      {/* Back link + status pills */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button
          onClick={() => navigate('/deliveries')}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft size={14} /> All Deliveries
        </button>
        <span className="text-slate-300 dark:text-slate-700">·</span>
        <span
          className={clsx(
            'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
            STATUS_PILL[order.order_status] ||
              'bg-slate-500/10 text-slate-600 dark:text-slate-400 ring-slate-500/20',
          )}
        >
          {order.order_status}
        </span>
        <span
          className={clsx(
            'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
            order.billing_status === 'Paid'
              ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400'
              : 'bg-amber-500/10 text-amber-700 ring-amber-500/20 dark:text-amber-400',
          )}
        >
          {order.billing_status}
        </span>
        {order.cash_on_delivery === 'Yes' && (
          <span className="inline-block rounded-md bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400">
            COD
          </span>
        )}
        <CopyId value={order.order_consignment_id} />
      </div>

      {/* Secondary action row */}
      <div className="mb-6 flex flex-wrap gap-2">
        <button
          onClick={() =>
            toast.info('Request Action is coming soon.', {
              title: 'Not yet available',
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <Activity size={12} /> Request Action
        </button>
        <button
          onClick={() =>
            toast.info('Report Issue is coming soon.', {
              title: 'Not yet available',
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <AlertTriangle size={12} /> Report Issue
        </button>
        <button
          onClick={() =>
            toast.info('Send Notes is coming soon.', {
              title: 'Not yet available',
            })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white/70 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <StickyNote size={12} /> Send Notes
        </button>
      </div>

      {/* Two-column body */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* LEFT — Recipient + Timeline */}
        <div className="space-y-6 lg:col-span-2">
          <Card
            title="Recipient Details"
            right={
              order.is_recipient_flagged && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                  <Flag size={11} /> Recipient flagged
                </span>
              )
            }
          >
            {order.failed_reason && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                {order.failed_reason}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Name">{order.recipient_name}</Field>
              <Field label="Phone">{order.recipient_phone}</Field>
              <Field label="Secondary Phone">{order.recipient_secondary_phone}</Field>
              <Field label="City">{order.city_name}</Field>
              <Field label="Zone">{order.zone_name}</Field>
              <Field label="Area">{order.area_name}</Field>
              <div className="sm:col-span-2">
                <Field label="Address">{order.recipient_address}</Field>
              </div>
              <Field label="Amount to Collect">
                {order.cash_on_delivery === 'Yes'
                  ? `৳ ${fmt(order.order_amount)}`
                  : 'Non-COD'}
              </Field>
            </div>
          </Card>

          <Card title="Timeline">
            {/* Progress bar */}
            <div className="mb-6">
              <div className="relative">
                <div className="absolute left-3 right-3 top-3 h-0.5 bg-slate-200 dark:bg-slate-800" />
                {isHappyPath && currentStage > 0 && (
                  <div
                    className="absolute left-3 top-3 h-0.5 bg-gradient-to-r from-emerald-500 to-teal-600 transition-all"
                    style={{
                      width: `calc(${(currentStage / (STAGES.length - 1)) * 100}% - 24px)`,
                    }}
                  />
                )}
                <div className="relative flex justify-between">
                  {STAGES.map((s, i) => {
                    const reached = isHappyPath && i <= currentStage;
                    const Icon = s.icon;
                    return (
                      <div key={s.key} className="flex flex-col items-center gap-1.5">
                        <div
                          className={clsx(
                            'flex h-7 w-7 items-center justify-center rounded-full ring-4',
                            reached
                              ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white ring-emerald-500/20'
                              : 'bg-slate-100 text-slate-400 ring-white dark:bg-slate-800 dark:ring-slate-950',
                          )}
                        >
                          <Icon size={14} />
                        </div>
                        <div
                          className={clsx(
                            'text-[11px] font-medium',
                            reached
                              ? 'text-slate-900 dark:text-white'
                              : 'text-slate-400',
                          )}
                        >
                          {s.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Activity log rendering:
                · Only the PUBLIC tracking endpoint produces real per-
                  stage events. When that responded, render the full
                  stage-grouped GranularTimeline (matches Pathao's own
                  tracking page).
                · For every other case (synthesized fallback, endpoint
                  unreachable, recipient phone missing) revert to the
                  simple flat list of events the order-info endpoint
                  exposes. That's the previous behavior — accurate, no
                  guessing about which stage a status belongs to. */}
            {timeline.source === 'public-tracking' &&
            timeline.events.length > 0 ? (
              <GranularTimeline events={timeline.events} />
            ) : (
              <>
                <ul className="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-slate-800">
                  <li>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      Order created
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {order.order_created_at}
                    </div>
                  </li>
                  {order.sorted_at && (
                    <li>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        Sorted at hub
                      </div>
                      <div className="text-[11px] text-slate-500">{order.sorted_at}</div>
                    </li>
                  )}
                  <li>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      Status: {order.order_status}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Last updated {order.order_status_updated_at}
                    </div>
                  </li>
                  {order.billing_date && (
                    <li>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        Billed
                      </div>
                      <div className="text-[11px] text-slate-500">{order.billing_date}</div>
                    </li>
                  )}
                </ul>
                <p className="mt-4 text-[11px] text-slate-400">
                  {timelineLoading
                    ? 'Loading detailed activity log from Pathao…'
                    : 'Pathao’s granular activity log was not returned for this consignment. Showing the summary events the order-info endpoint exposes.'}
                </p>
              </>
            )}

            {!isHappyPath && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50/60 p-2.5 text-[11px] text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
                This consignment is off the standard delivery path.
              </div>
            )}
          </Card>
        </div>

        {/* RIGHT — Cost + Delivery Info */}
        <div className="space-y-6">
          <Card
            title="Cost of Delivery"
            right={
              <span
                className={clsx(
                  'inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1',
                  order.billing_status === 'Paid'
                    ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-400'
                    : 'bg-amber-500/10 text-amber-700 ring-amber-500/20 dark:text-amber-400',
                )}
              >
                {order.billing_status}
              </span>
            }
          >
            <div className="space-y-2">
              <CostRow label="Delivery Fee" value={order.delivery_fee} />
              <CostRow label="COD Fee" value={order.cod_fee} />
              <CostRow label="Discount" value={order.discount} accent="discount" />
              <CostRow
                label="Promo Discount"
                value={order.promo_discount}
                accent="discount"
              />
              <CostRow
                label="Additional Charge"
                value={order.additional_charge}
              />
              <CostRow
                label="Compensation Cost"
                value={order.compensation_cost}
              />
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
              <span className="font-semibold text-slate-900 dark:text-white">
                Total Cost
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white">
                ৳ {fmt(order.total_fee)}
              </span>
            </div>
          </Card>

          <Card
            title="Delivery Info"
            right={
              order.cash_on_delivery === 'Yes' && (
                <span className="inline-block rounded-md bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 ring-1 ring-indigo-500/20 dark:text-indigo-400">
                  COD
                </span>
              )
            }
          >
            <div className="grid grid-cols-2 gap-4">
              <Field label="Product Type">{order.item_type}</Field>
              <Field label="Delivery Type">
                {order.delivery_type === 48
                  ? 'Normal (48 hours)'
                  : order.delivery_type === 12
                    ? 'On-demand (12 hours)'
                    : `#${order.delivery_type}`}
              </Field>
              <Field label="Weight">
                {order.total_weight ? `${order.total_weight} kg` : null}
              </Field>
              <Field label="Amount to Collect">
                ৳ {fmt(order.order_amount)}
              </Field>
              <div className="col-span-2">
                <Field label="Product Description">
                  {order.item_description || order.order_description}
                </Field>
              </div>
              <div className="col-span-2">
                <Field label="Special Instruction">
                  {order.delivery_instruction}
                </Field>
              </div>
              <div className="col-span-2">
                <Field label="Modification Notes">
                  {order.modification_notes}
                </Field>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {editOpen && (
        <EditConsignmentDrawer
          consignment={order}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            load(true);
          }}
        />
      )}
    </>
  );
}

// Map a raw Pathao event status (variable casing / spelling) to one
// of our 5 canonical stages. Anything we don't recognise falls into
// "other" and renders ungrouped at the bottom.
function stageKeyForEventStatus(status) {
  const s = String(status || '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (s.includes('deliver') && !s.includes('returnto') && !s.includes('ready'))
    return 'delivered';
  if (s.includes('readyfordelivery') || s.includes('assignedfordelivery'))
    return 'ready';
  if (s.includes('intransit') || s.includes('transit') || s.includes('dispatch'))
    return 'transit';
  if (s.includes('picked') || s.includes('pickuphub') || s.includes('atsorting'))
    return 'picked';
  if (
    s.includes('pickuprequested') ||
    s.includes('orderconfirmed') ||
    s.includes('accepted') ||
    s.includes('pending') ||
    s.includes('assignedforpickup') ||
    s.includes('pickup')
  )
    return 'accepted';
  return 'other';
}

function formatEventTimestamp(s) {
  if (!s) return '';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

// Renders the activity log grouped by stage. Each stage gets a header
// row with a check icon (only green when at least one Pathao event for
// that stage was logged) and a list of underlying events with
// timestamps — matching Pathao's own customer-facing tracking page.
// Stages with no events stay open-circled, even if the overall order
// status has technically moved past them.
function GranularTimeline({ events }) {
  const grouped = new Map(STAGES.map((s) => [s.key, []]));
  const other = [];
  for (const e of events) {
    const key = stageKeyForEventStatus(e.status || e.description);
    if (grouped.has(key)) grouped.get(key).push(e);
    else other.push(e);
  }
  return (
    <ul className="space-y-4">
      {STAGES.map((s, i) => {
        const list = grouped.get(s.key) || [];
        const reached = list.length > 0;
        return (
          <li key={s.key} className="flex gap-3">
            <div className="flex flex-col items-center">
              <div
                className={clsx(
                  'flex h-5 w-5 items-center justify-center rounded-full ring-1',
                  reached
                    ? 'bg-emerald-500 text-white ring-emerald-500/30'
                    : 'bg-white text-slate-400 ring-slate-300 dark:bg-slate-900 dark:ring-slate-700',
                )}
              >
                <CheckCircle2 size={11} />
              </div>
              {i < STAGES.length - 1 && (
                <div
                  className={clsx(
                    'mt-1 w-0.5 flex-1',
                    reached
                      ? 'bg-emerald-300 dark:bg-emerald-700'
                      : 'bg-slate-200 dark:bg-slate-800',
                  )}
                />
              )}
            </div>
            <div className="flex-1 pb-4">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {s.label}
              </div>
              {list.length > 0 ? (
                <ul className="mt-1.5 space-y-2">
                  {list.map((e, idx) => (
                    <li key={idx}>
                      <div className="text-[13px] text-slate-700 dark:text-slate-300">
                        - {e.description || e.status}
                        {e.location && !String(e.description || '').includes(e.location) ? (
                          <span className="text-slate-500"> · {e.location}</span>
                        ) : null}
                      </div>
                      {e.at && (
                        <div className="text-[11px] text-slate-500">
                          {formatEventTimestamp(e.at)}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </li>
        );
      })}
      {other.length > 0 && (
        <li className="border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Other events
          </div>
          <ul className="mt-2 space-y-2">
            {other.map((e, idx) => (
              <li key={idx}>
                <div className="text-[13px] text-slate-700 dark:text-slate-300">
                  - {e.description || e.status}
                </div>
                {e.at && (
                  <div className="text-[11px] text-slate-500">
                    {formatEventTimestamp(e.at)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </li>
      )}
    </ul>
  );
}
