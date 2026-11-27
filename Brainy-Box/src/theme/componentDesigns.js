// Per-component design library. Each entry under a component is a named
// "design" — a structural style that affects ONLY that component (radius,
// padding, border, shadow, fill style). Users pick one design per
// component independently from the Appearance page.
//
// Each design's `vars` object is converted to CSS custom properties on
// :root (e.g. --button-design-radius, --button-design-style). The
// matching `.theme-*` utility class consumes them; for designs that need
// truly different visual treatments (outlined / gradient / underline /
// neumorphic etc.) the utility class branches on `--*-design-style`.
//
// The library is intentionally varied — designs differ not just by radius
// but by HOW the surface is drawn: filled vs outlined vs gradient vs
// underlined vs strip-accent vs neumorphic.

export const COMPONENT_DESIGNS = {
  sidebar: [
    {
      id: 'classic',   name: 'Classic',   desc: 'Solid panel · simple list',
      vars: { style: 'classic',  radius: '0px',  padding: '12px', shadow: 'none',                                  itemRadius: '12px', itemStyle: 'fill' },
    },
    {
      id: 'floating',  name: 'Floating',  desc: 'Detached card · soft glow',
      vars: { style: 'floating', radius: '20px', padding: '14px', shadow: '0 12px 32px -8px rgba(15,23,42,0.18)',  itemRadius: '14px', itemStyle: 'fill' },
    },
    {
      id: 'stripe',    name: 'Stripe',    desc: 'Active item gets a side stripe',
      vars: { style: 'stripe',   radius: '0px',  padding: '10px', shadow: 'none',                                  itemRadius: '6px',  itemStyle: 'stripe' },
    },
    {
      id: 'pill',      name: 'Pill',      desc: 'Pill-shaped item highlights',
      vars: { style: 'pill',     radius: '0px',  padding: '14px', shadow: 'none',                                  itemRadius: '9999px', itemStyle: 'fill' },
    },
    {
      id: 'minimal',   name: 'Minimal',   desc: 'No background · clean text list',
      vars: { style: 'minimal',  radius: '0px',  padding: '16px', shadow: 'none',                                  itemRadius: '8px',  itemStyle: 'underline' },
    },
    {
      id: 'gradient',  name: 'Gradient',  desc: 'Vertical gradient backdrop',
      vars: { style: 'gradient', radius: '0px',  padding: '12px', shadow: 'inset -1px 0 0 rgba(0,0,0,0.06)',       itemRadius: '10px', itemStyle: 'fill' },
    },
    {
      id: 'sharp',     name: 'Sharp',     desc: 'Square corners · crisp items',
      vars: { style: 'sharp',    radius: '0px',  padding: '10px', shadow: 'none',                                  itemRadius: '2px',  itemStyle: 'fill' },
    },
  ],

  topbar: [
    {
      id: 'classic',   name: 'Classic',   desc: 'Solid bg · bottom border',
      vars: { style: 'classic',  radius: '0px',  padding: '14px 24px', border: '1px', shadow: 'none' },
    },
    {
      id: 'glass',     name: 'Glass',     desc: 'Frosted translucent',
      vars: { style: 'glass',    radius: '0px',  padding: '16px 24px', border: '1px', shadow: '0 2px 12px rgba(15,23,42,0.05)' },
    },
    {
      id: 'pill',      name: 'Pill',      desc: 'Detached pill header',
      vars: { style: 'pill',     radius: '20px', padding: '14px 22px', border: '1px', shadow: '0 10px 30px -10px rgba(15,23,42,0.18)' },
    },
    {
      id: 'strip',     name: 'Strip',     desc: 'Coloured accent strip at top',
      vars: { style: 'strip',    radius: '0px',  padding: '14px 24px', border: '0px', shadow: 'inset 0 4px 0 var(--accent, #10b981)' },
    },
    {
      id: 'minimal',   name: 'Minimal',   desc: 'No border · invisible',
      vars: { style: 'minimal',  radius: '0px',  padding: '12px 24px', border: '0px', shadow: 'none' },
    },
  ],

  card: [
    {
      id: 'soft',      name: 'Soft',      desc: 'Rounded · gentle shadow',
      vars: { style: 'soft',      radius: '1rem',     border: '1px', shadow: '0 6px 24px rgba(15,23,42,0.06)',                                padding: '20px' },
    },
    {
      id: 'outlined',  name: 'Outlined',  desc: 'Only border · no shadow',
      vars: { style: 'outlined',  radius: '0.75rem',  border: '1px', shadow: 'none',                                                          padding: '20px' },
    },
    {
      id: 'elevated',  name: 'Elevated',  desc: 'No border · strong shadow',
      vars: { style: 'elevated',  radius: '0.75rem',  border: '0px', shadow: '0 12px 32px -8px rgba(15,23,42,0.18)',                          padding: '22px' },
    },
    {
      id: 'glass',     name: 'Glass',     desc: 'Translucent · big radius',
      vars: { style: 'glass',     radius: '1.25rem',  border: '1px', shadow: '0 12px 32px -8px rgba(15,23,42,0.12)',                          padding: '22px' },
    },
    {
      id: 'neumorphic',name: 'Neumorphic',desc: 'Soft inset+outset combo',
      vars: { style: 'neumorphic',radius: '1.25rem',  border: '0px', shadow: '6px 6px 16px rgba(15,23,42,0.08), -6px -6px 16px rgba(255,255,255,0.7)', padding: '22px' },
    },
    {
      id: 'stripe',    name: 'Stripe',    desc: 'Accent stripe on left edge',
      vars: { style: 'stripe',    radius: '0.5rem',   border: '1px', shadow: 'inset 4px 0 0 var(--accent, #10b981), 0 1px 3px rgba(0,0,0,0.05)', padding: '20px' },
    },
    {
      id: 'glow',      name: 'Glow',      desc: 'Accent outer glow',
      vars: { style: 'glow',      radius: '1.25rem',  border: '1px', shadow: '0 0 28px -4px rgba(var(--accent-rgb), 0.28)',                   padding: '22px' },
    },
    {
      id: 'brutalist', name: 'Brutalist', desc: 'Zero radius · hard black drop',
      vars: { style: 'brutalist', radius: '0px',      border: '2px', shadow: '4px 4px 0 rgba(0,0,0,0.9)',                                     padding: '18px' },
    },
  ],

  modal: [
    { id: 'soft',      name: 'Soft',      desc: 'Rounded · soft drop',          vars: { style: 'soft',      radius: '1.25rem', shadow: '0 30px 90px -20px rgba(15,23,42,0.30)' } },
    { id: 'sharp',     name: 'Sharp',     desc: 'Crisp 0.25rem corners',        vars: { style: 'sharp',     radius: '0.25rem', shadow: '0 24px 60px -16px rgba(15,23,42,0.3)' } },
    { id: 'glass',     name: 'Glass',     desc: 'Frosted · glow shadow',         vars: { style: 'glass',     radius: '1.5rem',  shadow: '0 40px 120px -20px rgba(15,23,42,0.4)' } },
    { id: 'sheet',     name: 'Sheet',     desc: 'Bottom-rounded sheet',          vars: { style: 'sheet',     radius: '1.5rem 1.5rem 0 0', shadow: '0 -30px 60px -20px rgba(15,23,42,0.3)' } },
    { id: 'brutalist', name: 'Brutalist', desc: 'No radius · hard drop',         vars: { style: 'brutalist', radius: '0px',     shadow: '8px 8px 0 rgba(0,0,0,0.9)' } },
  ],

  tab: [
    { id: 'pill',       name: 'Pill',       desc: 'Fully-rounded chip',           vars: { style: 'pill',       radius: '9999px',   padding: '8px 14px' } },
    { id: 'soft',       name: 'Soft',       desc: 'Subtle rounded chip',          vars: { style: 'soft',       radius: '0.75rem',  padding: '6px 12px' } },
    { id: 'underline',  name: 'Underline',  desc: 'Bottom accent line on active', vars: { style: 'underline',  radius: '0px',      padding: '8px 4px'  } },
    { id: 'segmented',  name: 'Segmented',  desc: 'Connected iOS-style segments', vars: { style: 'segmented',  radius: '0.5rem',   padding: '6px 14px' } },
    { id: 'boxed',      name: 'Boxed',      desc: 'Sharp boxed buttons',          vars: { style: 'boxed',      radius: '0.25rem',  padding: '8px 14px' } },
    { id: 'stripe',     name: 'Stripe',     desc: 'Left accent stripe on active', vars: { style: 'stripe',     radius: '0px',      padding: '8px 12px' } },
  ],

  input: [
    { id: 'outlined',  name: 'Outlined',  desc: 'Full border · classic',           vars: { style: 'outlined',  radius: '0.625rem', padding: '10px 12px' } },
    { id: 'filled',    name: 'Filled',    desc: 'Soft tinted bg · no border',      vars: { style: 'filled',    radius: '0.5rem',   padding: '10px 12px' } },
    { id: 'underline', name: 'Underline', desc: 'Bottom line only',                 vars: { style: 'underline', radius: '0px',      padding: '10px 4px'  } },
    { id: 'pill',      name: 'Pill',      desc: 'Capsule shape',                    vars: { style: 'pill',      radius: '9999px',   padding: '10px 16px' } },
    { id: 'sharp',     name: 'Sharp',     desc: 'Square 0.25rem · crisp',           vars: { style: 'sharp',     radius: '0.25rem',  padding: '10px 12px' } },
    { id: 'ghost',     name: 'Ghost',     desc: 'No border · transparent until focus', vars: { style: 'ghost', radius: '0.5rem',   padding: '10px 12px' } },
  ],

  button: [
    { id: 'solid',     name: 'Solid',     desc: 'Filled · subtle shadow',           vars: { style: 'solid',     radius: '0.75rem',  padding: '8px 16px',  shadow: '0 1px 2px rgba(0,0,0,0.05)' } },
    { id: 'outlined',  name: 'Outlined',  desc: 'Only border · accent text',        vars: { style: 'outlined',  radius: '0.75rem',  padding: '8px 16px',  shadow: 'none' } },
    { id: 'pill',      name: 'Pill',      desc: 'Capsule · lifted',                 vars: { style: 'pill',      radius: '9999px',   padding: '8px 20px',  shadow: '0 2px 6px rgba(0,0,0,0.08)' } },
    { id: 'gradient',  name: 'Gradient',  desc: 'Accent gradient · glow shadow',    vars: { style: 'gradient',  radius: '0.75rem',  padding: '10px 18px', shadow: '0 6px 16px rgba(var(--accent-rgb), 0.35)' } },
    { id: 'soft',      name: 'Soft',      desc: 'Tinted accent bg · no shadow',     vars: { style: 'soft',      radius: '0.75rem',  padding: '8px 16px',  shadow: 'none' } },
    { id: 'ghost',     name: 'Ghost',     desc: 'Transparent · accent on hover',    vars: { style: 'ghost',     radius: '0.5rem',   padding: '8px 16px',  shadow: 'none' } },
    { id: 'brutalist', name: 'Brutalist', desc: 'Zero radius · hard black drop',    vars: { style: 'brutalist', radius: '0px',      padding: '8px 16px',  shadow: '3px 3px 0 rgba(0,0,0,0.9)' } },
    { id: 'sharp',     name: 'Sharp',     desc: 'Square 0.25rem · flat',            vars: { style: 'sharp',     radius: '0.25rem',  padding: '8px 16px',  shadow: 'none' } },
  ],

  table: [
    { id: 'bordered', name: 'Bordered', desc: 'All row dividers visible',    vars: { style: 'bordered', rowBorderWidth: '1px', stripeOpacity: '0',    headerBorder: '1px' } },
    { id: 'striped',  name: 'Striped',  desc: 'Alternating row stripes',     vars: { style: 'striped',  rowBorderWidth: '0px', stripeOpacity: '0.06', headerBorder: '0px' } },
    { id: 'minimal',  name: 'Minimal',  desc: 'Header-only divider · clean', vars: { style: 'minimal',  rowBorderWidth: '0px', stripeOpacity: '0',    headerBorder: '1px' } },
    { id: 'cards',    name: 'Cards',    desc: 'Each row a small floating card', vars: { style: 'cards',  rowBorderWidth: '0px', stripeOpacity: '0',  headerBorder: '0px' } },
    { id: 'dense',    name: 'Dense',    desc: 'Tight padding · light rows',  vars: { style: 'dense',    rowBorderWidth: '1px', stripeOpacity: '0.04', headerBorder: '1px' } },
  ],

  pagination: [
    { id: 'numbered', name: 'Numbered', desc: 'Page-number pills',     vars: { style: 'numbered', radius: '0.5rem',  gap: '4px' } },
    { id: 'arrows',   name: 'Arrows',   desc: 'Just prev / next',      vars: { style: 'arrows',   radius: '0.5rem',  gap: '8px' } },
    { id: 'compact',  name: 'Compact',  desc: 'Tight pill · page X of Y', vars: { style: 'compact', radius: '9999px', gap: '4px' } },
    { id: 'sharp',    name: 'Sharp',    desc: 'Square numbered',       vars: { style: 'sharp',    radius: '0.25rem', gap: '4px' } },
    { id: 'dots',     name: 'Dots',     desc: 'Bullet dots indicator', vars: { style: 'dots',     radius: '9999px',  gap: '6px' } },
  ],
};

