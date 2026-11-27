import { useEffect, useState } from 'react';
import {
  PRESETS,
  TOKEN_KEYS,
  resolveTokens,
  resolveDesign,
  applyTokensToDocument,
  applyDesignToDocument,
} from '../theme/presets.js';
import {
  COMPONENT_DESIGNS,
  DEFAULT_COMPONENT_DESIGNS,
  PRESET_COMPONENT_DESIGNS,
  applyComponentDesignsToDocument,
} from '../theme/componentDesigns.js';

const STORAGE_THEME = 'brainybox-theme';
const STORAGE_PRESET = 'brainybox-preset';
const STORAGE_OVERRIDES = 'brainybox-token-overrides';
const STORAGE_TOAST_POS = 'brainybox-toast-position';
const STORAGE_COMPONENT_DESIGNS = 'brainybox-component-designs';

// Build the default component-design map for a given preset. Falls back
// to the global defaults for any component the preset doesn't declare.
function componentDesignsForPreset(presetId) {
  return {
    ...DEFAULT_COMPONENT_DESIGNS,
    ...(PRESET_COMPONENT_DESIGNS[presetId] || {}),
  };
}

export const TOAST_POSITIONS = [
  { id: 'top-right',    name: 'Top right' },
  { id: 'top-left',     name: 'Top left' },
  { id: 'top-center',   name: 'Top center' },
  { id: 'bottom-right', name: 'Bottom right' },
  { id: 'bottom-left',  name: 'Bottom left' },
];

const DEFAULT_PRESET_ID = PRESETS[0].id;
const DEFAULT_TOAST_POSITION = 'top-center';

// Re-export so callers don't need a second import.
export { PRESETS };

// ─── Shared store (singleton) ─────────────────────────────────────────────
function readInitial() {
  if (typeof window === 'undefined') {
    return {
      theme: 'dark',
      presetId: DEFAULT_PRESET_ID,
      overrides: { light: {}, dark: {} },
      componentDesigns: componentDesignsForPreset(DEFAULT_PRESET_ID),
      toastPosition: DEFAULT_TOAST_POSITION,
    };
  }
  // Theme mode
  let theme = localStorage.getItem(STORAGE_THEME);
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  // Preset id
  let presetId = localStorage.getItem(STORAGE_PRESET);
  if (!PRESETS.some((p) => p.id === presetId)) presetId = DEFAULT_PRESET_ID;
  // Overrides (free-form per-key, per-mode)
  let overrides = { light: {}, dark: {} };
  try {
    const raw = localStorage.getItem(STORAGE_OVERRIDES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        // Filter out unknown keys / non-hex values so a stale storage entry
        // can't break the layout.
        const sanitize = (obj) => {
          const out = {};
          if (!obj || typeof obj !== 'object') return out;
          for (const [k, v] of Object.entries(obj)) {
            if (
              TOKEN_KEYS.includes(k) &&
              typeof v === 'string' &&
              /^#[0-9a-fA-F]{6}$/.test(v)
            ) {
              out[k] = v;
            }
          }
          return out;
        };
        overrides = {
          light: sanitize(parsed.light),
          dark: sanitize(parsed.dark),
        };
      }
    }
  } catch {
    /* ignore corrupt storage */
  }
  // Toast position
  const tp = localStorage.getItem(STORAGE_TOAST_POS);
  const toastPosition = TOAST_POSITIONS.some((p) => p.id === tp)
    ? tp
    : DEFAULT_TOAST_POSITION;
  // Per-component design picks (e.g. sidebar = 'glass', button = 'pill').
  // Falls back to the preset's recommended combo if the stored map is
  // missing keys or has unknown design ids.
  let componentDesigns = componentDesignsForPreset(presetId);
  try {
    const raw = localStorage.getItem(STORAGE_COMPONENT_DESIGNS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const merged = { ...componentDesigns };
        for (const [comp, id] of Object.entries(parsed)) {
          if (
            COMPONENT_DESIGNS[comp] &&
            COMPONENT_DESIGNS[comp].some((d) => d.id === id)
          ) {
            merged[comp] = id;
          }
        }
        componentDesigns = merged;
      }
    }
  } catch {
    /* ignore */
  }
  return { theme, presetId, overrides, componentDesigns, toastPosition };
}

let store = readInitial();
const subscribers = new Set();
function notify() {
  for (const cb of subscribers) cb(store);
}

function applyAll() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (store.theme === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
  const tokens = resolveTokens(store.presetId, store.theme, store.overrides);
  applyTokensToDocument(tokens);
  applyDesignToDocument(resolveDesign(store.presetId));
  applyComponentDesignsToDocument(store.componentDesigns);
}

if (typeof window !== 'undefined') applyAll();

