import { useEffect, useState } from 'react';
import {
  X,
  Truck,
  Save,
  Package,
  MapPin,
  Phone,
  Mail,
  User,
  Baby,
  Calendar,
  RefreshCw,
  Printer,
  Pencil,
} from 'lucide-react';
import Spinner from './Spinner.jsx';
import {
  fetchOrder,
  updateOrder,
  fetchOrderNotes,
  addOrderNote,
  shipOrder,
  fetchPathaoCities,
  fetchPathaoZones,
  fetchPathaoAreas,
  calcPathaoPrice,
  trackConsignment,
  diagnoseOrderPathao,
  fetchProducts,
  resolveAssetUrl,
  shipOrderSteadfast,
  trackSteadfastConsignment,
} from '../api/client.js';
import SearchableSelect from './SearchableSelect.jsx';
import { useToast } from './Toast.jsx';
import { formatDMY } from '../utils/datetime.js';
import { orderBreakdown } from '../lib/orderMoney.js';

const ORDER_STATUSES = [
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
];

// Pathao requires the local 11-digit BD format (01XXXXXXXXX). Woo stores
// phones in every shape imaginable — `+8801...`, `8801...`, `00880-1...`,
// `801...` (typo, missing the second 8), or with spaces/dashes. Strip the
// country prefix + non-digits, then ensure the result starts with `0`.
//
// Examples:
//   +8801608642286 → 01608642286
//   8801608642286  → 01608642286
//   801608642286   → 01608642286
//   01608642286    → 01608642286 (unchanged)
function normalizeBdPhone(raw) {
  if (!raw) return '';
  let d = String(raw).replace(/\D/g, '');
  if (d.startsWith('00880')) d = d.slice(5);
  else if (d.startsWith('880')) d = d.slice(3);
  else if (d.startsWith('80')) d = d.slice(2);
  if (d && !d.startsWith('0')) d = '0' + d;
  return d;
}

// Match the broad meta-key search the rest of the app uses so plugin-
// specific keys still surface.
function latestMeta(order, exactKeys, patterns = []) {
  if (!order?.meta_data) return '';
  const isMatch = (k) => {
    if (exactKeys.includes(k)) return true;
    for (const re of patterns) if (re.test(k)) return true;
    return false;
  };
  const hits = order.meta_data.filter(
    (m) => isMatch(m.key) && !String(m.key).startsWith('_brainybox'),
  );
  if (!hits.length) return '';
  // Prefer the latest by meta id when ids exist (WC dupes). Local/standalone
  // orders store meta WITHOUT ids, so fall back to the last entry with a
  // value — otherwise an id-only comparison never picks a winner (→ '').
  const withId = hits.filter((m) => Number.isFinite(Number(m.id)));
  if (withId.length) {
    const latest = withId.reduce((acc, m) => (Number(m.id) > Number(acc.id) ? m : acc));
    if (latest?.value) return latest.value;
  }
  const lastWithValue = [...hits].reverse().find((m) => m.value != null && m.value !== '');
  return lastWithValue?.value || '';
}