// Default design pick per component when no preset overrides it.
export const DEFAULT_COMPONENT_DESIGNS = {
  sidebar:    'classic',
  topbar:     'classic',
  card:       'soft',
  modal:      'soft',
  tab:        'soft',
  input:      'outlined',
  button:     'solid',
  table:      'bordered',
  pagination: 'numbered',
};

const VAR_PREFIX = {
  sidebar:    '--sidebar-design',
  topbar:     '--topbar-design',
  card:       '--card-design',
  modal:      '--modal-design',
  tab:        '--tab-design',
  input:      '--input-design',
  button:     '--button-design',
  table:      '--table-design',
  pagination: '--pagination-design',
};

export function resolveComponentDesign(component, designId) {
  const list = COMPONENT_DESIGNS[component] || [];
  return list.find((d) => d.id === designId) || list[0] || null;
}

export function applyComponentDesignsToDocument(componentDesigns) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const [component, designId] of Object.entries(componentDesigns || {})) {
    const design = resolveComponentDesign(component, designId);
    if (!design) continue;
    const prefix = VAR_PREFIX[component];
    if (!prefix) continue;
    for (const [key, value] of Object.entries(design.vars)) {
      root.style.setProperty(`${prefix}-${kebab(key)}`, String(value));
    }
    // Also tag the document with the current style id per component so
    // CSS can target [data-button-style="gradient"] for branches that
    // need more than just a value swap (e.g. gradient backgrounds).
    root.setAttribute(`data-${component}-style`, design.vars.style || design.id);
  }
}