function persist() {
  try {
    localStorage.setItem(STORAGE_THEME, store.theme);
    localStorage.setItem(STORAGE_PRESET, store.presetId);
    localStorage.setItem(STORAGE_OVERRIDES, JSON.stringify(store.overrides));
    localStorage.setItem(STORAGE_TOAST_POS, store.toastPosition);
    localStorage.setItem(
      STORAGE_COMPONENT_DESIGNS,
      JSON.stringify(store.componentDesigns),
    );
  } catch {
    /* localStorage quota / disabled — non-fatal */
  }
}

function update(patch) {
  store = { ...store, ...patch };
  persist();
  applyAll();
  notify();
}

// Public actions
function setTheme(theme) {
  update({ theme });
}
function applyPreset(presetId) {
  // Switching presets clears the per-key overrides for that mode so the
  // new preset can be seen as designed. Other-mode overrides stay (users
  // often only customise one mode at a time). Component-design picks are
  // also replaced with the preset's recommended combo.
  update({
    presetId,
    overrides: { ...store.overrides, [store.theme]: {} },
    componentDesigns: componentDesignsForPreset(presetId),
  });
}
function setComponentDesign(component, designId) {
  if (!COMPONENT_DESIGNS[component]) return;
  if (!COMPONENT_DESIGNS[component].some((d) => d.id === designId)) return;
  update({
    componentDesigns: { ...store.componentDesigns, [component]: designId },
  });
}
function resetComponentDesigns() {
  update({ componentDesigns: componentDesignsForPreset(store.presetId) });
}
function setOverride(key, value) {
  if (!TOKEN_KEYS.includes(key)) return;
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return;
  const mode = store.theme;
  update({
    overrides: {
      ...store.overrides,
      [mode]: { ...(store.overrides[mode] || {}), [key]: value },
    },
  });
}
function clearOverrides(scope = 'current-mode') {
  if (scope === 'all') {
    // Full reset — wipe all per-key colour overrides, ALL per-component
    // design picks, AND restore the default preset so the app returns to
    // a clean factory state.
    update({
      presetId: DEFAULT_PRESET_ID,
      overrides: { light: {}, dark: {} },
      componentDesigns: componentDesignsForPreset(DEFAULT_PRESET_ID),
    });
  } else {
    update({
      overrides: { ...store.overrides, [store.theme]: {} },
    });
  }
}
function clearSectionOverrides(sectionKeys) {
  const mode = store.theme;
  const next = { ...(store.overrides[mode] || {}) };
  for (const k of sectionKeys) delete next[k];
  update({
    overrides: { ...store.overrides, [mode]: next },
  });
}
function setToastPosition(toastPosition) {
  update({ toastPosition });
}

// Replace the whole appearance from a server payload (e.g. the company's
// saved appearance on switch-in). Unknown keys are ignored; missing keys
// fall back to current store values so partial payloads still work.
function hydrate(appearance) {
  if (!appearance || typeof appearance !== 'object') return;
  const next = { ...store };
  if (appearance.theme === 'light' || appearance.theme === 'dark') {
    next.theme = appearance.theme;
  }
  if (typeof appearance.presetId === 'string') {
    next.presetId = appearance.presetId;
  }
  if (
    appearance.overrides &&
    typeof appearance.overrides === 'object' &&
    typeof appearance.overrides.light === 'object' &&
    typeof appearance.overrides.dark === 'object'
  ) {
    next.overrides = appearance.overrides;
  }
  if (
    appearance.componentDesigns &&
    typeof appearance.componentDesigns === 'object'
  ) {
    next.componentDesigns = {
      ...componentDesignsForPreset(next.presetId),
      ...appearance.componentDesigns,
    };
  } else {
    // Preset changed but no component-design map supplied — fall back to
    // the preset's recommended combo so the look still feels coherent.
    next.componentDesigns = componentDesignsForPreset(next.presetId);
  }
  if (typeof appearance.toastPosition === 'string') {
    next.toastPosition = appearance.toastPosition;
  }
  store = next;
  persist();
  applyAll();
  notify();
}

// ─── Hook ─────────────────────────────────────────────────────────────────
export function useTheme() {
  const [state, setState] = useState(store);
  useEffect(() => {
    subscribers.add(setState);
    return () => subscribers.delete(setState);
  }, []);

  const { theme, presetId, overrides, componentDesigns, toastPosition } = state;
  const tokens = resolveTokens(presetId, theme, overrides);
  return {
    // Mode
    theme,
    isDark: theme === 'dark',
    toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    set: setTheme,
    // Presets + overrides
    presetId,
    overrides,
    tokens,
    overridesForMode: overrides[theme] || {},
    applyPreset,
    setOverride,
    clearSectionOverrides,
    clearOverrides,
    // Component designs
    componentDesigns,
    setComponentDesign,
    resetComponentDesigns,
    // Toast
    toastPosition,
    setToastPosition,
    // Hydrate from a backend payload (used by AppearanceCompanySync)
    hydrate,
  };
}
