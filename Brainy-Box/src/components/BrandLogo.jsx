import { useState } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTheme } from '../hooks/useTheme.js';
import { resolveAssetUrl } from '../api/client.js';

// Storix wordmark — used as a text fallback if /storix.png fails to load.
// In practice the local PNG is always present, so this is rarely seen.
const COLORS = [
  '#1aa3a0', // s
  '#f59e3b', // t
  '#1aa3a0', // o
  '#7bbf3a', // r
  '#f59e3b', // i
  '#1aa3a0', // x
];
const LETTERS = ['s', 't', 'o', 'r', 'i', 'x'];

const HEIGHTS = {
  sm: 'h-6',
  md: 'h-8',
  lg: 'h-12',
  xl: 'h-16',
};

const TEXT_SIZES = {
  sm: 'text-xl',
  md: 'text-2xl',
  lg: 'text-4xl',
  xl: 'text-5xl',
};

// Master/software brand logos — both live in /public.
//   storix.png    — light-theme variant
//   logoblack.png — dark-theme variant (per user spec)
// Per-tenant logos (company.logoUrl) take precedence when a company is
// active; these are the fallback used by the master admin sidebar and any
// place not scoped to a specific tenant.
const DEFAULT_LOGO_LIGHT = '/storix.png';
const DEFAULT_LOGO_DARK = '/logoblack.png';

export default function BrandLogo({ size = 'md', src, theme }) {
  const { company } = useAuth() || {};
  const { isDark } = useTheme();
  const [errored, setErrored] = useState(false);

  // Master-logo theme picker. Callers can force a variant with `theme="light"`
  // (e.g. the login page renders the logo inside a white card on top of a
  // dark hero, so it should always pull the light-bg variant regardless of
  // the site theme). Tenant logos and explicit `src` props bypass this.
  const forcedDark = theme === 'dark';
  const forcedLight = theme === 'light';
  const useDark = forcedDark || (!forcedLight && isDark);
  const defaultLogo = useDark ? DEFAULT_LOGO_DARK : DEFAULT_LOGO_LIGHT;

  // Precedence: explicit `src` prop → active company's uploaded logo → Storix master logo.
  const resolved = src
    ? src
    : company?.logoUrl
      ? resolveAssetUrl(company.logoUrl)
      : defaultLogo;
  const altText = company?.name || 'Storix';

  if (!errored && resolved) {
    return (
      <img
        src={resolved}
        alt={altText}
        className={`${HEIGHTS[size]} w-auto`}
        onError={() => setErrored(true)}
      />
    );
  }

  // Fallback: styled colored text
  return (
    <span
      className={`inline-flex items-baseline font-extrabold tracking-tight ${TEXT_SIZES[size]}`}
      style={{ fontFamily: 'Inter, system-ui, sans-serif' }}
    >
      {LETTERS.map((l, i) => (
        <span key={i} style={{ color: COLORS[i] }}>
          {l}
        </span>
      ))}
    </span>
  );
}