function kebab(str) {
  return str.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

// 10 presets each pre-select a coherent design combo for the whole app.
export const PRESET_COMPONENT_DESIGNS = {
  emerald:    { sidebar: 'classic',  topbar: 'classic',  card: 'soft',      modal: 'soft',    tab: 'soft',       input: 'outlined',  button: 'solid',     table: 'bordered', pagination: 'numbered' },
  midnight:   { sidebar: 'floating', topbar: 'glass',    card: 'glass',     modal: 'glass',   tab: 'soft',       input: 'filled',    button: 'gradient',  table: 'minimal',  pagination: 'numbered' },
  sunrise:    { sidebar: 'floating', topbar: 'pill',     card: 'elevated',  modal: 'soft',    tab: 'pill',       input: 'pill',      button: 'pill',      table: 'striped',  pagination: 'compact'  },
  ocean:      { sidebar: 'minimal',  topbar: 'minimal',  card: 'glow',      modal: 'glass',   tab: 'underline',  input: 'underline', button: 'gradient',  table: 'minimal',  pagination: 'numbered' },
  'rose-gold':{ sidebar: 'classic',  topbar: 'classic',  card: 'soft',      modal: 'soft',    tab: 'pill',       input: 'outlined',  button: 'soft',      table: 'striped',  pagination: 'numbered' },
  forest:     { sidebar: 'stripe',   topbar: 'minimal',  card: 'outlined',  modal: 'sharp',   tab: 'underline',  input: 'underline', button: 'outlined',  table: 'minimal',  pagination: 'arrows'   },
  lavender:   { sidebar: 'floating', topbar: 'glass',    card: 'neumorphic',modal: 'glass',   tab: 'segmented',  input: 'filled',    button: 'gradient',  table: 'striped',  pagination: 'dots'     },
  crimson:    { sidebar: 'sharp',    topbar: 'strip',    card: 'stripe',    modal: 'sharp',   tab: 'boxed',      input: 'sharp',     button: 'sharp',     table: 'bordered', pagination: 'sharp'    },
  mocha:      { sidebar: 'classic',  topbar: 'classic',  card: 'soft',      modal: 'soft',    tab: 'soft',       input: 'outlined',  button: 'solid',     table: 'striped',  pagination: 'numbered' },
  mono:       { sidebar: 'sharp',    topbar: 'strip',    card: 'brutalist', modal: 'brutalist', tab: 'boxed',    input: 'sharp',     button: 'brutalist', table: 'bordered', pagination: 'sharp'    },
};
