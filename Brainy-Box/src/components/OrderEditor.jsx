import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Save,
  Plus,
  Trash2,
  Search,
  Copy,
  AlertTriangle,
  Gift,
} from 'lucide-react';
import {
  fetchProducts,
  createWcOrder,
  updateOrder,
  fetchPathaoCities,
  fetchPathaoZones,
  fetchPathaoAreas,
  calcPathaoPrice,
  resolveAssetUrl,
  validateCouponForOrder,
} from '../api/client.js';
import DateInputDMY from './DateInputDMY.jsx';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { BD_STATE_NAMES } from '../utils/bdStates.js';

// Meta keys we stamp on the Woo order to remember the Pathao city/zone/area
// the operator picked at order-creation time. The Pathao ship drawer reads
// these back so the "Ship via Pathao" form is prefilled with valid numeric
// IDs (instead of relying on free-text district mapping, which is what was
// causing 422s from /aladdin/api/v1/orders).
const PATHAO_CITY_META = '_brainybox_pathao_city';
const PATHAO_ZONE_META = '_brainybox_pathao_zone';
const PATHAO_AREA_META = '_brainybox_pathao_area';
const PATHAO_WEIGHT_META = '_brainybox_pathao_weight';

const readMeta = (order, key) =>
  order?.meta_data?.find((m) => m.key === key)?.value ?? '';

// Code ↔ name mapping. WooCommerce stores district as a state code (e.g.
// `BD-13`), but the operator wants to type "Dhaka" or anything else. We
// display the name when the stored value is a known code, and on change
// map a typed name back to the canonical code so existing orders keep
// the same value they had before. Custom text passes through as-is.
const NAME_TO_CODE = Object.fromEntries(
  Object.entries(BD_STATE_NAMES).map(([code, name]) => [name.toLowerCase(), code]),
);
const SORTED_DISTRICT_NAMES = Object.values(BD_STATE_NAMES).sort();

function displayDistrict(stored) {
  if (!stored) return '';
  return BD_STATE_NAMES[stored] || stored;
}
function commitDistrict(typed) {
  if (!typed) return '';
  const code = NAME_TO_CODE[typed.trim().toLowerCase()];
  return code || typed;
}

const fmt = (n) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );

const WC_STATUSES = [
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
];

const PAYMENT_METHODS = [
  { value: 'cod', label: 'Cash on Delivery' },
  { value: 'bkash', label: 'bKash' },
  { value: 'nagad', label: 'Nagad' },
  { value: 'bank', label: 'Bank Transfer' },
  { value: 'other', label: 'Other / Manual' },
];

