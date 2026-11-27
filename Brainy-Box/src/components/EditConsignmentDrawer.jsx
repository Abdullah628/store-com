import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Save,
  Calculator,
  AlertTriangle,
} from 'lucide-react';
import {
  fetchPathaoCities,
  fetchPathaoZones,
  fetchPathaoAreas,
  updateMerchantOrder,
  calcMerchantPrice,
} from '../api/client.js';
import SearchableSelect from './SearchableSelect.jsx';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n ?? 0);

// Mirrors the fields the Pathao merchant-panel edit form exposes.
// `consignment` should be the full /api/v1/orders/:id payload.
export default function EditConsignmentDrawer({ consignment, onClose, onSaved }) {
  const toast = useToast();

  const updateStatus = consignment?.contact_collectable_amount_update_status;
  const canUpdate = updateStatus?.can_update !== false;
  const canUpdateAmount = updateStatus?.can_update_amount_to_collect !== false;

  const [form, setForm] = useState(() => ({
    recipient_name: consignment?.recipient_name || '',
    recipient_phone: consignment?.recipient_phone || '',
    recipient_secondary_phone: consignment?.recipient_secondary_phone || '',
    recipient_address: consignment?.recipient_address || '',
    recipient_city: consignment?.customer_city_id || '',
    recipient_zone: consignment?.customer_zone_id || '',
    recipient_area: consignment?.customer_area_id || '',
    delivery_type: consignment?.delivery_type || 48,
    item_type: consignment?.item_type_id || 2,
    item_quantity: consignment?.item_quantity || 1,
    item_weight: consignment?.total_weight || 0.5,
    item_description: consignment?.item_description || '',
    special_instruction: consignment?.delivery_instruction || '',
    amount_to_collect:
      consignment?.cash_on_delivery === 'Yes'
        ? consignment?.order_amount || 0
        : 0,
  }));

  const [cities, setCities] = useState([]);
  const [zones, setZones] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loading, setLoading] = useState({ city: true, zone: false, area: false });
  const [busy, setBusy] = useState(null); // 'save' | 'price'
  const [price, setPrice] = useState(null);

  // Initial load: cities, then zones for the current city, then areas.
  useEffect(() => {
    (async () => {
      try {
        const c = await fetchPathaoCities();
        setCities(c || []);
      } catch (e) {
        toast.error(`Failed to load cities: ${e.message}`);
      } finally {
        setLoading((s) => ({ ...s, city: false }));
      }
      if (form.recipient_city) {
        try {
          setLoading((s) => ({ ...s, zone: true }));
          setZones(await fetchPathaoZones(form.recipient_city));
        } finally {
          setLoading((s) => ({ ...s, zone: false }));
        }
      }
      if (form.recipient_zone) {
        try {
          setLoading((s) => ({ ...s, area: true }));
          setAreas(await fetchPathaoAreas(form.recipient_zone));
        } finally {
          setLoading((s) => ({ ...s, area: false }));
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onCity = async (cityId) => {
    setForm((f) => ({
      ...f,
      recipient_city: cityId,
      recipient_zone: '',
      recipient_area: '',
    }));
    setZones([]);
    setAreas([]);
    setPrice(null);
    if (cityId) {
      setLoading((s) => ({ ...s, zone: true }));
      try {
        setZones(await fetchPathaoZones(cityId));
      } finally {
        setLoading((s) => ({ ...s, zone: false }));
      }
    }
  };
  const onZone = async (zoneId) => {
    setForm((f) => ({ ...f, recipient_zone: zoneId, recipient_area: '' }));
    setAreas([]);
    setPrice(null);
    if (zoneId) {
      setLoading((s) => ({ ...s, area: true }));
      try {
        setAreas(await fetchPathaoAreas(zoneId));
      } finally {
        setLoading((s) => ({ ...s, area: false }));
      }
    }
  };

  const onPrice = async () => {
    if (!form.recipient_city || !form.recipient_zone) {
      toast.error('Pick city + zone first');
      return;
    }
    setBusy('price');
    try {
      const p = await calcMerchantPrice({
        store_id: consignment.store_id,
        item_type: Number(form.item_type),
        delivery_type: Number(form.delivery_type),
        item_weight: form.item_weight,
        recipient_city: Number(form.recipient_city),
        recipient_zone: Number(form.recipient_zone),
        is_point_delivery: false,
      });
      setPrice(p);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const onSave = async () => {
    if (!canUpdate) return;
    if (!form.recipient_name.trim() || !form.recipient_phone.trim()) {
      toast.error('Name and phone are required');
      return;
    }
    if (!form.recipient_city || !form.recipient_zone) {
      toast.error('Pick city + zone');
      return;
    }
    setBusy('save');
    try {
      await updateMerchantOrder(consignment.order_consignment_id, {
        store_id: consignment.store_id,
        merchant_order_id: consignment.merchant_order_id,
        recipient_name: form.recipient_name.trim(),
        recipient_phone: form.recipient_phone.trim(),
        recipient_secondary_phone:
          form.recipient_secondary_phone?.trim() || null,
        recipient_address: form.recipient_address.trim(),
        recipient_city: Number(form.recipient_city),
        recipient_zone: Number(form.recipient_zone),
        recipient_area: form.recipient_area ? Number(form.recipient_area) : null,
        delivery_type: Number(form.delivery_type),
        item_type: Number(form.item_type),
        item_quantity: Number(form.item_quantity) || 1,
        item_weight: String(form.item_weight),
        item_description: form.item_description || '',
        special_instruction: form.special_instruction || '',
        amount_to_collect: Number(form.amount_to_collect) || 0,
      });
      toast.success('Consignment updated');
      onSaved?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message, {
        title: 'Update failed',
      });
    } finally {
      setBusy(null);
    }
  };

  const updateFlags = useMemo(() => {
    const flags = [];
    if (updateStatus?.phone_updated) flags.push('phone already changed once');
    if (updateStatus?.address_updated) flags.push('address already changed once');
    if (updateStatus?.amount_to_collect_updated)
      flags.push('amount already changed once');
    return flags;
  }, [updateStatus]);

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative ml-auto flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div className="min-w-0">
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              Edit {consignment.order_consignment_id}
            </div>
            <div className="text-xs text-slate-500">
              {consignment.recipient_name} · {consignment.order_status}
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
          {!canUpdate && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50/80 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>
                Pathao no longer accepts edits for this consignment (status:{' '}
                <strong>{consignment.order_status}</strong>). The fields below
                are read-only.
              </span>
            </div>
          )}
          {updateFlags.length > 0 && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>
                Pathao only allows one edit per field per consignment:{' '}
                {updateFlags.join(', ')}.
              </span>
            </div>
          )}

          <Section title="Recipient">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Name" required>
                <Input
                  disabled={!canUpdate}
                  value={form.recipient_name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, recipient_name: e.target.value }))
                  }
                />
              </Field>
              <Field label="Phone" required>
                <Input
                  disabled={!canUpdate || updateStatus?.phone_updated}
                  value={form.recipient_phone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, recipient_phone: e.target.value }))
                  }
                />
              </Field>
              <Field label="Secondary phone">
                <Input
                  disabled={!canUpdate}
                  value={form.recipient_secondary_phone || ''}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      recipient_secondary_phone: e.target.value,
                    }))
                  }
                  placeholder="optional"
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="Address" required>
                <textarea
                  disabled={!canUpdate || updateStatus?.address_updated}
                  rows={2}
                  value={form.recipient_address}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      recipient_address: e.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </Field>
            </div>
          </Section>

          <Section title="Delivery location">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  City
                </label>
                <SearchableSelect
                  options={cities.map((c) => ({
                    value: c.city_id,
                    label: c.city_name,
                  }))}
                  value={form.recipient_city}
                  onChange={onCity}
                  disabled={!canUpdate || loading.city}
                  placeholder={
                    loading.city ? 'Loading cities…' : 'Search cities…'
                  }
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
                  value={form.recipient_zone}
                  onChange={onZone}
                  disabled={!canUpdate || !zones.length}
                  placeholder={
                    loading.zone
                      ? 'Loading zones…'
                      : zones.length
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
                  value={form.recipient_area}
                  onChange={(v) =>
                    setForm((f) => ({ ...f, recipient_area: v }))
                  }
                  disabled={!canUpdate || !areas.length}
                  placeholder={
                    loading.area
                      ? 'Loading areas…'
                      : areas.length
                        ? `Search ${areas.length} areas…`
                        : 'Pick a zone first'
                  }
                />
              </div>
            </div>
          </Section>

          <Section title="Parcel">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Item type">
                <select
                  disabled={!canUpdate}
                  value={form.item_type}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, item_type: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value={2}>Parcel</option>
                  <option value={1}>Document</option>
                </select>
              </Field>
              <Field label="Delivery type">
                <select
                  disabled={!canUpdate}
                  value={form.delivery_type}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, delivery_type: e.target.value }))
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value={48}>Normal (48h)</option>
                  <option value={12}>On-demand (12h)</option>
                </select>
              </Field>
              <Field label="Weight (kg)">
                <Input
                  disabled={!canUpdate}
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="10"
                  value={form.item_weight}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, item_weight: e.target.value }))
                  }
                />
              </Field>
              <Field label="Quantity">
                <Input
                  disabled={!canUpdate}
                  type="number"
                  min="1"
                  value={form.item_quantity}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, item_quantity: e.target.value }))
                  }
                />
              </Field>
              <Field
                label="Amount to collect (৳)"
                hint={
                  canUpdateAmount
                    ? null
                    : 'Pathao no longer allows changing the COD amount.'
                }
              >
                <Input
                  disabled={!canUpdate || !canUpdateAmount}
                  type="number"
                  min="0"
                  value={form.amount_to_collect}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      amount_to_collect: e.target.value,
                    }))
                  }
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="Item description">
                <Input
                  disabled={!canUpdate}
                  value={form.item_description}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      item_description: e.target.value,
                    }))
                  }
                />
              </Field>
            </div>
            <div className="mt-3">
              <Field label="Special instructions">
                <Input
                  disabled={!canUpdate}
                  value={form.special_instruction}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      special_instruction: e.target.value,
                    }))
                  }
                  placeholder="e.g. Deliver before 5 PM"
                />
              </Field>
            </div>
          </Section>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPrice}
              disabled={busy === 'price' || !canUpdate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {busy === 'price' ? <Spinner size={13} /> : <Calculator size={13} />}
              Re-estimate price
            </button>
            {price && (
              <span className="text-xs text-slate-600 dark:text-slate-400">
                ≈ ৳ {fmt(price.final_price ?? price.price)}
                {price.cod_percentage > 0 && (
                  <span className="ml-1 text-slate-500">
                    + {(price.cod_percentage * 100).toFixed(1)}% COD
                  </span>
                )}
              </span>
            )}
          </div>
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
            disabled={busy === 'save' || !canUpdate}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy === 'save' ? <Spinner size={14} /> : <Save size={14} />}
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div className="mb-5">
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {title}
      </div>
      {children}
    </div>
  );
}

function Field({ label, required, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
      {hint && (
        <span className="text-[10px] font-normal text-slate-500">{hint}</span>
      )}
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
