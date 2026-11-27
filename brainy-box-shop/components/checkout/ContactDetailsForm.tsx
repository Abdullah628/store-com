'use client';

import { useId } from 'react';
import { useUiT } from '@/lib/useLang';
import { BD_DISTRICTS } from '@/lib/shipping';
import { calendarDateToDMY } from '@/lib/format';
import SearchableSelect from '@/components/shared/SearchableSelect';
import type { FieldErrors } from './CheckoutPageBody';

/**
 * Simplified checkout form. We ask only for what we actually need to
 * ship an order in Bangladesh:
 *   · Full name, Phone (always +880), Email (optional)
 *   · A single Full Address field + City/Area
 *   · Order note (optional)
 * Baby info (name / gender / DOB) sits LAST in its own collapsible card —
 * it's a nice-to-have for age-appropriate curation, not shipping data, so
 * it starts collapsed and expands with a playful animation on tap.
 *
 * Validation is inline (per-field messages passed in via `errors`) — never
 * the browser's native required-field bubble. All labels/placeholders
 * translate with the active language.
 */
export interface CheckoutFormState {
  fullName: string;
  phoneNumber: string;
  email: string;
  address: string;
  cityArea: string;
  orderNote: string;
  babyName: string;
  babyGender: '' | 'boy' | 'girl' | 'other';
  babyDob: string;
}

export const EMPTY_FORM: CheckoutFormState = {
  fullName: '',
  phoneNumber: '',
  email: '',
  address: '',
  cityArea: '',
  orderNote: '',
  babyName: '',
  babyGender: '',
  babyDob: '',
};

export default function ContactDetailsForm({
  value,
  onChange,
  errors = {},
  shippingTitle,
  babyTitle,
  babyHint,
}: {
  value: CheckoutFormState;
  onChange: (next: CheckoutFormState) => void;
  errors?: FieldErrors;
  /** Merchant-editable copy (from the portal Checkout editor). */
  shippingTitle?: string;
  babyTitle?: string;
  babyHint?: string;
}) {
  const t = useUiT();

  function set<K extends keyof CheckoutFormState>(
    key: K,
    v: CheckoutFormState[K],
  ) {
    onChange({ ...value, [key]: v });
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ── Shipping details ───────────────────────────────────────── */}
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-ink-900 sm:text-xl">
          {shippingTitle || t('shippingDetails')}
        </h2>

        {/* Row 1 — Full name + Phone, 50/50 on every screen. min-w-0 so the
            columns shrink to fit instead of overflowing on narrow phones. */}
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <Field label={t('fullName')} required error={errors.fullName}>
            <PillInput
              name="fullName"
              value={value.fullName}
              onChange={(v) => set('fullName', v)}
              placeholder={t('fullNamePh')}
              autoComplete="name"
              invalid={!!errors.fullName}
            />
          </Field>
          <Field label={t('phone')} required error={errors.phoneNumber}>
            <PillInput
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              name="phoneNumber"
              value={value.phoneNumber}
              onChange={(v) => set('phoneNumber', v)}
              placeholder={t('phonePh')}
              invalid={!!errors.phoneNumber}
            />
          </Field>
        </div>

        {/* Row 2 — Email + City / District (dropdown), 50/50. */}
        <div className="grid grid-cols-2 gap-3 [&>*]:min-w-0">
          <Field label={t('emailOptional')} error={errors.email}>
            <PillInput
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              name="email"
              value={value.email}
              onChange={(v) => set('email', v)}
              placeholder={t('emailPh')}
              invalid={!!errors.email}
            />
          </Field>
          <Field label={t('cityArea')} required error={errors.cityArea}>
            <SearchableSelect
              name="cityArea"
              value={value.cityArea}
              onChange={(v) => set('cityArea', v)}
              options={BD_DISTRICTS}
              placeholder={t('selectDistrict')}
              searchPlaceholder={t('searchDistrict')}
              emptyText={t('noDistrictMatch')}
              invalid={!!errors.cityArea}
            />
          </Field>
        </div>

        <Field label={t('fullAddress')} required error={errors.address}>
          <textarea
            name="address"
            value={value.address}
            onChange={(e) => set('address', e.target.value)}
            rows={2}
            placeholder={t('fullAddressPh')}
            autoComplete="street-address"
            aria-invalid={!!errors.address}
            className={`w-full rounded-3xl border bg-white px-3.5 py-2.5 text-base placeholder:text-ink-500 focus:outline-none sm:text-[13px] ${
              errors.address
                ? 'border-rose-400 focus:border-rose-400'
                : 'border-ink-200 focus:border-ink-400'
            }`}
          />
        </Field>

        <Field label={t('orderNote')}>
          <textarea
            name="orderNote"
            value={value.orderNote}
            onChange={(e) => set('orderNote', e.target.value)}
            rows={2}
            placeholder={t('orderNotePh')}
            className="w-full rounded-3xl border border-ink-200 bg-white px-3.5 py-2.5 text-base placeholder:text-ink-500 focus:border-ink-400 focus:outline-none sm:text-[13px]"
          />
        </Field>
      </div>

      {/* ── Baby info — collapsible, playful card ───────────────────── */}
      <BabyInfoCard value={value} set={set} title={babyTitle} hint={babyHint} />
    </div>
  );
}