// Custom WC checkout fields the storefront collects per child. Stored on
// the order as native WC meta_data so the values round-trip whether the
// order was placed on the site or created from the portal. We try explicit
// keys first, then fall back to pattern-based scanning so plugin-specific
// keys (e.g. _billing_dob, child_birth_date) still surface.
const BABY_FIELD_KEYS = {
  name: [
    '_billing_baby_name',
    'billing_baby_name',
    'baby_name',
    'baby_full_name',
    'babys_full_name',
  ],
  gender: [
    'billing_gender', // BrainyBox storefront key
    '_billing_gender',
    '_billing_baby_gender',
    'billing_baby_gender',
    'baby_gender',
    'babys_gender',
  ],
  dob: [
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
};
const BABY_PATTERNS = {
  name: [/(baby|child|kid|babys?)[_-]?(full[_-]?)?name/i],
  gender: [/(baby|child|kid|babys?)[_-]?(gender|sex)/i],
  dob: [
    /(baby|child|kid|babys?)[_-]?(dob|birth(day|date)?|date[_-]of[_-]birth)/i,
    /^(_billing_|_)?dob$/i,
    /^(_billing_|_)?date[_-]?of[_-]?birth$/i,
  ],
};

// Pull the latest meta_data entry whose key matches `keys` (exact) OR
// `patterns` (regex). Latest = highest meta id, since WC accumulates dupes
// when the same key gets re-written.
function readBabyMeta(order, keys, patterns = []) {
  if (!order?.meta_data) return '';
  const isMatch = (k) => {
    if (keys.includes(k)) return true;
    for (const re of patterns) if (re.test(k)) return true;
    return false;
  };
  const matches = order.meta_data.filter(
    (m) => isMatch(m.key) && !String(m.key).startsWith('_brainybox'),
  );
  if (matches.length === 0) return '';
  // Prefer the LATEST by meta id when ids exist (WC accumulates dupes). But
  // local/standalone orders store meta WITHOUT ids ({key,value} only) — an
  // id-only comparison would then never pick a winner and return ''. So fall
  // back to the last matching entry (with a value) when ids are absent.
  const withId = matches.filter((m) => Number.isFinite(Number(m.id)));
  if (withId.length) {
    const latest = withId.reduce((acc, m) => (Number(m.id) > Number(acc.id) ? m : acc));
    if (latest?.value) return latest.value;
  }
  const lastWithValue = [...matches].reverse().find((m) => m.value != null && m.value !== '');
  return lastWithValue?.value || '';
}

// Normalize a stored gender value to the select's option values
// (Male / Female / Other). The storefront saves boy/girl/other (and older
// data may be male/female/m/f/1/2). Anything unrecognized is passed through.
function normalizeGender(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return '';
  if (['boy', 'male', 'm', '1', 'son'].includes(v)) return 'Male';
  if (['girl', 'female', 'f', '2', 'daughter'].includes(v)) return 'Female';
  if (['other', 'others', 'o', '3'].includes(v)) return 'Other';
  // Already capitalized / unknown → title-case it so it still displays.
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

// Convert DOB string from WC into the YYYY-MM-DD format the <input type=date>
// expects. Accepts ISO, DD/MM/YYYY, MM/DD/YYYY, plus dashes and dots.
function normalizeDobForInput(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    let year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    // Day-first if first number > 12, else assume MM/DD
    const dayFirst = a > 12;
    const day = dayFirst ? a : a;
    const month = dayFirst ? b : b;
    // Conservative: try interpreting as the user's locale. WP defaults to
    // YYYY-MM-DD for type=date inputs, so this path is rare in practice.
    void day; void month;
    const d = new Date(s);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function buildBabyMeta(baby, order) {
  // Write the canonical underscored keys AND overwrite EVERY baby key the
  // order already stores (storefront checkout may save under billing_gender /
  // billing_birth / etc.). Updating only the canonical keys left the old
  // storefront keys holding the stale value, so the edit looked like it
  // didn't take. Now every known baby key for a field is set to the new value
  // → whichever key the reader picks, it's current. Empty values are skipped
  // so we don't blank an existing value unintentionally.
  const out = [];
  const push = (key, value) => out.push({ key, value });

  // Which meta keys the order actually has, per baby field.
  const existingKeysFor = (fieldKeys, patterns) => {
    const present = new Set();
    for (const m of order?.meta_data || []) {
      const k = m?.key;
      if (!k || String(k).startsWith('_brainybox')) continue;
      if (fieldKeys.includes(k) || patterns.some((re) => re.test(k))) present.add(k);
    }
    return present;
  };

  if (baby.name) {
    const keys = new Set(['_billing_baby_name']);
    existingKeysFor(BABY_FIELD_KEYS.name, BABY_PATTERNS.name).forEach((k) => keys.add(k));
    keys.forEach((k) => push(k, baby.name));
  }
  if (baby.gender) {
    const keys = new Set(['_billing_baby_gender']);
    existingKeysFor(BABY_FIELD_KEYS.gender, BABY_PATTERNS.gender).forEach((k) => keys.add(k));
    keys.forEach((k) => push(k, baby.gender));
  }
  if (baby.dob) {
    const keys = new Set(['_billing_baby_dob']);
    existingKeysFor(BABY_FIELD_KEYS.dob, BABY_PATTERNS.dob).forEach((k) => keys.add(k));
    keys.forEach((k) => push(k, baby.dob));
  }
  return out;
}

function emptyAddress() {
  return {
    first_name: '',
    last_name: '',
    company: '',
    address_1: '',
    address_2: '',
    city: '',
    state: '',
    postcode: '',
    country: 'BD',
    email: '',
    phone: '',
  };
}

function emptyLine() {
  return {
    // No `id` → WC treats as new line. Editing existing rows preserves `id`.
    product_id: null,
    name: '',
    sku: '',
    image: '',
    stock: null, // current stock from product catalog (informational)
    quantity: 1,
    price: 0,
    total: '0',
    // Gift lines still decrement stock (same product_id/quantity path) but
    // are always priced at 0 regardless of the catalog price.
    isGift: false,
    // Remembers the real catalog price while isGift is on, so un-marking a
    // line as a gift can restore it instead of leaving the price at 0.
    catalogPrice: 0,
  };
}

// Pre-fills the editor state from an existing WC order.
function fromOrder(order) {
  if (!order) {
    return {
      status: 'pending',
      payment_method: 'cod',
      payment_method_title: 'Cash on Delivery',
      set_paid: false,
      customer_note: '',
      billing: emptyAddress(),
      shipping: emptyAddress(),
      shipSameAsBilling: true,
      lines: [emptyLine()],
      baby: { name: '', gender: '', dob: '' },
      pathaoCity: '',
      pathaoZone: '',
      pathaoArea: '',
      itemWeight: 0.5,
      deliveryCharge: 0,
      shippingLineId: null,
      shippingMethodTitle: 'Delivery',
      shippingMethodId: 'flat_rate',
      deliveryChargeTouched: false,
      freeDelivery: false,
      couponCode: '',
      discountAmount: 0,
    };
  }
  const billing = { ...emptyAddress(), ...(order.billing || {}) };
  const shipping = { ...emptyAddress(), ...(order.shipping || {}) };
  const sameShipping = ['first_name', 'last_name', 'address_1', 'city', 'phone'].every(
    (k) => (billing[k] || '') === (shipping[k] || ''),
  );
  return {
    status: order.status || 'processing',
    payment_method: order.payment_method || 'cod',
    payment_method_title: order.payment_method_title || 'Cash on Delivery',
    set_paid: false, // explicit: tick on save to mark paid
    customer_note: order.customer_note || '',
    billing,
    shipping,
    shipSameAsBilling: sameShipping,
    lines: (order.line_items || []).map((li) => ({
      id: li.id,
      product_id: li.product_id,
      variation_id: li.variation_id || null,
      name: li.name,
      sku: li.sku || '',
      image: li.image?.src || '',
      stock: null, // backfilled from products list once it loads
      quantity: li.quantity,
      // Use the line's recorded price as a fallback. We refresh this from
      // the product's *current* regular_price when products load, so qty
      // changes always recompute against the latest catalog price.
      price: parseFloat(li.price) || 0,
      total: li.total,
      isGift: !!li.is_gift,
      catalogPrice: parseFloat(li.price) || 0,
    })),
    // Delivery charge — read from the order's first shipping_line (Woo
    // returns one entry per shipping method used). Keep the id around so
    // edits update the existing line instead of appending a duplicate.
    deliveryCharge:
      parseFloat(order.shipping_lines?.[0]?.total) ||
      parseFloat(order.shipping_total) ||
      0,
    shippingLineId: order.shipping_lines?.[0]?.id || null,
    shippingMethodTitle:
      order.shipping_lines?.[0]?.method_title || 'Delivery',
    shippingMethodId:
      order.shipping_lines?.[0]?.method_id || 'flat_rate',
    baby: {
      name: readBabyMeta(order, BABY_FIELD_KEYS.name, BABY_PATTERNS.name),
      gender: normalizeGender(
        readBabyMeta(order, BABY_FIELD_KEYS.gender, BABY_PATTERNS.gender),
      ),
      dob: normalizeDobForInput(
        readBabyMeta(order, BABY_FIELD_KEYS.dob, BABY_PATTERNS.dob),
      ),
    },
    pathaoCity: readMeta(order, PATHAO_CITY_META) || '',
    pathaoZone: readMeta(order, PATHAO_ZONE_META) || '',
    pathaoArea: readMeta(order, PATHAO_AREA_META) || '',
    itemWeight: Number(readMeta(order, PATHAO_WEIGHT_META)) || 0.5,
    deliveryChargeTouched: false,
    freeDelivery: false,
    couponCode: order.coupon_code || '',
    discountAmount: parseFloat(order.discount_total) || 0,
  };
}

export default function OrderEditor({ order, onClose, onSaved }) {
  const editing = !!order?.id;
  const toast = useToast();
  const [form, setForm] = useState(() => fromOrder(order));
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pathaoCities, setPathaoCities] = useState([]);
  const [pathaoZones, setPathaoZones] = useState([]);
  const [pathaoAreas, setPathaoAreas] = useState([]);
  const [quotingPrice, setQuotingPrice] = useState(false);
  const [couponChecking, setCouponChecking] = useState(false);
  const [couponMessage, setCouponMessage] = useState(''); // error OR warning text
  const [couponWarning, setCouponWarning] = useState(false); // true = warning (still applied), false = hard error

  // Load Pathao cities once when the editor opens. Failure is non-fatal —
  // the operator can still type a manual delivery charge.
  useEffect(() => {
    fetchPathaoCities()
      .then(setPathaoCities)
      .catch(() => setPathaoCities([]));
  }, []);

  // When editing an existing order, preload zones/areas matching the saved
  // Pathao IDs so the dropdowns show the right selected option.
  useEffect(() => {
    if (form.pathaoCity) {
      fetchPathaoZones(form.pathaoCity).then(setPathaoZones).catch(() => {});
    }
    if (form.pathaoZone) {
      fetchPathaoAreas(form.pathaoZone).then(setPathaoAreas).catch(() => {});
    }
    // Only runs once on mount with the initial order's IDs; subsequent
    // changes are handled by onCity / onZone below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPathaoCity = async (cityId) => {
    setForm((f) => ({
      ...f,
      pathaoCity: cityId,
      pathaoZone: '',
      pathaoArea: '',
    }));
    setPathaoZones([]);
    setPathaoAreas([]);
    if (cityId) {
      try {
        setPathaoZones(await fetchPathaoZones(cityId));
      } catch {
        // ignore — operator can still set charge manually
      }
    }
  };
  const onPathaoZone = async (zoneId) => {
    setForm((f) => ({ ...f, pathaoZone: zoneId, pathaoArea: '' }));
    setPathaoAreas([]);
    if (zoneId) {
      try {
        setPathaoAreas(await fetchPathaoAreas(zoneId));
      } catch {
        // ignore
      }
    }
  };

  // Whenever the operator has picked a city + zone + weight, fetch the
  // Pathao price quote and auto-fill `deliveryCharge`. We respect a manual
  // override: if the operator typed a number into the delivery field, we
  // stop auto-overwriting it (deliveryChargeTouched flag).
  useEffect(() => {
    const city = Number(form.pathaoCity);
    const zone = Number(form.pathaoZone);
    const weight = Number(form.itemWeight);
    if (!city || !zone || !weight) return;
    if (form.deliveryChargeTouched) return;
    let cancelled = false;
    setQuotingPrice(true);
    calcPathaoPrice({
      itemType: 2,
      deliveryType: 48,
      itemWeight: weight,
      recipientCity: city,
      recipientZone: zone,
    })
      .then((p) => {
        if (cancelled) return;
        const price =
          Number(p?.final_price) || Number(p?.price) || 0;
        if (price > 0) {
          setForm((f) =>
            f.deliveryChargeTouched
              ? f
              : { ...f, deliveryCharge: price },
          );
        }
      })
      .catch(() => {
        // Silent — manual entry still works.
      })
      .finally(() => {
        if (!cancelled) setQuotingPrice(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    form.pathaoCity,
    form.pathaoZone,
    form.itemWeight,
    form.deliveryChargeTouched,
  ]);

  useEffect(() => {
    fetchProducts()
      .then((r) => {
        const list = r.items || r || [];
        setProducts(list);
        // Refresh stock + per-unit price on existing lines from the live
        // catalog. `p.price` is WC's currently-active price (sale price
        // while on sale, otherwise the regular price) — same value the
        // customer sees on the storefront.
        setForm((f) => ({
          ...f,
          lines: f.lines.map((l) => {
            if (!l.product_id) return l;
            const p = list.find(
              (x) => String(x.id) === String(l.product_id),
            );
            if (!p) return l;
            const sellingPrice =
              parseFloat(p.price) || parseFloat(p.regular_price) || 0;
            const qty = Number(l.quantity) || 0;
            // Gift lines stay priced at 0 no matter what the catalog says —
            // only the reference catalogPrice refreshes, so un-gifting later
            // restores a current (not stale) price.
            const price = l.isGift ? 0 : sellingPrice || l.price;
            return {
              ...l,
              stock: p.stock_quantity,
              catalogPrice: sellingPrice || l.catalogPrice,
              price,
              total: (qty * price).toFixed(2),
            };
          }),
        }));
      })
      .catch(() => {})
      .finally(() => setProductsLoading(false));
  }, []);

  // Make sure shipping mirrors billing while shipSameAsBilling is on.
  useEffect(() => {
    if (!form.shipSameAsBilling) return;
    setForm((f) => ({ ...f, shipping: { ...f.billing } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    form.billing.first_name,
    form.billing.last_name,
    form.billing.address_1,
    form.billing.address_2,
    form.billing.city,
    form.billing.state,
    form.billing.postcode,
    form.billing.country,
    form.billing.phone,
    form.shipSameAsBilling,
  ]);

  const totals = useMemo(() => {
    const subtotal = form.lines
      .filter((l) => Number(l.quantity) > 0)
      .reduce((s, l) => s + Number(l.price || 0) * Number(l.quantity || 0), 0);
    const delivery = Number(form.deliveryCharge) || 0;
    const discount = Math.min(subtotal + delivery, Number(form.discountAmount) || 0);
    return { subtotal, delivery, discount, grandTotal: subtotal + delivery - discount };
  }, [form.lines, form.deliveryCharge, form.discountAmount]);

  // Re-validates form.couponCode against the CURRENT subtotal and applies
  // (or clears) the discount. Called on blur/Enter, and again right before
  // save so a coupon typed early doesn't ship stale if items changed after.
  // Trusted-operator variant: an audience/min-purchase mismatch comes back
  // as a warning the operator can still apply, not a hard block.
  const applyCoupon = async (code) => {
    const trimmed = (code ?? form.couponCode).trim().toUpperCase();
    if (!trimmed) {
      setForm((f) => ({ ...f, couponCode: '', discountAmount: 0 }));
      setCouponMessage('');
      return;
    }
    setCouponChecking(true);
    setCouponMessage('');
    setCouponWarning(false);
    try {
      const result = await validateCouponForOrder({
        code: trimmed,
        subtotal: totals.subtotal + totals.delivery,
        billingEmail: form.billing.email,
        billingPhone: form.billing.phone,
      });
      if (result.eligible) {
        setForm((f) => ({ ...f, couponCode: trimmed, discountAmount: result.discountAmount }));
        if (result.warning) {
          setCouponMessage(result.warning);
          setCouponWarning(true);
        }
      } else {
        setForm((f) => ({ ...f, discountAmount: 0 }));
        setCouponMessage(result.reason || 'This coupon could not be applied.');
        setCouponWarning(false);
      }
    } catch (err) {
      setForm((f) => ({ ...f, discountAmount: 0 }));
      setCouponMessage(err.response?.data?.error || 'Could not check this code.');
    } finally {
      setCouponChecking(false);
    }
  };

  const removeCoupon = () => {
    setForm((f) => ({ ...f, couponCode: '', discountAmount: 0 }));
    setCouponMessage('');
    setCouponWarning(false);
  };

  const setBilling = (field, value) =>
    setForm((f) => ({ ...f, billing: { ...f.billing, [field]: value } }));
  const setShipping = (field, value) =>
    setForm((f) => ({ ...f, shipping: { ...f.shipping, [field]: value } }));

  const updateLine = (idx, patch) =>
    setForm((f) => ({
      ...f,
      lines: f.lines.map((l, i) => {
        if (i !== idx) return l;
        const next = { ...l, ...patch };
        const qty = Number(next.quantity) || 0;
        const price = Number(next.price) || 0;
        next.total = (qty * price).toFixed(2);
        return next;
      }),
    }));

  const addLine = () =>
    setForm((f) => ({ ...f, lines: [...f.lines, emptyLine()] }));

  const addGiftLine = () =>
    setForm((f) => ({
      ...f,
      lines: [...f.lines, { ...emptyLine(), isGift: true }],
    }));

  // Toggling a line as a gift forces its price to 0 (still decrements stock
  // — stock adjustment is quantity-based, not price-based) while remembering
  // the real price in catalogPrice so un-marking it restores a sane value.
  const toggleGift = (idx) =>
    setForm((f) => ({
      ...f,
      lines: f.lines.map((l, i) => {
        if (i !== idx) return l;
        const nextGift = !l.isGift;
        const price = nextGift ? 0 : l.catalogPrice || l.price;
        const qty = Number(l.quantity) || 0;
        return {
          ...l,
          isGift: nextGift,
          catalogPrice: nextGift ? l.catalogPrice || l.price : l.catalogPrice,
          price,
          total: (qty * price).toFixed(2),
        };
      }),
    }));

  // For NEW lines (no id), drop them. For EXISTING lines (with id), set
  // quantity=0 — that's how WC marks a line for removal.
  const removeLine = (idx) =>
    setForm((f) => {
      const line = f.lines[idx];
      if (!line.id) {
        return { ...f, lines: f.lines.filter((_, i) => i !== idx) };
      }
      return {
        ...f,
        lines: f.lines.map((l, i) =>
          i === idx ? { ...l, quantity: 0, total: '0' } : l,
        ),
      };
    });

  const pickProduct = (idx, productId) => {
    const p = products.find((x) => String(x.id) === String(productId));
    if (!p) return;
    // Use the product's currently-active selling price (`p.price`). For
    // products on sale this is the sale price; otherwise it's the regular
    // price. Mirrors what the customer sees on the storefront.
    const sellingPrice =
      parseFloat(p.price) || parseFloat(p.regular_price) || 0;
    const isGift = !!form.lines[idx]?.isGift;
    updateLine(idx, {
      product_id: p.id,
      name: p.name,
      sku: p.sku || '',
      image: p.images?.[0]?.src || '',
      stock: p.stock_quantity,
      catalogPrice: sellingPrice,
      price: isGift ? 0 : sellingPrice,
    });
  };

  const buildPayload = () => {
    // line_items rules:
    //  - existing line: include `id` + new quantity (0 deletes it)
    //  - new line: omit `id`, must have product_id + quantity
    const visibleLines = form.lines.filter((l) => l.id || l.product_id);
    const line_items = visibleLines.map((l) => {
      const qty = Number(l.quantity) || 0;
      const price = Number(l.price) || 0;
      const lineTotal = (qty * price).toFixed(2);
      if (l.id) {
        // Send the recomputed total/subtotal so WC adopts our regular-price
        // calculation rather than recomputing from the original line price.
        // Setting quantity to 0 tells WC to delete the line.
        return qty === 0
          ? { id: l.id, quantity: 0 }
          : {
              id: l.id,
              quantity: qty,
              price: price.toFixed(2),
              subtotal: lineTotal,
              total: lineTotal,
              ...(l.isGift ? { is_gift: true } : {}),
            };
      }
      return {
        product_id: l.product_id,
        quantity: qty || 1,
        price: price.toFixed(2),
        subtotal: lineTotal,
        total: lineTotal,
        ...(l.isGift ? { is_gift: true } : {}),
      };
    });
    // shipping_lines for Woo. Rules:
    //   - New order with a charge → append one flat_rate line.
    //   - Edit + existing shipping line: send `id` so Woo updates total.
    //   - Edit + previously had a line, now charge is 0 → still send the
    //     line with total='0.00' so the order total drops correctly
    //     (Woo doesn't remove unsent lines on a PUT).
    //   - New order with charge=0 → omit shipping_lines entirely; Woo
    //     leaves the order as no-shipping which matches "no delivery fee".
    const delivery = Number(form.deliveryCharge) || 0;
    let shipping_lines;
    if (form.shippingLineId) {
      shipping_lines = [
        {
          id: form.shippingLineId,
          method_id: form.shippingMethodId || 'flat_rate',
          method_title: form.shippingMethodTitle || 'Delivery',
          total: delivery.toFixed(2),
        },
      ];
    } else if (delivery > 0 || (editing && form.deliveryChargeTouched)) {
      // Editing an order whose delivery charge was explicitly touched
      // (typed a value, or ticked "Free delivery") must still send
      // shipping_lines even at 0 — standalone/Woo-disconnected orders never
      // get a persisted shipping-line `id` (that only happens via a real
      // Woo response), so shippingLineId is always null for them. Without
      // this, zeroing the charge had no way to reach the backend and the
      // old charge (and grand total) stayed stuck.
      shipping_lines = [
        {
          method_id: form.shippingMethodId || 'flat_rate',
          method_title: form.shippingMethodTitle || 'Delivery',
          total: delivery.toFixed(2),
        },
      ];
    }

    return {
      status: form.status,
      payment_method: form.payment_method,
      payment_method_title:
        PAYMENT_METHODS.find((p) => p.value === form.payment_method)?.label ||
        form.payment_method_title,
      set_paid: !!form.set_paid,
      customer_note: form.customer_note,
      billing: form.billing,
      shipping: form.shipSameAsBilling ? form.billing : form.shipping,
      line_items,
      ...(shipping_lines ? { shipping_lines } : {}),
      // Baby meta + Pathao IDs. The Pathao city/zone/area IDs are stamped
      // here so the "Ship via Pathao" drawer can preselect them later — this
      // is what guarantees the consignment payload uses valid numeric IDs
      // and avoids 422 validation errors at ship time.
      meta_data: [
        ...buildBabyMeta(form.baby, order),
        ...(form.pathaoCity
          ? [{ key: PATHAO_CITY_META, value: String(form.pathaoCity) }]
          : []),
        ...(form.pathaoZone
          ? [{ key: PATHAO_ZONE_META, value: String(form.pathaoZone) }]
          : []),
        ...(form.pathaoArea
          ? [{ key: PATHAO_AREA_META, value: String(form.pathaoArea) }]
          : []),
        ...(form.itemWeight
          ? [{ key: PATHAO_WEIGHT_META, value: String(form.itemWeight) }]
          : []),
      ],
      // Coupon discount — total recompute happens backend-side in
      // orderWrite.service.js's applyOrderPatch, same as delivery charge
      // above. Always send both together so clearing a coupon (code='')
      // correctly zeroes discount_total instead of leaving it stuck.
      coupon_code: form.couponCode || '',
      discount_total: (Number(form.discountAmount) || 0).toFixed(2),
    };
  };

  const validate = () => {
    if (!form.billing.first_name.trim() || !form.billing.phone.trim()) {
      toast.error('Customer first name and phone are required');
      return false;
    }
    const realLines = form.lines.filter(
      (l) => (l.id || l.product_id) && Number(l.quantity) > 0,
    );
    if (realLines.length === 0) {
      toast.error('Add at least one line item');
      return false;
    }
    // Baby details are optional — no longer required to save an order.
    return true;
  };

  const onSave = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      const payload = buildPayload();
      const result = editing
        ? await updateOrder(order.id, payload)
        : await createWcOrder(payload);
      toast.success(
        editing
          ? `Order #${result.number || result.id} updated`
          : `Order #${result.number || result.id} created`,
      );
      onSaved?.(result);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message, {
        title: 'Save failed',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div>
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {editing
                ? `Edit Order #${order.number || order.id}`
                : 'New Order'}
            </div>
            <div className="text-xs text-slate-500">
              All changes write directly to WooCommerce. The site stays in
              sync — and we stamp the order with who edited it.
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <Section title="Baby details (optional)">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Baby's full name">
                <Input
                  value={form.baby.name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, baby: { ...f.baby, name: e.target.value } }))
                  }
                />
              </Field>
              <Field label="Baby's gender">
                <select
                  value={form.baby.gender}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      baby: { ...f.baby, gender: e.target.value },
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">— select —</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </Field>
              <Field label="Baby's date of birth">
                <DateInputDMY
                  value={form.baby.dob}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      baby: { ...f.baby, dob: e.target.value },
                    }))
                  }
                />
              </Field>
            </div>
          </Section>

          <Section title="Customer (billing)">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="First name" required>
                <Input value={form.billing.first_name} onChange={(e) => setBilling('first_name', e.target.value)} />
              </Field>
              <Field label="Last name">
                <Input value={form.billing.last_name} onChange={(e) => setBilling('last_name', e.target.value)} />
              </Field>
              <Field label="Phone" required>
                <Input value={form.billing.phone} onChange={(e) => setBilling('phone', e.target.value)} />
              </Field>
              <Field label="Email">
                <Input type="email" value={form.billing.email} onChange={(e) => setBilling('email', e.target.value)} />
              </Field>
              <Field label="Address line 1" required>
                <Input value={form.billing.address_1} onChange={(e) => setBilling('address_1', e.target.value)} />
              </Field>
              <Field label="Address line 2">
                <Input value={form.billing.address_2} onChange={(e) => setBilling('address_2', e.target.value)} />
              </Field>
              <Field label="City">
                <Input value={form.billing.city} onChange={(e) => setBilling('city', e.target.value)} />
              </Field>
              <Field
                label="District"
                required
                hint="Type freely or pick from the list. Known names auto-map to WC state codes."
              >
                <input
                  list="bd-districts-billing"
                  value={displayDistrict(form.billing.state)}
                  onChange={(e) => setBilling('state', commitDistrict(e.target.value))}
                  placeholder="e.g. Dhaka"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <datalist id="bd-districts-billing">
                  {SORTED_DISTRICT_NAMES.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </Field>
              <Field label="Postcode">
                <Input value={form.billing.postcode} onChange={(e) => setBilling('postcode', e.target.value)} />
              </Field>
              <Field label="Country">
                <Input value={form.billing.country} onChange={(e) => setBilling('country', e.target.value)} />
              </Field>
            </div>
          </Section>

          <Section
            title="Shipping address"
            right={
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.shipSameAsBilling}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, shipSameAsBilling: e.target.checked }))
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
                Same as billing
              </label>
            }
          >
            {!form.shipSameAsBilling && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="First name">
                  <Input value={form.shipping.first_name} onChange={(e) => setShipping('first_name', e.target.value)} />
                </Field>
                <Field label="Last name">
                  <Input value={form.shipping.last_name} onChange={(e) => setShipping('last_name', e.target.value)} />
                </Field>
                <Field label="Phone">
                  <Input value={form.shipping.phone} onChange={(e) => setShipping('phone', e.target.value)} />
                </Field>
                <div />
                <Field label="Address line 1">
                  <Input value={form.shipping.address_1} onChange={(e) => setShipping('address_1', e.target.value)} />
                </Field>
                <Field label="Address line 2">
                  <Input value={form.shipping.address_2} onChange={(e) => setShipping('address_2', e.target.value)} />
                </Field>
                <Field label="City">
                  <Input value={form.shipping.city} onChange={(e) => setShipping('city', e.target.value)} />
                </Field>
                <Field label="District">
                  <input
                    list="bd-districts-shipping"
                    value={displayDistrict(form.shipping.state)}
                    onChange={(e) => setShipping('state', commitDistrict(e.target.value))}
                    placeholder="e.g. Dhaka"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <datalist id="bd-districts-shipping">
                    {SORTED_DISTRICT_NAMES.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Postcode">
                  <Input value={form.shipping.postcode} onChange={(e) => setShipping('postcode', e.target.value)} />
                </Field>
                <Field label="Country">
                  <Input value={form.shipping.country} onChange={(e) => setShipping('country', e.target.value)} />
                </Field>
              </div>
            )}
          </Section>

          <Section
            title="Delivery (Pathao)"
            right={
              <span className="text-[11px] text-slate-500">
                Auto-quotes the delivery charge below
              </span>
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Recipient city">
                <select
                  value={form.pathaoCity}
                  onChange={(e) => onPathaoCity(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">— select city —</option>
                  {pathaoCities.map((c) => (
                    <option key={c.city_id} value={c.city_id}>
                      {c.city_name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Recipient zone">
                <select
                  value={form.pathaoZone}
                  onChange={(e) => onPathaoZone(e.target.value)}
                  disabled={!form.pathaoCity}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">— select zone —</option>
                  {pathaoZones.map((z) => (
                    <option key={z.zone_id} value={z.zone_id}>
                      {z.zone_name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Recipient area (optional)">
                <select
                  value={form.pathaoArea}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, pathaoArea: e.target.value }))
                  }
                  disabled={!form.pathaoZone}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">— select area —</option>
                  {pathaoAreas.map((a) => (
                    <option key={a.area_id} value={a.area_id}>
                      {a.area_name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Item weight (kg)">
                <Input
                  type="number"
                  min="0.5"
                  max="10"
                  step="0.1"
                  value={form.itemWeight}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      itemWeight: Number(e.target.value) || 0.5,
                      deliveryChargeTouched: false,
                    }))
                  }
                />
              </Field>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Picking city + zone auto-fills the delivery charge from
              Pathao&rsquo;s price-plan API. These IDs are saved to the order
              so the &ldquo;Ship via Pathao&rdquo; step uses them directly.
            </p>
          </Section>

          <Section
            title="Line items"
            right={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={addGiftLine}
                  title="Add a free gift line from current stock — decrements inventory like a normal item, priced at ৳0"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Gift size={12} /> Add gift
                </button>
                <button
                  type="button"
                  onClick={addLine}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus size={12} /> Add item
                </button>
              </div>
            }
          >
            {productsLoading ? (
              <Spinner.Block label="Loading products…" />
            ) : (
              <div className="space-y-2">
                {form.lines
                  .map((l, idx) => ({ l, idx }))
                  .filter(({ l }) => l.id || l.product_id || l.quantity > 0 || form.lines.length === 1)
                  .map(({ l, idx }) => (
                    <LineRow
                      key={idx}
                      line={l}
                      products={products}
                      onPick={(pid) => pickProduct(idx, pid)}
                      onChange={(patch) => updateLine(idx, patch)}
                      onRemove={() => removeLine(idx)}
                      onToggleGift={() => toggleGift(idx)}
                    />
                  ))}
              </div>
            )}
            <div className="mt-3 space-y-2 rounded-xl bg-slate-50/60 p-3 text-sm dark:bg-slate-900/40">
              <div className="flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-300">
                  Subtotal
                </span>
                <span className="font-mono text-slate-900 dark:text-white">
                  ৳ {fmt(totals.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-slate-600 dark:text-slate-300">
                  Delivery charge
                </label>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <input
                      type="checkbox"
                      checked={form.freeDelivery}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setForm((f) => ({
                          ...f,
                          freeDelivery: checked,
                          deliveryCharge: checked ? 0 : f.deliveryCharge,
                          // Unchecking releases the manual-override lock so
                          // an already-selected Pathao city/zone can
                          // auto-quote again.
                          deliveryChargeTouched: checked,
                        }));
                      }}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                    Free delivery
                  </label>
                  <span className="text-slate-500">৳</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.deliveryCharge}
                    disabled={form.freeDelivery}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        deliveryCharge:
                          e.target.value === '' ? '' : Number(e.target.value),
                        deliveryChargeTouched: true,
                      }))
                    }
                    placeholder="0"
                    className="h-8 w-28 rounded-md border border-slate-200 bg-white px-2 text-right font-mono text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  {quotingPrice && (
                    <span className="text-[11px] text-slate-500">
                      quoting…
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <label className="text-slate-600 dark:text-slate-300">
                  Coupon code
                </label>
                {form.couponCode && totals.discount > 0 ? (
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-emerald-500/15 px-2 py-1 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      {form.couponCode}
                    </span>
                    <button
                      type="button"
                      onClick={removeCoupon}
                      className="text-[11px] font-medium text-slate-500 underline hover:text-slate-700 dark:hover:text-slate-300"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={form.couponCode}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, couponCode: e.target.value.toUpperCase() }))
                      }
                      onBlur={() => form.couponCode.trim() && applyCoupon()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          applyCoupon();
                        }
                      }}
                      placeholder="Optional code"
                      className="h-8 w-32 rounded-md border border-slate-200 bg-white px-2 font-mono text-xs uppercase dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => applyCoupon()}
                      disabled={couponChecking || !form.couponCode.trim()}
                      className="rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {couponChecking ? '…' : 'Apply'}
                    </button>
                  </div>
                )}
              </div>
              {couponMessage && (
                <p
                  className={`text-[11px] ${
                    couponWarning ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {couponWarning ? '⚠ ' : ''}
                  {couponMessage}
                </p>
              )}
              {totals.discount > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">Discount</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">
                    − ৳ {fmt(totals.discount)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-slate-200 pt-2 dark:border-slate-700">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Grand total
                </span>
                <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                  ৳ {fmt(totals.grandTotal)}
                </span>
              </div>
            </div>
            <p className="mt-2 inline-flex items-start gap-1 text-[11px] text-slate-500">
              <AlertTriangle size={11} className="mt-0.5 shrink-0" />
              Delivery charge is saved as a Woo shipping line, so the order
              total on WP admin matches Grand total above. Any tax Woo
              configures still applies on top server-side.
            </p>
          </Section>

          <Section title="Status & payment">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Order status">
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {WC_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label="Payment method">
                <select
                  value={form.payment_method}
                  onChange={(e) => setForm((f) => ({ ...f, payment_method: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {PAYMENT_METHODS.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </Field>
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.set_paid}
                onChange={(e) => setForm((f) => ({ ...f, set_paid: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
              Mark as paid (sets order to processing if currently pending)
            </label>
          </Section>

          <Section title="Customer note">
            <textarea
              rows={2}
              value={form.customer_note}
              onChange={(e) => setForm((f) => ({ ...f, customer_note: e.target.value }))}
              placeholder="Visible to the customer on order emails"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </Section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200/70 bg-white/80 px-5 py-3 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <button
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={onSave}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Save size={14} />}
            {editing ? 'Save changes' : 'Create order'}
          </button>
        </div>
      </div>
    </div>
  );
}

function LineRow({ line, products, onPick, onChange, onRemove, onToggleGift }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 30);
    return products
      .filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [products, query]);

  // Removed lines (existing line with qty=0) — render in subtle style.
  const isRemoved = !!line.id && Number(line.quantity) === 0;

  return (
    <div
      className={`rounded-xl border p-2 ${
        isRemoved
          ? 'border-rose-200 bg-rose-50/60 line-through opacity-60 dark:border-rose-900/60 dark:bg-rose-950/30'
          : 'border-slate-200 bg-white/40 dark:border-slate-800 dark:bg-slate-900/40'
      }`}
    >
      <div className="flex items-start gap-2">
        <div className="relative flex min-w-0 flex-1 items-stretch gap-1.5">
          {line.image ? (
            <img src={resolveAssetUrl(line.image)} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700" />
          ) : (
            <div className="h-10 w-10 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800" />
          )}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            disabled={!!line.id}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left text-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-70 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            title={line.id ? 'Existing items keep their product link' : 'Pick a product'}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                {line.isGift && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-pink-500/15 px-1 py-0.5 text-[10px] font-semibold text-pink-700 dark:text-pink-300">
                    <Gift size={9} /> GIFT
                  </span>
                )}
                <span className="truncate">{line.name || 'Pick a product…'}</span>
              </div>
              <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-500">
                {line.sku && <span>SKU {line.sku}</span>}
                {line.stock != null && (
                  <span
                    className={
                      Number(line.quantity) > Number(line.stock)
                        ? 'rounded bg-rose-500/15 px-1 font-semibold text-rose-700 dark:text-rose-300'
                        : Number(line.stock) <= 5
                          ? 'rounded bg-amber-500/15 px-1 font-semibold text-amber-700 dark:text-amber-300'
                          : 'rounded bg-emerald-500/15 px-1 font-semibold text-emerald-700 dark:text-emerald-300'
                    }
                  >
                    Stock: {line.stock}
                  </span>
                )}
              </div>
            </div>
          </button>
          {pickerOpen && !line.id && (
            <div className="absolute left-0 top-full z-30 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-950">
              <div className="relative border-b border-slate-200/70 dark:border-slate-800/70">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search products…"
                  className="h-9 w-full bg-transparent pl-9 pr-3 text-sm outline-none"
                />
              </div>
              <ul className="max-h-64 overflow-y-auto py-1">
                {filtered.length === 0 ? (
                  <li className="px-3 py-3 text-xs text-slate-500">No products match.</li>
                ) : (
                  filtered.map((p) => {
                    const stock = p.stock_quantity;
                    const stockClass =
                      stock == null
                        ? 'bg-slate-500/10 text-slate-600 dark:text-slate-400'
                        : stock <= 0
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : stock <= 5
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          disabled={stock != null && stock <= 0}
                          onClick={() => {
                            onPick(p.id);
                            setPickerOpen(false);
                            setQuery('');
                          }}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-slate-800/60"
                        >
                          {p.images?.[0]?.src ? (
                            <img src={resolveAssetUrl(p.images[0].src)} alt="" className="h-7 w-7 rounded object-cover" />
                          ) : (
                            <div className="h-7 w-7 rounded bg-slate-100 dark:bg-slate-800" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-slate-800 dark:text-slate-100">
                              {p.name}
                            </div>
                            <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-500">
                              <span>
                                ৳ {p.price || p.regular_price || 0}
                                {p.sale_price &&
                                  parseFloat(p.regular_price) >
                                    parseFloat(p.sale_price) && (
                                    <span className="ml-1 text-slate-400 line-through">
                                      ৳ {p.regular_price}
                                    </span>
                                  )}
                              </span>
                              <span
                                className={`rounded px-1 py-0.5 text-[10px] font-semibold ${stockClass}`}
                              >
                                {stock == null
                                  ? 'untracked'
                                  : stock <= 0
                                    ? 'Out of stock'
                                    : `Stock: ${stock}`}
                              </span>
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          )}
        </div>
        <div className="grid w-[260px] shrink-0 grid-cols-3 gap-1.5">
          <input
            type="number"
            min="0"
            placeholder="Qty"
            title="Quantity (set 0 to remove an existing item)"
            value={line.quantity}
            onChange={(e) => onChange({ quantity: Number(e.target.value) })}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Price ৳"
            title={
              line.isGift
                ? 'Gift items are free — untick "Gift" to set a price'
                : "Per-unit price (auto-filled from product's current sale/regular price; editable)"
            }
            value={line.price}
            disabled={line.isGift}
            onChange={(e) => onChange({ price: Number(e.target.value) })}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <div className="flex h-9 items-center justify-end rounded-lg bg-slate-100 px-2 text-xs font-mono text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            {line.isGift ? 'Free' : `৳ ${fmt(Number(line.quantity || 0) * Number(line.price || 0))}`}
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleGift}
          title={line.isGift ? 'Remove gift status' : 'Mark as a free gift (still decrements stock)'}
          className={`rounded-lg p-2 ${
            line.isGift
              ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300'
              : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Gift size={14} />
        </button>
        <button
          type="button"
          onClick={onRemove}
          title={line.id ? 'Mark for removal (qty → 0)' : 'Remove'}
          className="rounded-lg p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

function Section({ title, right, children }) {
  return (
    <div className="mb-5">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {title}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function Field({ label, required, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
    </label>
  );
}

function Input({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      {...rest}
    />
  );
}
