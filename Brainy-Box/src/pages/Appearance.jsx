import { useState } from 'react';
import {
  Sun,
  Moon,
  Palette,
  Bell,
  CheckCircle2,
  AlertCircle,
  Info,
  RotateCcw,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import clsx from 'clsx';
import TopBar from '../components/TopBar.jsx';
import { useToast } from '../components/Toast.jsx';
import DesignPreview from '../components/DesignPreview.jsx';
import { useTheme, PRESETS, TOAST_POSITIONS } from '../hooks/useTheme.js';
import { TOKEN_SECTIONS, DESIGN_PROFILES } from '../theme/presets.js';
import { COMPONENT_DESIGNS } from '../theme/componentDesigns.js';

// Maps a TOKEN_SECTIONS section id (used by the Fine-tune pickers) to
// the matching COMPONENT_DESIGNS key. Sections that don't have a design
// library (page, accent) just stay colour-only.
const SECTION_TO_DESIGN_COMPONENT = {
  sidebar: 'sidebar',
  topbar: 'topbar',
  card: 'card',
  modal: 'modal',
  tab: 'tab',
  input: 'input',
  button: 'button',
  table: 'table',
};

export default function Appearance() {
  const {
    theme,
    set: setTheme,
    presetId,
    tokens,
    overridesForMode,
    applyPreset,
    setOverride,
    clearSectionOverrides,
    clearOverrides,
    componentDesigns,
    setComponentDesign,
    toastPosition,
    setToastPosition,
  } = useTheme();
  const toast = useToast();
  const [openSection, setOpenSection] = useState('sidebar');

  const previewToast = (variant) => {
    const messages = {
      success: 'All set — operation completed successfully',
      error: "Couldn't connect to the server",
      info: 'New version available',
    };
    toast[variant](messages[variant]);
  };

  return (
    <div>
      <TopBar
        title="Appearance"
        subtitle="Pick a preset, then fine-tune any section. Changes save instantly."
        right={
          <button
            onClick={() => clearOverrides('all')}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-medium text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
            title="Reset every custom colour in both modes"
          >
            <RotateCcw size={13} /> Reset everything
          </button>
        }
      />

      {/* Mode toggle */}
      <Section title="Theme mode" icon={Sun} description="Light or dark backgrounds. Each mode keeps its own preset + overrides.">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'light', label: 'Light', icon: Sun },
            { id: 'dark', label: 'Dark', icon: Moon },
          ].map((m) => {
            const Icon = m.icon;
            const active = theme === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setTheme(m.id)}
                className={clsx(
                  'inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition',
                  active
                    ? 'accent-border accent-fill-soft accent-text'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                )}
              >
                <Icon size={14} />
                {m.label}
              </button>
            );
          })}
        </div>
      </Section>

      {/* Preset grid */}
      <Section
        title="Themes"
        icon={Palette}
        description={`10 fully-designed themes. Each defines every surface — sidebar, topbar, buttons, tables, modals, inputs — in both light and dark. Currently editing the ${theme} mode.`}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {PRESETS.map((p) => {
            const t = p[theme];
            const d = DESIGN_PROFILES[p.design] || DESIGN_PROFILES.soft;
            const active = p.id === presetId;
            // Scale the design's pixel radii / shadow down to the tiny
            // preview card so each preset's "feel" — corners, shadows,
            // density — comes through visually.
            const scaleRadius = (v) => {
              if (v === '0' || v === '0px') return '0';
              if (v === '9999px') return '9999px';
              // Strings end in 'rem' or 'px'; scale by 0.45 for the mini card.
              const m = /^([0-9.]+)(rem|px)$/.exec(v);
              if (!m) return v;
              return `${parseFloat(m[1]) * 0.45}${m[2]}`;
            };
            const card = scaleRadius(d.radiusCard);
            const btn = scaleRadius(d.radiusButton);
            const inp = scaleRadius(d.radiusInput);
            // Toned-down shadow for the tiny card.
            const tinyShadow =
              d.shadowCard === 'none'
                ? 'none'
                : p.design === 'brutalist'
                  ? '2px 2px 0 rgba(0,0,0,0.95)'
                  : '0 4px 12px rgba(15, 23, 42, 0.08)';
            return (
              <button
                key={p.id}
                onClick={() => applyPreset(p.id)}
                className={clsx(
                  'group relative flex flex-col gap-2 overflow-hidden rounded-2xl border p-3 text-left transition',
                  active
                    ? 'border-slate-900 shadow-lg dark:border-white'
                    : 'border-slate-200 hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500',
                )}
              >
                {/* Mini preview — radii + shadow follow the design profile */}
                <div
                  className="overflow-hidden border"
                  style={{
                    borderColor: t.cardBorder,
                    height: 88,
                    borderRadius: card,
                    boxShadow: tinyShadow,
                  }}
                >
                  <div className="flex h-full">
                    {/* sidebar */}
                    <div
                      className="flex w-7 flex-col items-center gap-1 px-1 py-2"
                      style={{ background: t.sidebarBg }}
                    >
                      <span
                        className="block h-1.5 w-4 rounded-full"
                        style={{ background: t.sidebarActiveFg }}
                      />
                      <span
                        className="block h-1.5 w-3 rounded-full"
                        style={{ background: t.sidebarFg, opacity: 0.5 }}
                      />
                      <span
                        className="block h-1.5 w-3 rounded-full"
                        style={{ background: t.sidebarFg, opacity: 0.5 }}
                      />
                    </div>
                    {/* main */}
                    <div className="flex flex-1 flex-col" style={{ background: t.bg }}>
                      <div
                        className="border-b px-2 py-1.5 text-[8px] font-bold uppercase tracking-wider"
                        style={{
                          background: t.topbarBg,
                          color: t.topbarFg,
                          borderColor: t.topbarBorder,
                        }}
                      >
                        Topbar
                      </div>
                      <div className="flex flex-1 items-end gap-1.5 px-2 py-1.5">
                        <span
                          className="px-1.5 py-0.5 text-[8px] font-bold"
                          style={{
                            background: t.buttonBg,
                            color: t.buttonFg,
                            borderRadius: btn,
                          }}
                        >
                          Button
                        </span>
                        <span
                          className="border px-1 py-0.5 text-[7px]"
                          style={{
                            background: t.inputBg,
                            color: t.inputFg,
                            borderColor: t.inputBorder,
                            borderRadius: inp,
                          }}
                        >
                          input
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                        {p.name}
                      </span>
                      <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {d.name}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-slate-500">
                      {p.desc}
                    </div>
                  </div>
                  {active && (
                    <CheckCircle2
                      size={16}
                      className="shrink-0 text-emerald-500"
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Per-section pickers */}
      <Section
        title="Fine-tune sections"
        icon={Palette}
        description="Override the preset's colour for any individual surface. Each section can be reset back to the preset's default."
      >
        <div className="space-y-2">
          {TOKEN_SECTIONS.map((sec) => {
            const isOpen = openSection === sec.id;
            const sectionHasOverrides = sec.keys.some(
              (k) => k.key in overridesForMode,
            );
            return (
              <div
                key={sec.id}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  onClick={() => setOpenSection(isOpen ? null : sec.id)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="flex items-center gap-3">
                    {/* Swatches for the section's current colours */}
                    <div className="flex overflow-hidden rounded-md border border-slate-200 dark:border-slate-700">
                      {sec.keys.map((k) => (
                        <span
                          key={k.key}
                          style={{ background: tokens[k.key], width: 14, height: 22 }}
                        />
                      ))}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        {sec.name}
                      </div>
                      {sectionHasOverrides && (
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                          customised
                        </div>
                      )}
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronUp size={16} className="text-slate-400" />
                  ) : (
                    <ChevronDown size={16} className="text-slate-400" />
                  )}
                </button>
                {isOpen && (
                  <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/40">
                    {/* Design picker — appears for sections that have a
                        design library (sidebar / topbar / cards / modal /
                        tabs / inputs / buttons / tables). Each option
                        sets only the structural feel of THIS component,
                        independent of the active preset or colours. */}
                    {SECTION_TO_DESIGN_COMPONENT[sec.id] && (
                      <DesignPicker
                        component={SECTION_TO_DESIGN_COMPONENT[sec.id]}
                        active={
                          componentDesigns[
                            SECTION_TO_DESIGN_COMPONENT[sec.id]
                          ]
                        }
                        onPick={(designId) =>
                          setComponentDesign(
                            SECTION_TO_DESIGN_COMPONENT[sec.id],
                            designId,
                          )
                        }
                        tokens={tokens}
                      />
                    )}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {sec.keys.map((k) => (
                        <ColorRow
                          key={k.key}
                          label={k.label}
                          value={tokens[k.key]}
                          overridden={k.key in overridesForMode}
                          onChange={(v) => setOverride(k.key, v)}
                        />
                      ))}
                    </div>
                    {sectionHasOverrides && (
                      <div className="mt-3 flex justify-end">
                        <button
                          onClick={() =>
                            clearSectionOverrides(sec.keys.map((k) => k.key))
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <RotateCcw size={11} /> Reset {sec.name.toLowerCase()}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Section>

      {/* Toast position */}
      <Section
        title="Toast position"
        icon={Bell}
        description="Pick where toasts appear on the screen."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {TOAST_POSITIONS.map((p) => {
            const active = toastPosition === p.id;
            return (
              <button
                key={p.id}
                onClick={() => setToastPosition(p.id)}
                className={clsx(
                  'rounded-xl border p-3 text-left text-xs font-medium transition',
                  active
                    ? 'accent-border accent-fill-soft accent-text'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800',
                )}
              >
                <div className="relative mb-2 h-12 rounded-md bg-slate-200/60 dark:bg-slate-800/80">
                  <span
                    className="absolute h-2 w-3 rounded-sm accent-bg"
                    style={positionPreview(p.id)}
                  />
                </div>
                {p.name}
              </button>
            );
          })}
        </div>
      </Section>

      {/* Preview */}
      <Section
        title="Preview"
        icon={Bell}
        description="Try how toasts will look with your current settings."
      >
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => previewToast('success')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-white shadow"
          >
            <CheckCircle2 size={13} /> Show success
          </button>
          <button
            onClick={() => previewToast('error')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-2 text-xs font-semibold text-white shadow"
          >
            <AlertCircle size={13} /> Show error
          </button>
          <button
            onClick={() => previewToast('info')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white shadow"
          >
            <Info size={13} /> Show info
          </button>
          <button
            onClick={() =>
              toast.show('Pretend this is a delivery update', {
                category: 'deliveries',
                title: 'Deliveries',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            With category icon
          </button>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">
          Hover any toast to pause its auto-dismiss timer. Success / error
          variants get an animated glossy border in the accent colour.
        </p>
      </Section>
    </div>
  );
}

function DesignPicker({ component, active, onPick, tokens }) {
  const designs = COMPONENT_DESIGNS[component] || [];
  if (designs.length === 0) return null;
  return (
    <div className="mb-4">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Design — {designs.length} styles
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {designs.map((d) => {
          const isActive = d.id === active;
          return (
            <button
              key={d.id}
              onClick={() => onPick(d.id)}
              title={d.desc}
              className={clsx(
                'flex flex-col gap-2 rounded-xl border p-3 text-left transition',
                isActive
                  ? 'accent-border ring-2 ring-[rgba(var(--accent-rgb),0.25)]'
                  : 'border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-500',
              )}
            >
              <div className="flex h-[80px] items-center justify-center rounded-lg bg-slate-100/60 px-2 py-1 dark:bg-slate-800/40">
                <DesignPreview component={component} design={d} tokens={tokens} />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  {d.name}
                </div>
                <div className="text-[10px] text-slate-500">{d.desc}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ColorRow({ label, value, overridden, onChange }) {
  return (
    <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
          {label}
        </div>
        <div className="font-mono text-[10px] uppercase text-slate-500">
          {value} {overridden && <span className="text-emerald-500">· custom</span>}
        </div>
      </div>
      <input
        type="color"
        value={value || '#000000'}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-12 shrink-0 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700"
        aria-label={label}
      />
    </label>
  );
}

function positionPreview(id) {
  const styles = {
    'top-right':    { top: 4, right: 4 },
    'top-left':     { top: 4, left: 4 },
    'top-center':   { top: 4, left: '50%', marginLeft: -6 },
    'bottom-right': { bottom: 4, right: 4 },
    'bottom-left':  { bottom: 4, left: 4 },
  };
  return styles[id] || {};
}

function Section({ title, icon: Icon, description, right, children }) {
  return (
    <div className="glass mb-4 rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            {Icon && <Icon size={16} className="accent-text" />}
            {title}
          </div>
          {description && (
            <p className="mt-0.5 text-xs text-slate-500">{description}</p>
          )}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}