/* ─────────────── Baby info collapsible card ─────────────── */

function BabyInfoCard({
  value,
  set,
  title,
  hint,
}: {
  value: CheckoutFormState;
  set: <K extends keyof CheckoutFormState>(k: K, v: CheckoutFormState[K]) => void;
  title?: string;
  hint?: string;
}) {
  const t = useUiT();
  const babyNameId = useId();
  const babyGenderId = useId();
  const babyDobId = useId();

  const babyInput =
    'h-9 w-full rounded-full border border-amber-200 bg-white/80 px-3 text-base placeholder:text-ink-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200 sm:text-[13px]';

  return (
    // Compact gradient-bordered card, open by default. Name / gender /
    // birthday all sit on one row.
    <div className="rounded-card bg-gradient-to-br from-amber-300 via-rose-300 to-sky-300 p-[3px] shadow-sm">
      <div className="relative overflow-hidden rounded-[calc(theme(borderRadius.card)-3px)] bg-gradient-to-br from-amber-50 via-rose-50 to-sky-50 p-3 sm:p-4">
        {/* Header — small, no toggle (always open) */}
        <div className="mb-2.5 flex items-center gap-2">
          <span className="text-lg">👶</span>
          <div className="min-w-0">
            <p className="text-sm font-extrabold leading-tight text-ink-900">
              {title || t('babyInfo')}
            </p>
            <p className="truncate text-[11px] text-ink-600">
              {hint || t('babyInfoHint')}
            </p>
          </div>
        </div>

        {/* Name · Gender · Birthday — one row. min-w-0 so the native date
            input (which has an intrinsic min width) can shrink to its cell. */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 [&>*]:min-w-0">
          <div>
            <label
              htmlFor={babyNameId}
              className="mb-1 block text-[11px] font-semibold text-ink-800"
            >
              {t('babyName')}
            </label>
            <input
              id={babyNameId}
              name="babyName"
              value={value.babyName}
              onChange={(e) => set('babyName', e.target.value)}
              placeholder={t('babyNamePh')}
              autoComplete="off"
              className={babyInput}
            />
          </div>

          <div>
            <label
              htmlFor={babyGenderId}
              className="mb-1 block text-[11px] font-semibold text-ink-800"
            >
              {t('babyGender')}
            </label>
            <select
              id={babyGenderId}
              name="babyGender"
              value={value.babyGender}
              onChange={(e) =>
                set('babyGender', e.target.value as CheckoutFormState['babyGender'])
              }
              className={`${babyInput} ${value.babyGender ? 'text-ink-900' : 'text-ink-400'}`}
            >
              <option value="">{t('selectGender')}</option>
              <option value="boy">👦 {t('boy')}</option>
              <option value="girl">👧 {t('girl')}</option>
              <option value="other">🧒 {t('other')}</option>
            </select>
          </div>

          <div>
            <label
              htmlFor={babyDobId}
              className="mb-1 block text-[11px] font-semibold text-ink-800"
            >
              {t('babyDob')}
            </label>
            <input
              id={babyDobId}
              type="date"
              name="babyDob"
              value={value.babyDob}
              onChange={(e) => set('babyDob', e.target.value)}
              className={`${babyInput} text-ink-700`}
            />
            {value.babyDob ? (
              <p className="mt-1 text-[10px] text-ink-500">
                {calendarDateToDMY(value.babyDob)}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─────────────── primitives ─────────────── */

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1 block truncate text-xs font-medium text-ink-800"
      >
        {label}
        {required && <span className="ml-1 text-rose-500">*</span>}
      </label>
      {children}
      {error && (
        <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-rose-600">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
          </svg>
          {error}
        </p>
      )}
    </div>
  );
}

function PillInput({
  type = 'text',
  className = '',
  inputMode,
  autoComplete,
  autoCapitalize,
  autoCorrect,
  spellCheck,
  invalid,
  ...rest
}: {
  name: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  className?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'numeric';
  autoComplete?: string;
  autoCapitalize?: string;
  autoCorrect?: string;
  spellCheck?: boolean;
  invalid?: boolean;
}) {
  return (
    <input
      type={type}
      name={rest.name}
      value={rest.value}
      onChange={(e) => rest.onChange(e.target.value)}
      placeholder={rest.placeholder}
      inputMode={inputMode}
      autoComplete={autoComplete}
      autoCapitalize={autoCapitalize}
      autoCorrect={autoCorrect}
      spellCheck={spellCheck}
      aria-invalid={invalid}
      // text-base (16px) on the input prevents iOS Safari from
      // auto-zooming when the field is focused — a key mobile fix. Desktop
      // uses a smaller 13px for a more compact form.
      className={`h-10 w-full rounded-full border bg-white px-3.5 text-base placeholder:text-ink-500 focus:outline-none sm:text-[13px] ${
        invalid
          ? 'border-rose-400 focus:border-rose-400'
          : 'border-ink-200 focus:border-ink-400'
      } ${className}`}
    />
  );
}
