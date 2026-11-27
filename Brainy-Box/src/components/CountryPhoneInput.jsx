import { useMemo } from 'react';
import clsx from 'clsx';

// Same set of dial codes the backend's utils/phone.js carries — keep in
// sync so client-side display matches what the server stores.
export const COUNTRY_DIAL_CODES = [
  { iso: 'BD', name: 'Bangladesh', dial: '880', flag: '🇧🇩' },
  { iso: 'IN', name: 'India', dial: '91', flag: '🇮🇳' },
  { iso: 'PK', name: 'Pakistan', dial: '92', flag: '🇵🇰' },
  { iso: 'LK', name: 'Sri Lanka', dial: '94', flag: '🇱🇰' },
  { iso: 'NP', name: 'Nepal', dial: '977', flag: '🇳🇵' },
  { iso: 'BT', name: 'Bhutan', dial: '975', flag: '🇧🇹' },
  { iso: 'MM', name: 'Myanmar', dial: '95', flag: '🇲🇲' },
  { iso: 'MY', name: 'Malaysia', dial: '60', flag: '🇲🇾' },
  { iso: 'SG', name: 'Singapore', dial: '65', flag: '🇸🇬' },
  { iso: 'AE', name: 'UAE', dial: '971', flag: '🇦🇪' },
  { iso: 'SA', name: 'Saudi Arabia', dial: '966', flag: '🇸🇦' },
  { iso: 'QA', name: 'Qatar', dial: '974', flag: '🇶🇦' },
  { iso: 'KW', name: 'Kuwait', dial: '965', flag: '🇰🇼' },
  { iso: 'OM', name: 'Oman', dial: '968', flag: '🇴🇲' },
  { iso: 'BH', name: 'Bahrain', dial: '973', flag: '🇧🇭' },
  { iso: 'US', name: 'United States', dial: '1', flag: '🇺🇸' },
  { iso: 'CA', name: 'Canada', dial: '1', flag: '🇨🇦' },
  { iso: 'GB', name: 'United Kingdom', dial: '44', flag: '🇬🇧' },
  { iso: 'AU', name: 'Australia', dial: '61', flag: '🇦🇺' },
];

export const DEFAULT_COUNTRY_ISO = 'BD';

/**
 * Country picker + national-number input combo. Produces a single E.164
 * string via `onChange(combined)` while also reporting the chosen
 * country via `onCountryChange(iso)` for callers that want to persist
 * the user's last choice.
 *
 *   <CountryPhoneInput
 *     country="BD"
 *     number="1712345678"
 *     onCountryChange={setCountry}
 *     onNumberChange={setNumber}
 *   />
 *
 * The parent reads the combined E.164 via combineE164(country, number)
 * when it needs to send.
 */
export default function CountryPhoneInput({
  country = DEFAULT_COUNTRY_ISO,
  number = '',
  onCountryChange,
  onNumberChange,
  placeholder,
  className,
  disabled = false,
}) {
  const current =
    COUNTRY_DIAL_CODES.find((c) => c.iso === country) ||
    COUNTRY_DIAL_CODES.find((c) => c.iso === DEFAULT_COUNTRY_ISO);

  return (
    <div
      className={clsx(
        'flex items-stretch gap-0 overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900',
        disabled && 'opacity-60',
        className,
      )}
    >
      <select
        value={current.iso}
        onChange={(e) => onCountryChange?.(e.target.value)}
        disabled={disabled}
        title={`${current.name} · +${current.dial}`}
        className="border-r border-slate-200 bg-slate-50/60 px-2 text-sm focus:outline-none dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-200"
      >
        {COUNTRY_DIAL_CODES.map((c) => (
          <option key={c.iso} value={c.iso}>
            {c.flag} {c.iso} (+{c.dial})
          </option>
        ))}
      </select>
      <span className="flex shrink-0 items-center px-2 font-mono text-sm text-slate-600 dark:text-slate-300">
        +{current.dial}
      </span>
      <input
        type="tel"
        inputMode="numeric"
        value={number}
        onChange={(e) =>
          // Strip everything that isn't a digit, plus leading 0s — the
          // backend will re-normalise but cleaning here saves a confused
          // operator from typing "0" thinking it's required.
          onNumberChange?.(e.target.value.replace(/\D+/g, '').replace(/^0+/, ''))
        }
        placeholder={placeholder || 'national number'}
        disabled={disabled}
        className="h-9 w-full bg-transparent px-2 text-sm focus:outline-none dark:text-slate-100"
      />
    </div>
  );
}

/**
 * Combines a chosen country ISO with a national number into E.164. Same
 * rules as the backend's normaliseE164: strip non-digits, drop leading
 * 0, prepend +<dial>.
 */
export function combineE164(country, number) {
  const c =
    COUNTRY_DIAL_CODES.find((x) => x.iso === country) ||
    COUNTRY_DIAL_CODES.find((x) => x.iso === DEFAULT_COUNTRY_ISO);
  const digits = String(number || '')
    .replace(/\D+/g, '')
    .replace(/^0+/, '');
  if (!digits) return '';
  // Already includes the country code (e.g. user pasted "+8801712...")
  if (digits.startsWith(c.dial) && digits.length > c.dial.length) {
    return `+${digits}`;
  }
  return `+${c.dial}${digits}`;
}

/**
 * Split an existing E.164 string back into { country, number } so the
 * input can show the operator's previously-saved value. Falls back to
 * BD + the digit tail when the prefix doesn't match a known country.
 */
export function splitE164(e164) {
  if (!e164) return { country: DEFAULT_COUNTRY_ISO, number: '' };
  const digits = String(e164).replace(/^\+/, '').replace(/\D+/g, '');
  // Try longest-prefix match so +971 wins over +9 etc.
  const byLength = [...COUNTRY_DIAL_CODES].sort(
    (a, b) => b.dial.length - a.dial.length,
  );
  for (const c of byLength) {
    if (digits.startsWith(c.dial)) {
      return { country: c.iso, number: digits.slice(c.dial.length) };
    }
  }
  return { country: DEFAULT_COUNTRY_ISO, number: digits };
}