// Display a stored gender value nicely: boy/girl/other (storefront) or
// male/female → Male / Female / Other. Unknown values are title-cased.
function prettyGender(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (['boy', 'male', 'm', 'son'].includes(v)) return 'Male';
  if (['girl', 'female', 'f', 'daughter'].includes(v)) return 'Female';
  if (['other', 'others', 'o'].includes(v)) return 'Other';
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

function readBabyFromOrder(order) {
  const name = latestMeta(
    order,
    [
      '_billing_baby_name',
      'billing_baby_name',
      'baby_name',
      'baby_full_name',
      'babys_full_name',
    ],
    [/(baby|child|kid|babys?)[_-]?(full[_-]?)?name/i],
  );
  const gender = latestMeta(
    order,
    [
      'billing_gender', // BrainyBox storefront key
      '_billing_gender',
      '_billing_baby_gender',
      'billing_baby_gender',
      'baby_gender',
      'babys_gender',
    ],
    [/(baby|child|kid|babys?)[_-]?(gender|sex)/i],
  );
  const dob = latestMeta(
    order,
    [
      'billing_birth', // BrainyBox storefront key
      '_billing_birth',
      '_billing_baby_dob',
      'billing_baby_dob',
      'baby_dob',
      'baby_date_of_birth',
      'babys_date_of_birth',
      'babys_dob',
      '_billing_dob',
      'billing_dob',
      'date_of_birth',
      '_dob',
      'dob',
    ],
    [
      /(baby|child|kid|babys?)[_-]?(dob|birth(day|date)?|date[_-]of[_-]birth)/i,
      /^(_billing_|_)?dob$/i,
      /^(_billing_|_)?date[_-]?of[_-]?birth$/i,
    ],
  );
  if (!name && !gender && !dob) return null;
  return { name, gender, dob };
}

function readParentFullName(order) {
  return latestMeta(
    order,
    [
      '_billing_your_full_name',
      'billing_your_full_name',
      'your_full_name',
      'parent_name',
      'parent_full_name',
      'customer_full_name',
    ],
    [/your[_-]?full[_-]?name|parent[_-]?(full[_-]?)?name/i],
  );
}

function readPathaoMeta(order) {
  const find = (k) => order?.meta_data?.find((m) => m.key === k)?.value;
  // Prefer the server-side enrichment block (auto-detects across every
  // WP Pathao plugin variant). Fall through to canonical meta keys for
  // any cached payload that pre-dates the enrichment.
  const enriched = order?._pathao || null;
  return {
    consignmentId: enriched?.consignmentId || find('_pathao_consignment_id'),
    status: enriched?.status || find('_pathao_status'),
    fee: enriched?.deliveryFee ?? find('_pathao_delivery_fee'),
    source: enriched?.source || null,
  };
}

// Courier-agnostic shipment reader. Prefers the normalized `_courier`
// field (written by both Pathao and Steadfast going forward); falls back
// to the legacy Pathao-only detection for orders shipped before `_courier`
// existed, or via an external WP Pathao plugin.
function readCourierMeta(order) {
  const c = order?._courier;
  if (c?.provider) {
    return {
      provider: c.provider,
      consignmentId: c.consignmentId,
      status: c.status,
      fee: c.fee,
      trackingUrl: c.trackingUrl || '',
    };
  }
  const legacy = readPathaoMeta(order);
  return legacy.consignmentId
    ? { provider: 'pathao', ...legacy, trackingUrl: '' }
    : { provider: null };
}

export default function OrderDrawer({
  open,
  orderId,
  initialTab = 'detail',
  // Preselect a courier when the caller already knows which one (e.g. the
  // Orders row's courier picker menu). Falls back to the company default.
  initialCourier = null,
  pathaoOrder = null, // joined Pathao record from the Orders page (merchant_order_id match)
  company = null, // active company — used for courier readiness + default courier
  onClose,
  onChanged,
  onOpenInvoice,
  onZoomImage,
  onEditOrder,
}) {
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(initialTab);
  const [statusDraft, setStatusDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  // Pathao-meta diagnostic state — populated when the operator clicks
  // "Diagnose Pathao". Holds the raw dump so we can see why a WP-sent
  // order's tracking ID isn't being detected.
  const [diagnoseResult, setDiagnoseResult] = useState(null);

  // Courier picked for THIS shipment — prefers an explicit initialCourier
  // (e.g. the Orders row's picker menu), else the company's default
  // courier, but can always be overridden per-order. Only couriers with
  // credentials configured are selectable (see courier readiness below).
  const [courier, setCourier] = useState(
    initialCourier || company?.defaultCourier || 'pathao',
  );

  // Pathao shipping state
  const [cities, setCities] = useState([]);
  const [zones, setZones] = useState([]);
  const [areas, setAreas] = useState([]);
  const [shipForm, setShipForm] = useState({
    recipientName: '',
    recipientPhone: '',
    recipientPhone2: '',
    recipientAddress: '',
    amountToCollect: '',
    itemQuantity: 1,
    recipientCity: '',
    recipientZone: '',
    recipientArea: '',
    itemWeight: 0.5,
    deliveryType: 48,
    itemType: 2,
    specialInstruction: '',
  });
  const [priceQuote, setPriceQuote] = useState(null);
  // Cached productId → weight(kg) lookup. Populated lazily once when
  // the drawer first opens for an order. Used to compute the
  // consignment's Item weight from the order's line items (Σ
  // product.weight × qty) so the Send-to-Pathao form doesn't fall
  // back to the hardcoded 0.5kg default for orders where every
  // product has a weight set in WC.
  const [productWeightMap, setProductWeightMap] = useState(null);

  const reload = async () => {
    if (!orderId) return;
    setLoading(true);
    setError(null);
    try {
      const [o, ns] = await Promise.all([
        fetchOrder(orderId),
        fetchOrderNotes(orderId).catch(() => []),
      ]);
      setOrder(o);
      setNotes(ns);
      setStatusDraft(o.status);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && orderId) {
      setTab(initialTab);
      // Reset all per-order state so opening a second order doesn't
      // inherit the previous order's recipient name / phone / address /
      // city-zone-area / quoted price. Without this, the "Send to Pathao"
      // panel surfaces stale data from whichever order was opened first.
      setShipForm({
        recipientName: '',
        recipientPhone: '',
        recipientPhone2: '',
        recipientAddress: '',
        amountToCollect: '',
        itemQuantity: 1,
        recipientCity: '',
        recipientZone: '',
        recipientArea: '',
        itemWeight: 0.5,
        deliveryType: 48,
        itemType: 2,
        specialInstruction: '',
      });
      setZones([]);
      setAreas([]);
      setPriceQuote(null);
      setCourier(initialCourier || company?.defaultCourier || 'pathao');
      setError(null);
      reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId, initialTab, initialCourier]);

  useEffect(() => {
    if (open && tab === 'ship' && cities.length === 0) {
      fetchPathaoCities().then(setCities).catch((e) => setError(e.message));
    }
  }, [open, tab, cities.length]);

  // Lazy-fetch the products list once the drawer is open and we have
  // an order to fill against. Cached on the backend (5-min TTL), so
  // this is one round-trip per drawer session at most. Only stores
  // the weights — the rest of each product object is discarded.
  useEffect(() => {
    if (!open || !order || productWeightMap) return;
    fetchProducts({})
      .then((r) => {
        const list = r?.items || r || [];
        const m = {};
        for (const p of list) {
          const w = Number(p?.weight);
          if (Number.isFinite(w) && w > 0) m[p.id] = w;
        }
        setProductWeightMap(m);
      })
      .catch(() => setProductWeightMap({})); // empty map → fall back gracefully
  }, [open, order, productWeightMap]);

  // Auto-populate recipient fields from the WC order's billing/shipping when
  // the order loads. Mirrors the Pathao WP plugin behaviour: name, phone,
  // address, COD amount, and item quantity are pre-filled but editable.
  useEffect(() => {
    if (!order) return;
    const b = order.billing || {};
    const s = order.shipping || {};
    const totalQty = (order.line_items || []).reduce(
      (sum, li) => sum + (Number(li.quantity) || 0),
      0,
    );
    // Compute the consignment weight from the order's line items:
    //   Σ (product.weight × line.quantity), in WC's configured unit
    //   (typically kg). Skips lines whose product has no weight on
    //   file — if EVERY line is unweighted, the computed total is 0
    //   and we fall back to the saved meta / hardcoded default.
    const computedWeight = (() => {
      if (!productWeightMap) return 0;
      let total = 0;
      for (const li of order.line_items || []) {
        const pid = li.product_id;
        const w = productWeightMap[pid];
        if (!w) continue;
        total += w * (Number(li.quantity) || 0);
      }
      return +total.toFixed(2);
    })();
    const fullAddress = [
      s.address_1 || b.address_1,
      s.address_2 || b.address_2,
      s.city || b.city,
      s.state || b.state,
      s.postcode || b.postcode,
    ]
      .filter(Boolean)
      .join(', ');
    // Read the Pathao city/zone/area + weight that OrderEditor may have
    // stamped on the order when it was created. These are stored as Woo
    // meta so we can pre-select the matching dropdowns here — saves the
    // operator from picking them again, and guarantees the consignment
    // payload uses valid numeric IDs.
    const findMeta = (key) =>
      order.meta_data?.find((m) => m.key === key)?.value ?? '';
    const savedCity = findMeta('_brainybox_pathao_city');
    const savedZone = findMeta('_brainybox_pathao_zone');
    const savedArea = findMeta('_brainybox_pathao_area');
    const savedWeight = Number(findMeta('_brainybox_pathao_weight'));

    setShipForm((f) => ({
      ...f,
      // Only prefill if the user hasn't typed something custom already.
      recipientName:
        f.recipientName ||
        `${b.first_name || ''} ${b.last_name || ''}`.trim() ||
        'Customer',
      recipientPhone: f.recipientPhone || normalizeBdPhone(b.phone) || '',
      recipientAddress: f.recipientAddress || fullAddress,
      amountToCollect:
        f.amountToCollect !== ''
          ? f.amountToCollect
          : Math.round(parseFloat(order.total) || 0),
      itemQuantity: f.itemQuantity > 1 ? f.itemQuantity : totalQty || 1,
      recipientCity: f.recipientCity || savedCity || '',
      recipientZone: f.recipientZone || savedZone || '',
      recipientArea: f.recipientArea || savedArea || '',
      // Weight priority (highest first):
      //   1. computedWeight from product.weight × qty — preferred
      //      whenever the products have weight set in WC
      //   2. savedWeight from a portal-side OrderEditor save
      //   3. whatever's in f.itemWeight (operator's typed value or
      //      the hardcoded 0.5 default)
      itemWeight:
        computedWeight > 0
          ? computedWeight
          : savedWeight > 0
            ? savedWeight
            : f.itemWeight,
    }));
  }, [order, productWeightMap]);

  // When prefilled city/zone IDs are present, eagerly load the matching
  // zones/areas list so the SearchableSelect can display the saved
  // option's label instead of just the numeric ID.
  useEffect(() => {
    if (shipForm.recipientCity && zones.length === 0) {
      fetchPathaoZones(shipForm.recipientCity).then(setZones).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipForm.recipientCity]);
  useEffect(() => {
    if (shipForm.recipientZone && areas.length === 0) {
      fetchPathaoAreas(shipForm.recipientZone).then(setAreas).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipForm.recipientZone]);

  const onCity = async (cityId) => {
    setShipForm((f) => ({ ...f, recipientCity: cityId, recipientZone: '', recipientArea: '' }));
    setZones([]);
    setAreas([]);
    if (cityId) setZones(await fetchPathaoZones(cityId));
  };
  const onZone = async (zoneId) => {
    setShipForm((f) => ({ ...f, recipientZone: zoneId, recipientArea: '' }));
    setAreas([]);
    if (zoneId) setAreas(await fetchPathaoAreas(zoneId));
  };

  const quotePrice = async () => {
    if (!shipForm.recipientCity || !shipForm.recipientZone) return;
    setBusy('price');
    try {
      const p = await calcPathaoPrice({
        itemType: shipForm.itemType,
        deliveryType: shipForm.deliveryType,
        itemWeight: Number(shipForm.itemWeight),
        recipientCity: Number(shipForm.recipientCity),
        recipientZone: Number(shipForm.recipientZone),
      });
      setPriceQuote(p);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const handleShip = async () => {
    setBusy('ship');
    setError(null);
    try {
      const result =
        courier === 'steadfast'
          ? await shipOrderSteadfast(orderId, {
              recipientName: shipForm.recipientName.trim() || undefined,
              recipientPhone: shipForm.recipientPhone.trim() || undefined,
              recipientAddress: shipForm.recipientAddress.trim() || undefined,
              codAmount:
                shipForm.amountToCollect !== ''
                  ? Number(shipForm.amountToCollect)
                  : undefined,
              note: shipForm.specialInstruction,
            })
          : await shipOrder(orderId, {
              recipientName: shipForm.recipientName.trim() || undefined,
              recipientPhone: shipForm.recipientPhone.trim() || undefined,
              recipientSecondaryPhone:
                shipForm.recipientPhone2.trim() || undefined,
              recipientAddress: shipForm.recipientAddress.trim() || undefined,
              amountToCollect:
                shipForm.amountToCollect !== ''
                  ? Number(shipForm.amountToCollect)
                  : undefined,
              itemQuantity: Number(shipForm.itemQuantity) || undefined,
              recipientCity: Number(shipForm.recipientCity) || undefined,
              recipientZone: Number(shipForm.recipientZone) || undefined,
              recipientArea: Number(shipForm.recipientArea) || undefined,
              itemWeight: Number(shipForm.itemWeight) || 0.5,
              deliveryType: Number(shipForm.deliveryType) || 48,
              itemType: Number(shipForm.itemType) || 2,
              specialInstruction: shipForm.specialInstruction,
            });
      onChanged?.();
      await reload();
      setTab('detail');
      const consignmentId = result.consignment.consignment_id;
      const feeMsg =
        courier === 'pathao' && result.consignment.delivery_fee != null
          ? ` · fee ৳${result.consignment.delivery_fee}`
          : '';
      toast.success(`Consignment ${consignmentId}${feeMsg}`, {
        title: 'Shipment created',
      });
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(msg, { title: 'Shipment failed' });
    } finally {
      setBusy(null);
    }
  };

  const handleStatusSave = async () => {
    setBusy('status');
    try {
      await updateOrder(orderId, { status: statusDraft });
      onChanged?.();
      await reload();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const handleAddNote = async () => {
    if (!noteDraft.trim()) return;
    setBusy('note');
    try {
      await addOrderNote(orderId, noteDraft);
      setNoteDraft('');
      const ns = await fetchOrderNotes(orderId);
      setNotes(ns);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const refreshTracking = async () => {
    const meta = readCourierMeta(order);
    if (!meta.consignmentId) return;
    setBusy('track');
    try {
      if (meta.provider === 'steadfast') {
        const info = await trackSteadfastConsignment(meta.consignmentId);
        toast.info(`Status: ${info?.delivery_status || 'unknown'}`, {
          title: 'Steadfast tracking',
        });
      } else {
        const info = await trackConsignment(meta.consignmentId);
        const status =
          info?.order_status_slug || info?.order_status || 'unknown';
        toast.info(
          `Status: ${status}${info?.updated_at ? ` · ${info.updated_at}` : ''}`,
          { title: 'Pathao tracking' },
        );
      }
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(msg, { title: 'Tracking failed' });
    } finally {
      setBusy(null);
    }
  };

  if (!open) return null;
  const localMeta = readPathaoMeta(order);
  // Combined view: prefer joined Pathao record (live truth) over local meta
  // (which is empty for stores that don't have a Woo↔Pathao plugin).
  const meta = {
    consignmentId:
      pathaoOrder?.order_consignment_id || localMeta.consignmentId,
    status: pathaoOrder?.order_status || localMeta.status,
    fee: pathaoOrder?.delivery_fee ?? localMeta.fee,
  };
  // Courier-agnostic view used to gate the ship tab / "already shipped"
  // banner — prefers the live-joined Pathao record (same precedence as
  // `meta` above) so an in-flight Pathao shipment is detected the same
  // way, but falls back to `_courier` for Steadfast (which has no
  // equivalent joined-record source on this page).
  const courierMeta = meta.consignmentId
    ? { provider: 'pathao', ...meta }
    : readCourierMeta(order);
  const hasShipment = !!courierMeta.consignmentId;
  // If the parent landed us on the ship tab for an already-shipped order,
  // bounce to detail instead.
  if (tab === 'ship' && hasShipment) {
    setTab('detail');
  }
  const billing = order?.billing || {};

  const pathaoReady = company?.pathaoClientIdSet && company?.pathaoClientSecretSet;
  const steadfastReady = company?.steadfastApiKeySet && company?.steadfastSecretKeySet;

  const tabs = [
    { k: 'detail', l: 'Detail' },
    ...(hasShipment ? [] : [{ k: 'ship', l: 'Ship' }]),
    { k: 'notes', l: `Notes (${notes.length})` },
  ];

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="flex items-center justify-between px-5 py-4">
            <div className="min-w-0">
              <div className="text-lg font-bold text-slate-900 dark:text-white">
                Order {order?.number ? `#${order.number}` : '…'}
              </div>
              <div className="text-xs text-slate-500">
                {order?.date_created
                  ? new Date(order.date_created).toLocaleString()
                  : ''}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {order && onEditOrder && (
                <button
                  onClick={() => onEditOrder(order)}
                  title="Edit customer, items, status — syncs to WooCommerce"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                >
                  <Pencil size={13} />
                  Edit
                </button>
              )}
              {order && onOpenInvoice && (
                <button
                  onClick={() => onOpenInvoice(order)}
                  title="Print invoice"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Printer size={13} />
                  Invoice
                </button>
              )}
              <button
                onClick={onClose}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={18} />
              </button>
            </div>
          </div>
          <div className="flex gap-1 px-5">
            {tabs.map((t) => (
              <button
                key={t.k}
                onClick={() => setTab(t.k)}
                className={`rounded-t-lg px-3 py-2 text-xs font-semibold transition ${
                  tab === t.k
                    ? 'bg-gradient-to-r from-emerald-500/10 to-teal-500/10 text-emerald-700 dark:from-emerald-500/20 dark:to-teal-500/20 dark:text-emerald-300'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {t.l}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading ? (
            <Spinner.Block label="Loading order…" />
          ) : !order ? (
            <div className="text-sm text-slate-500">Order not found.</div>
          ) : tab === 'detail' ? (
            <div className="space-y-4">
              {/* Status edit */}
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Status
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    {ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleStatusSave}
                    disabled={busy === 'status' || statusDraft === order.status}
                    className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
                  >
                    {busy === 'status' ? <Spinner size={13} /> : <Save size={13} />}
                    Update
                  </button>
                </div>
              </div>

              {/* Diagnose Pathao — visible only when no consignment was
                  detected. Dumps the raw WC meta_data so we can see
                  whether the tracking ID is missing entirely (WP hides
                  protected meta from REST) or just unmatched by the
                  detector. */}
              {!meta.consignmentId && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      No Pathao tracking detected
                    </div>
                    <button
                      onClick={async () => {
                        setBusy('diagnose');
                        try {
                          const r = await diagnoseOrderPathao(order.id);
                          setDiagnoseResult(r);
                        } catch (e) {
                          toast.error(e.response?.data?.error || e.message);
                        } finally {
                          setBusy(null);
                        }
                      }}
                      disabled={busy === 'diagnose'}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                    >
                      {busy === 'diagnose' ? <Spinner size={11} /> : null}
                      Diagnose Pathao
                    </button>
                  </div>
                  <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                    If WP-admin shows a tracking ID but the portal doesn't,
                    click Diagnose to see exactly what meta_data WordPress
                    returned for this order.
                  </p>
                </div>
              )}

              {/* Pathao tracking */}
              {meta.consignmentId && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      <Truck size={12} /> Pathao Shipment
                    </div>
                    <button
                      onClick={refreshTracking}
                      disabled={busy === 'track'}
                      className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {busy === 'track' ? <Spinner size={11} /> : <RefreshCw size={11} />}
                      Refresh status
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <div className="text-slate-500">Consignment</div>
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {meta.consignmentId}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Status</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {meta.status || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Delivery fee</div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        ৳ {meta.fee || '—'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Customer */}
              <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Customer
                </div>
                <div className="space-y-1 text-sm">
                  <div className="font-medium text-slate-900 dark:text-white">
                    {billing.first_name} {billing.last_name}
                  </div>
                  {(() => {
                    const parent = readParentFullName(order);
                    return parent &&
                      parent !== `${billing.first_name || ''} ${billing.last_name || ''}`.trim() ? (
                      <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                        <User size={12} />
                        <span>
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Your full name:
                          </span>{' '}
                          {parent}
                        </span>
                      </div>
                    ) : null;
                  })()}
                  {billing.phone && (
                    <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <Phone size={12} /> {billing.phone}
                    </div>
                  )}
                  {billing.email && (
                    <div className="flex items-center gap-1 text-slate-600 dark:text-slate-400">
                      <Mail size={12} /> {billing.email}
                    </div>
                  )}
                  {(billing.address_1 || billing.city) && (
                    <div className="flex items-start gap-1 text-slate-600 dark:text-slate-400">
                      <MapPin size={12} className="mt-0.5" />
                      <span>
                        {[billing.address_1, billing.address_2, billing.city, billing.state, billing.postcode]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Baby details — custom WC checkout fields surfaced like the WP admin */}
              {(() => {
                const baby = readBabyFromOrder(order);
                if (!baby) return null;
                return (
                  <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 dark:border-sky-900/60 dark:bg-sky-950/20">
                    <div className="mb-2 inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                      <Baby size={12} /> Baby details
                    </div>
                    <div className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-3">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Full name
                        </div>
                        <div className="text-slate-900 dark:text-white">
                          {baby.name || (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Gender
                        </div>
                        <div className="text-slate-900 dark:text-white">
                          {baby.gender ? (
                            prettyGender(baby.gender)
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Date of birth
                        </div>
                        <div className="text-slate-900 dark:text-white">
                          {baby.dob ? (
                            formatDMY(baby.dob) || baby.dob
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Line items */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  <Package size={12} /> Line items ({order.line_items?.length || 0})
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(order.line_items || []).map((li) => (
                    <li
                      key={li.id}
                      className="flex items-center justify-between gap-3 px-4 py-2 text-sm"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {li.image?.src ? (
                          <img
                            src={resolveAssetUrl(li.image.src)}
                            alt=""
                            onClick={() => onZoomImage?.(resolveAssetUrl(li.image.src))}
                            className="h-10 w-10 shrink-0 cursor-zoom-in rounded-lg object-cover ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70"
                          />
                        ) : (
                          <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-slate-900 dark:text-white">
                            {li.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            × {li.quantity} @ ৳{' '}
                            {li.subtotal && li.quantity
                              ? +(parseFloat(li.subtotal) / li.quantity).toFixed(2)
                              : li.price}
                          </div>
                        </div>
                      </div>
                      {/* Pre-discount line price, so the rows add up to the
                          Subtotal below and the discount appears once, as
                          its own row, instead of silently inside a line. */}
                      <div className="font-semibold text-slate-900 dark:text-white">
                        ৳ {li.subtotal || li.total}
                      </div>
                    </li>
                  ))}
                </ul>
                {(() => {
                  // Shared with the order emails, the PDF invoice and the
                  // shopper's My Account — lib/orderMoney.js. Every row is
                  // always shown in the same order, so the figures a
                  // merchant sees here match what the customer was sent.
                  const m = orderBreakdown(order);
                  const Row = ({ label, children, tone }) => (
                    <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm dark:border-slate-800">
                      <span className="text-slate-500">{label}</span>
                      <span className={`font-semibold ${tone || 'text-slate-900 dark:text-white'}`}>
                        {children}
                      </span>
                    </div>
                  );
                  return (
                    <>
                      <Row label="Subtotal">৳ {m.itemsSubtotal.toFixed(2)}</Row>
                      {m.discount > 0 && (
                        <Row
                          label={`Discount${m.couponCode ? ` (${m.couponCode})` : ''}`}
                          tone="text-emerald-600 dark:text-emerald-400"
                        >
                          − ৳ {m.discount.toFixed(2)}
                        </Row>
                      )}
                      <Row
                        label={m.deliveryLabel || 'Delivery charge'}
                        tone={m.freeDelivery ? 'text-emerald-600 dark:text-emerald-400' : undefined}
                      >
                        {m.freeDelivery ? 'Free' : `৳ ${m.delivery.toFixed(2)}`}
                      </Row>
                      {m.fees > 0 && <Row label="Other charges">৳ {m.fees.toFixed(2)}</Row>}
                      {m.tax > 0 && <Row label="Tax">৳ {m.tax.toFixed(2)}</Row>}
                      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2 text-sm dark:border-slate-800">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">Total</span>
                        <span className="text-base font-bold text-slate-900 dark:text-white">
                          ৳ {m.total.toFixed(2)}
                        </span>
                      </div>
                      {/* Recovered delivery: the record lacked it, but the
                          stored total included it. Flag it so the merchant
                          knows the figure was derived, not read. */}
                      {m.deliveryInferred && (
                        <p className="px-4 pb-2 text-[11px] text-amber-600 dark:text-amber-400">
                          Delivery was missing from this order&rsquo;s record and has
                          been worked out from its total.
                        </p>
                      )}
                      {!m.reconciles && (
                        <p className="px-4 pb-2 text-[11px] text-amber-600 dark:text-amber-400">
                          These rows don&rsquo;t add up to the total (off by ৳{' '}
                          {Math.abs(
                            m.total - (m.itemsSubtotal - m.discount + m.delivery + m.fees + m.tax),
                          ).toFixed(2)}
                          ) — part of this order&rsquo;s discount or delivery record is
                          missing. The total is what the customer owes.
                        </p>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          ) : tab === 'ship' ? (
            <div className="space-y-3">
              {courierMeta.consignmentId ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                  This order already has a{' '}
                  {courierMeta.provider === 'steadfast' ? 'Steadfast' : 'Pathao'}{' '}
                  shipment:{' '}
                  <span className="font-mono font-semibold">{courierMeta.consignmentId}</span>.
                  {courierMeta.provider !== 'steadfast' &&
                    ' To re-ship, cancel in Pathao panel first.'}
                </div>
              ) : !pathaoReady && !steadfastReady ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                  No courier configured — set up Pathao or Steadfast under
                  Settings before shipping.
                </div>
              ) : (
                <>
                  {/* Courier selector */}
                  <div className="flex gap-2">
                    {pathaoReady && (
                      <button
                        type="button"
                        onClick={() => setCourier('pathao')}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          courier === 'pathao'
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        Pathao
                      </button>
                    )}
                    {steadfastReady && (
                      <button
                        type="button"
                        onClick={() => setCourier('steadfast')}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                          courier === 'steadfast'
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        Steadfast
                      </button>
                    )}
                  </div>

                  {/* What's being shipped — small product summary */}
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Items in this shipment
                    </div>
                    <ul className="space-y-1.5">
                      {(order.line_items || []).map((li) => (
                        <li key={li.id} className="flex items-center gap-2.5">
                          {li.image?.src ? (
                            <img
                              src={resolveAssetUrl(li.image.src)}
                              alt=""
                              onClick={() => onZoomImage?.(resolveAssetUrl(li.image.src))}
                              className="h-9 w-9 shrink-0 cursor-zoom-in rounded-md object-cover ring-1 ring-slate-200/70 transition hover:ring-emerald-400 dark:ring-slate-700/70"
                            />
                          ) : (
                            <div className="h-9 w-9 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                              {li.name}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              × {li.quantity} · ৳ {li.total}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-900/30">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Recipient (auto-filled from order — edit if needed)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Field label="Name">
                        <ShipInput
                          value={shipForm.recipientName}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              recipientName: e.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Phone">
                        <ShipInput
                          value={shipForm.recipientPhone}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              recipientPhone: e.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Secondary phone">
                        <ShipInput
                          value={shipForm.recipientPhone2}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              recipientPhone2: e.target.value,
                            }))
                          }
                          placeholder="optional"
                        />
                      </Field>
                    </div>
                    <div className="mt-2">
                      <Field label="Address">
                        <textarea
                          rows={2}
                          value={shipForm.recipientAddress}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              recipientAddress: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        />
                      </Field>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Field label="Collectable amount (৳)">
                        <ShipInput
                          type="number"
                          value={shipForm.amountToCollect}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              amountToCollect: e.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Quantity">
                        <ShipInput
                          type="number"
                          min="1"
                          value={shipForm.itemQuantity}
                          onChange={(e) =>
                            setShipForm((f) => ({
                              ...f,
                              itemQuantity: e.target.value,
                            }))
                          }
                        />
                      </Field>
                    </div>
                  </div>

                  {courier === 'pathao' && (
                    <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        City
                      </label>
                      <SearchableSelect
                        options={cities.map((c) => ({
                          value: c.city_id,
                          label: c.city_name,
                        }))}
                        value={shipForm.recipientCity}
                        onChange={(v) => onCity(v)}
                        placeholder={`Search ${cities.length} cities…`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Zone
                      </label>
                      <SearchableSelect
                        options={zones.map((z) => ({
                          value: z.zone_id,
                          label: z.zone_name,
                        }))}
                        value={shipForm.recipientZone}
                        onChange={(v) => onZone(v)}
                        disabled={!zones.length}
                        placeholder={
                          zones.length
                            ? `Search ${zones.length} zones…`
                            : 'Pick a city first'
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Area
                      </label>
                      <SearchableSelect
                        options={areas.map((a) => ({
                          value: a.area_id,
                          label: a.area_name,
                        }))}
                        value={shipForm.recipientArea}
                        onChange={(v) =>
                          setShipForm((f) => ({ ...f, recipientArea: v }))
                        }
                        disabled={!areas.length}
                        placeholder={
                          areas.length
                            ? `Search ${areas.length} areas…`
                            : 'Pick a zone first'
                        }
                      />
                    </div>
                    </div>
                  )}

                  {courier === 'pathao' && (
                    <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Weight (kg)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.5"
                        max="10"
                        value={shipForm.itemWeight}
                        onChange={(e) =>
                          setShipForm((f) => ({ ...f, itemWeight: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Delivery type
                      </label>
                      <select
                        value={shipForm.deliveryType}
                        onChange={(e) =>
                          setShipForm((f) => ({ ...f, deliveryType: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value={48}>Normal (48)</option>
                        <option value={12}>On-demand (12)</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Item type
                      </label>
                      <select
                        value={shipForm.itemType}
                        onChange={(e) =>
                          setShipForm((f) => ({ ...f, itemType: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <option value={2}>Parcel</option>
                        <option value={1}>Document</option>
                      </select>
                    </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Special instructions (optional)
                    </label>
                    <input
                      value={shipForm.specialInstruction}
                      onChange={(e) =>
                        setShipForm((f) => ({ ...f, specialInstruction: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      placeholder="e.g. Deliver before 5 PM"
                    />
                  </div>

                  {courier === 'pathao' && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={quotePrice}
                        disabled={!shipForm.recipientCity || !shipForm.recipientZone || busy === 'price'}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {busy === 'price' ? <Spinner size={13} /> : <Calendar size={13} />}
                        Estimate price
                      </button>
                      {priceQuote && (
                        <span className="text-xs text-slate-600 dark:text-slate-400">
                          ≈ ৳ {priceQuote.final_price ?? priceQuote.price}
                        </span>
                      )}
                    </div>
                  )}

                  {/* City / zone / area are NOT required on this form.
                      If the operator picked them, great — they're sent
                      through to Pathao. If they're blank we just omit
                      them and let Pathao surface whatever validation
                      error makes sense (or accept the consignment with
                      the address-only routing it can infer). */}
                  <button
                    onClick={handleShip}
                    disabled={busy === 'ship'}
                    className="w-full rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
                  >
                    {busy === 'ship' ? (
                      <span className="inline-flex items-center gap-2">
                        <Spinner size={14} /> Creating shipment…
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <Truck size={14} />
                        Create {courier === 'steadfast' ? 'Steadfast' : 'Pathao'} shipment & save to order
                      </span>
                    )}
                  </button>

                  <p className="text-[11px] text-slate-500">
                    {courier === 'steadfast'
                      ? 'The consignment ID is saved to the order for tracking.'
                      : 'The consignment ID is written back to the Woo order so the WordPress "Pathao Courier" column updates automatically.'}
                  </p>
                </>
              )}
            </div>
          ) : (
            // Notes tab
            <div className="space-y-3">
              <div className="space-y-2">
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  rows={3}
                  placeholder="Add a private note…"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
                <button
                  onClick={handleAddNote}
                  disabled={!noteDraft.trim() || busy === 'note'}
                  className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50"
                >
                  Add note
                </button>
              </div>
              <ul className="space-y-2">
                {notes.map((n) => (
                  <li
                    key={n.id}
                    className="rounded-lg border border-slate-200 bg-white/40 p-3 text-sm dark:border-slate-800 dark:bg-slate-900/40"
                  >
                    <div className="text-[11px] text-slate-500">
                      {new Date(n.date_created).toLocaleString()} ·{' '}
                      {n.customer_note ? 'Customer note' : 'Private'}
                    </div>
                    <div className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                      {n.note}
                    </div>
                  </li>
                ))}
                {notes.length === 0 && (
                  <li className="text-center text-xs text-slate-500">No notes yet.</li>
                )}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Pathao diagnostic result modal */}
      {diagnoseResult && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-6"
          onClick={() => setDiagnoseResult(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Pathao Diagnosis · Order #{diagnoseResult.orderNumber}
              </h2>
              <button
                onClick={() => setDiagnoseResult(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                <div className="font-semibold text-slate-700 dark:text-slate-300">
                  Detection result
                </div>
                <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-slate-600 dark:text-slate-400">
                  {JSON.stringify(diagnoseResult.detected, null, 2)}
                </pre>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                <div className="font-semibold text-amber-800 dark:text-amber-300">
                  Diagnosis
                </div>
                <p className="mt-1 text-amber-700 dark:text-amber-300">
                  {diagnoseResult.hint}
                </p>
              </div>

              {diagnoseResult.pathaoLikeKeys?.length > 0 && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="mb-1 font-semibold text-emerald-800 dark:text-emerald-300">
                    Pathao-related meta keys found ({diagnoseResult.pathaoLikeKeys.length})
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                    {JSON.stringify(diagnoseResult.pathaoLikeKeys, null, 2)}
                  </pre>
                </div>
              )}

              {diagnoseResult.dbPrefixValues?.length > 0 && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 dark:border-sky-900/60 dark:bg-sky-950/30">
                  <div className="mb-1 font-semibold text-sky-800 dark:text-sky-300">
                    Meta with Pathao DB-prefix value ({diagnoseResult.dbPrefixValues.length})
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[11px] text-sky-700 dark:text-sky-300">
                    {JSON.stringify(diagnoseResult.dbPrefixValues, null, 2)}
                  </pre>
                </div>
              )}

              <details className="rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                  All meta keys returned by WordPress ({diagnoseResult.metaCount})
                </summary>
                <pre className="mt-2 max-h-[400px] overflow-auto whitespace-pre-wrap font-mono text-[10px] text-slate-600 dark:text-slate-400">
                  {JSON.stringify(diagnoseResult.allMetaKeys, null, 2)}
                </pre>
              </details>

              <div className="text-[11px] text-slate-500">
                Share this dump with support if the tracking ID still isn't
                detected — we'll either extend the detector or give you a
                one-line WP snippet to expose the meta.
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

function ShipInput({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
      {...rest}
    />
  );
}
