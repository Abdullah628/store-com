// 10 fully-designed presets. Each has light + dark token maps that drive
// every themeable surface (page, sidebar, topbar, cards, modals, inputs,
// buttons, tables, tabs, accent) PLUS a design profile that defines the
// preset's visual feel — corner radii, shadow depth, and density. So
// switching presets changes both colours and shape, not just colours.
//
// Tokens are kept flat hex strings so they round-trip cleanly through the
// per-section colour pickers in the Appearance page.

// ─── Design profiles ─────────────────────────────────────────────────────
// Each profile = a set of structural CSS values exposed as variables.
// Components that use the `theme-*` utility classes consume these vars,
// so e.g. `.theme-card` rounds itself to `--radius-card`.
export const DESIGN_PROFILES = {
  soft: {
    name: 'Soft',
    radiusCard:   '1rem',
    radiusButton: '0.75rem',
    radiusInput:  '0.625rem',
    radiusModal:  '1.25rem',
    shadowCard:   '0 6px 24px rgba(15, 23, 42, 0.08)',
    shadowModal:  '0 30px 90px -20px rgba(15, 23, 42, 0.3)',
    densityY:     '0.875rem',
  },
  glass: {
    name: 'Glass',
    radiusCard:   '1.25rem',
    radiusButton: '0.875rem',
    radiusInput:  '0.75rem',
    radiusModal:  '1.5rem',
    shadowCard:   '0 12px 32px -8px rgba(15, 23, 42, 0.12)',
    shadowModal:  '0 40px 120px -20px rgba(15, 23, 42, 0.4)',
    densityY:     '1rem',
  },
  pill: {
    name: 'Pill',
    radiusCard:   '1.5rem',
    radiusButton: '9999px',
    radiusInput:  '9999px',
    radiusModal:  '1.75rem',
    shadowCard:   '0 10px 30px -8px rgba(15, 23, 42, 0.1)',
    shadowModal:  '0 30px 80px -20px rgba(15, 23, 42, 0.25)',
    densityY:     '0.875rem',
  },
  flat: {
    name: 'Flat',
    radiusCard:   '0.5rem',
    radiusButton: '0.5rem',
    radiusInput:  '0.5rem',
    radiusModal:  '0.5rem',
    shadowCard:   'none',
    shadowModal:  '0 20px 60px -20px rgba(15, 23, 42, 0.2)',
    densityY:     '0.75rem',
  },
  glow: {
    name: 'Glow',
    radiusCard:   '1.25rem',
    radiusButton: '0.75rem',
    radiusInput:  '0.625rem',
    radiusModal:  '1.5rem',
    shadowCard:   '0 0 28px -4px rgba(var(--accent-rgb), 0.28), 0 8px 24px -8px rgba(15, 23, 42, 0.15)',
    shadowModal:  '0 0 48px rgba(var(--accent-rgb), 0.2), 0 30px 90px -20px rgba(15, 23, 42, 0.3)',
    densityY:     '0.875rem',
  },
  sharp: {
    name: 'Sharp',
    radiusCard:   '0.25rem',
    radiusButton: '0.25rem',
    radiusInput:  '0.25rem',
    radiusModal:  '0.25rem',
    shadowCard:   '0 4px 16px -4px rgba(15, 23, 42, 0.15)',
    shadowModal:  '0 24px 60px -16px rgba(15, 23, 42, 0.3)',
    densityY:     '0.75rem',
  },
  brutalist: {
    name: 'Brutalist',
    radiusCard:   '0',
    radiusButton: '0',
    radiusInput:  '0',
    radiusModal:  '0',
    shadowCard:   '4px 4px 0 rgba(0, 0, 0, 0.95)',
    shadowModal:  '8px 8px 0 rgba(0, 0, 0, 0.95)',
    densityY:     '0.875rem',
  },
};

// ─── Presets ─────────────────────────────────────────────────────────────

const PRESETS = [
  {
    id: 'emerald',
    name: 'Emerald',
    desc: 'Soft, rounded cards · default look',
    design: 'soft',
    light: {
      bg: '#f8fafc', fg: '#0f172a',
      sidebarBg: '#0f172a', sidebarFg: '#cbd5e1', sidebarActiveBg: '#14532d', sidebarActiveFg: '#34d399',
      topbarBg: '#ffffff', topbarFg: '#0f172a', topbarBorder: '#e2e8f0',
      cardBg: '#ffffff', cardFg: '#0f172a', cardBorder: '#e2e8f0',
      modalBg: '#ffffff', modalBorder: '#e2e8f0',
      tabBg: '#f1f5f9', tabActiveBg: '#ffffff', tabActiveFg: '#059669',
      inputBg: '#ffffff', inputFg: '#0f172a', inputBorder: '#e2e8f0', inputFocus: '#10b981',
      buttonBg: '#059669', buttonFg: '#ffffff', buttonHover: '#047857',
      tableHeaderBg: '#f8fafc', tableHeaderFg: '#64748b', tableRowHover: '#f1f5f9', tableBorder: '#e2e8f0',
      accent: '#059669', accentFg: '#ffffff',
    },
    dark: {
      bg: '#020617', fg: '#e2e8f0',
      sidebarBg: '#0f172a', sidebarFg: '#94a3b8', sidebarActiveBg: '#064e3b', sidebarActiveFg: '#6ee7b7',
      topbarBg: '#0f172a', topbarFg: '#e2e8f0', topbarBorder: '#1e293b',
      cardBg: '#0f172a', cardFg: '#e2e8f0', cardBorder: '#1e293b',
      modalBg: '#0f172a', modalBorder: '#334155',
      tabBg: '#020617', tabActiveBg: '#0f172a', tabActiveFg: '#34d399',
      inputBg: '#0f172a', inputFg: '#e2e8f0', inputBorder: '#334155', inputFocus: '#10b981',
      buttonBg: '#10b981', buttonFg: '#02180e', buttonHover: '#059669',
      tableHeaderBg: '#0f172a', tableHeaderFg: '#94a3b8', tableRowHover: '#1e293b', tableBorder: '#1e293b',
      accent: '#10b981', accentFg: '#02180e',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    desc: 'Glassy navy · large radii, deep shadows',
    design: 'glass',
    light: {
      bg: '#f1f5f9', fg: '#0f172a',
      sidebarBg: '#1e293b', sidebarFg: '#cbd5e1', sidebarActiveBg: '#1e40af', sidebarActiveFg: '#bfdbfe',
      topbarBg: '#ffffff', topbarFg: '#0f172a', topbarBorder: '#cbd5e1',
      cardBg: '#ffffff', cardFg: '#0f172a', cardBorder: '#cbd5e1',
      modalBg: '#ffffff', modalBorder: '#cbd5e1',
      tabBg: '#e2e8f0', tabActiveBg: '#ffffff', tabActiveFg: '#2563eb',
      inputBg: '#ffffff', inputFg: '#0f172a', inputBorder: '#cbd5e1', inputFocus: '#2563eb',
      buttonBg: '#1d4ed8', buttonFg: '#ffffff', buttonHover: '#1e40af',
      tableHeaderBg: '#f1f5f9', tableHeaderFg: '#475569', tableRowHover: '#e2e8f0', tableBorder: '#cbd5e1',
      accent: '#1d4ed8', accentFg: '#ffffff',
    },
    dark: {
      bg: '#020617', fg: '#e2e8f0',
      sidebarBg: '#0f172a', sidebarFg: '#94a3b8', sidebarActiveBg: '#1e3a8a', sidebarActiveFg: '#bfdbfe',
      topbarBg: '#0b1220', topbarFg: '#e2e8f0', topbarBorder: '#1e293b',
      cardBg: '#0b1220', cardFg: '#e2e8f0', cardBorder: '#1e293b',
      modalBg: '#0b1220', modalBorder: '#334155',
      tabBg: '#020617', tabActiveBg: '#0b1220', tabActiveFg: '#60a5fa',
      inputBg: '#0b1220', inputFg: '#e2e8f0', inputBorder: '#1e293b', inputFocus: '#3b82f6',
      buttonBg: '#3b82f6', buttonFg: '#020617', buttonHover: '#2563eb',
      tableHeaderBg: '#0b1220', tableHeaderFg: '#94a3b8', tableRowHover: '#1e293b', tableBorder: '#1e293b',
      accent: '#3b82f6', accentFg: '#020617',
    },
  },
  {
    id: 'sunrise',
    name: 'Sunrise',
    desc: 'Pill-shaped buttons · soft amber warmth',
    design: 'pill',
    light: {
      bg: '#fffbeb', fg: '#451a03',
      sidebarBg: '#7c2d12', sidebarFg: '#fed7aa', sidebarActiveBg: '#9a3412', sidebarActiveFg: '#fff7ed',
      topbarBg: '#fff7ed', topbarFg: '#451a03', topbarBorder: '#fed7aa',
      cardBg: '#ffffff', cardFg: '#451a03', cardBorder: '#fed7aa',
      modalBg: '#ffffff', modalBorder: '#fdba74',
      tabBg: '#ffedd5', tabActiveBg: '#ffffff', tabActiveFg: '#c2410c',
      inputBg: '#ffffff', inputFg: '#451a03', inputBorder: '#fed7aa', inputFocus: '#ea580c',
      buttonBg: '#ea580c', buttonFg: '#ffffff', buttonHover: '#c2410c',
      tableHeaderBg: '#fff7ed', tableHeaderFg: '#7c2d12', tableRowHover: '#ffedd5', tableBorder: '#fed7aa',
      accent: '#ea580c', accentFg: '#ffffff',
    },
    dark: {
      bg: '#1c0e07', fg: '#fde68a',
      sidebarBg: '#0f0905', sidebarFg: '#fdba74', sidebarActiveBg: '#7c2d12', sidebarActiveFg: '#fff7ed',
      topbarBg: '#1c0e07', topbarFg: '#fde68a', topbarBorder: '#451a03',
      cardBg: '#1c0e07', cardFg: '#fde68a', cardBorder: '#451a03',
      modalBg: '#1c0e07', modalBorder: '#7c2d12',
      tabBg: '#0f0905', tabActiveBg: '#1c0e07', tabActiveFg: '#fb923c',
      inputBg: '#1c0e07', inputFg: '#fde68a', inputBorder: '#451a03', inputFocus: '#fb923c',
      buttonBg: '#fb923c', buttonFg: '#1c0e07', buttonHover: '#f97316',
      tableHeaderBg: '#1c0e07', tableHeaderFg: '#fdba74', tableRowHover: '#2a1409', tableBorder: '#451a03',
      accent: '#fb923c', accentFg: '#1c0e07',
    },
  },
  {
    id: 'ocean',
    name: 'Ocean',
    desc: 'Glowing accents · radiant teal & sky',
    design: 'glow',
    light: {
      bg: '#f0fdfa', fg: '#042f2e',
      sidebarBg: '#134e4a', sidebarFg: '#99f6e4', sidebarActiveBg: '#0f766e', sidebarActiveFg: '#ffffff',
      topbarBg: '#ffffff', topbarFg: '#042f2e', topbarBorder: '#99f6e4',
      cardBg: '#ffffff', cardFg: '#042f2e', cardBorder: '#99f6e4',
      modalBg: '#ffffff', modalBorder: '#5eead4',
      tabBg: '#ccfbf1', tabActiveBg: '#ffffff', tabActiveFg: '#0f766e',
      inputBg: '#ffffff', inputFg: '#042f2e', inputBorder: '#99f6e4', inputFocus: '#0d9488',
      buttonBg: '#0d9488', buttonFg: '#ffffff', buttonHover: '#0f766e',
      tableHeaderBg: '#ecfeff', tableHeaderFg: '#134e4a', tableRowHover: '#ccfbf1', tableBorder: '#99f6e4',
      accent: '#0d9488', accentFg: '#ffffff',
    },
    dark: {
      bg: '#021a18', fg: '#a7f3d0',
      sidebarBg: '#042f2e', sidebarFg: '#5eead4', sidebarActiveBg: '#115e59', sidebarActiveFg: '#ccfbf1',
      topbarBg: '#021a18', topbarFg: '#a7f3d0', topbarBorder: '#134e4a',
      cardBg: '#021a18', cardFg: '#a7f3d0', cardBorder: '#134e4a',
      modalBg: '#042f2e', modalBorder: '#134e4a',
      tabBg: '#021a18', tabActiveBg: '#042f2e', tabActiveFg: '#2dd4bf',
      inputBg: '#042f2e', inputFg: '#a7f3d0', inputBorder: '#134e4a', inputFocus: '#2dd4bf',
      buttonBg: '#2dd4bf', buttonFg: '#021a18', buttonHover: '#14b8a6',
      tableHeaderBg: '#042f2e', tableHeaderFg: '#5eead4', tableRowHover: '#134e4a', tableBorder: '#134e4a',
      accent: '#2dd4bf', accentFg: '#021a18',
    },
  },
  {
    id: 'rose-gold',
    name: 'Rose Gold',
    desc: 'Soft rounded · copper highlights on pink',
    design: 'soft',
    light: {
      bg: '#fff1f2', fg: '#4c0519',
      sidebarBg: '#881337', sidebarFg: '#fecdd3', sidebarActiveBg: '#9f1239', sidebarActiveFg: '#fff1f2',
      topbarBg: '#ffffff', topbarFg: '#4c0519', topbarBorder: '#fecdd3',
      cardBg: '#ffffff', cardFg: '#4c0519', cardBorder: '#fecdd3',
      modalBg: '#ffffff', modalBorder: '#fda4af',
      tabBg: '#ffe4e6', tabActiveBg: '#ffffff', tabActiveFg: '#be123c',
      inputBg: '#ffffff', inputFg: '#4c0519', inputBorder: '#fecdd3', inputFocus: '#e11d48',
      buttonBg: '#e11d48', buttonFg: '#ffffff', buttonHover: '#be123c',
      tableHeaderBg: '#fff1f2', tableHeaderFg: '#881337', tableRowHover: '#ffe4e6', tableBorder: '#fecdd3',
      accent: '#e11d48', accentFg: '#ffffff',
    },
    dark: {
      bg: '#1e0a13', fg: '#fecdd3',
      sidebarBg: '#0f0508', sidebarFg: '#fda4af', sidebarActiveBg: '#881337', sidebarActiveFg: '#fecdd3',
      topbarBg: '#1e0a13', topbarFg: '#fecdd3', topbarBorder: '#4c0519',
      cardBg: '#1e0a13', cardFg: '#fecdd3', cardBorder: '#4c0519',
      modalBg: '#1e0a13', modalBorder: '#881337',
      tabBg: '#0f0508', tabActiveBg: '#1e0a13', tabActiveFg: '#fb7185',
      inputBg: '#1e0a13', inputFg: '#fecdd3', inputBorder: '#4c0519', inputFocus: '#fb7185',
      buttonBg: '#fb7185', buttonFg: '#1e0a13', buttonHover: '#f43f5e',
      tableHeaderBg: '#1e0a13', tableHeaderFg: '#fda4af', tableRowHover: '#2a0e1a', tableBorder: '#4c0519',
      accent: '#fb7185', accentFg: '#1e0a13',
    },
  },
  {
    id: 'forest',
    name: 'Forest',
    desc: 'Flat earthy greens · no shadows, all calm',
    design: 'flat',
    light: {
      bg: '#f7faf3', fg: '#14532d',
      sidebarBg: '#1a2e05', sidebarFg: '#bbf7d0', sidebarActiveBg: '#365314', sidebarActiveFg: '#ecfccb',
      topbarBg: '#ffffff', topbarFg: '#14532d', topbarBorder: '#d9f99d',
      cardBg: '#ffffff', cardFg: '#14532d', cardBorder: '#d9f99d',
      modalBg: '#ffffff', modalBorder: '#bef264',
      tabBg: '#ecfccb', tabActiveBg: '#ffffff', tabActiveFg: '#4d7c0f',
      inputBg: '#ffffff', inputFg: '#14532d', inputBorder: '#d9f99d', inputFocus: '#65a30d',
      buttonBg: '#4d7c0f', buttonFg: '#ffffff', buttonHover: '#3f6212',
      tableHeaderBg: '#f7faf3', tableHeaderFg: '#365314', tableRowHover: '#ecfccb', tableBorder: '#d9f99d',
      accent: '#4d7c0f', accentFg: '#ffffff',
    },
    dark: {
      bg: '#0a1206', fg: '#bbf7d0',
      sidebarBg: '#050a02', sidebarFg: '#bef264', sidebarActiveBg: '#1a2e05', sidebarActiveFg: '#ecfccb',
      topbarBg: '#0a1206', topbarFg: '#bbf7d0', topbarBorder: '#1a2e05',
      cardBg: '#0a1206', cardFg: '#bbf7d0', cardBorder: '#1a2e05',
      modalBg: '#0a1206', modalBorder: '#365314',
      tabBg: '#050a02', tabActiveBg: '#0a1206', tabActiveFg: '#a3e635',
      inputBg: '#0a1206', inputFg: '#bbf7d0', inputBorder: '#1a2e05', inputFocus: '#a3e635',
      buttonBg: '#a3e635', buttonFg: '#0a1206', buttonHover: '#84cc16',
      tableHeaderBg: '#0a1206', tableHeaderFg: '#bef264', tableRowHover: '#14201a', tableBorder: '#1a2e05',
      accent: '#a3e635', accentFg: '#0a1206',
    },
  },
  {
    id: 'lavender',
    name: 'Lavender',
    desc: 'Glowing violet · airy glassy surfaces',
    design: 'glow',
    light: {
      bg: '#faf5ff', fg: '#3b0764',
      sidebarBg: '#4c1d95', sidebarFg: '#ddd6fe', sidebarActiveBg: '#5b21b6', sidebarActiveFg: '#f5f3ff',
      topbarBg: '#ffffff', topbarFg: '#3b0764', topbarBorder: '#ddd6fe',
      cardBg: '#ffffff', cardFg: '#3b0764', cardBorder: '#ddd6fe',
      modalBg: '#ffffff', modalBorder: '#c4b5fd',
      tabBg: '#ede9fe', tabActiveBg: '#ffffff', tabActiveFg: '#6d28d9',
      inputBg: '#ffffff', inputFg: '#3b0764', inputBorder: '#ddd6fe', inputFocus: '#7c3aed',
      buttonBg: '#7c3aed', buttonFg: '#ffffff', buttonHover: '#6d28d9',
      tableHeaderBg: '#faf5ff', tableHeaderFg: '#4c1d95', tableRowHover: '#ede9fe', tableBorder: '#ddd6fe',
      accent: '#7c3aed', accentFg: '#ffffff',
    },
    dark: {
      bg: '#170a26', fg: '#ddd6fe',
      sidebarBg: '#0c0418', sidebarFg: '#c4b5fd', sidebarActiveBg: '#4c1d95', sidebarActiveFg: '#ede9fe',
      topbarBg: '#170a26', topbarFg: '#ddd6fe', topbarBorder: '#3b0764',
      cardBg: '#170a26', cardFg: '#ddd6fe', cardBorder: '#3b0764',
      modalBg: '#170a26', modalBorder: '#4c1d95',
      tabBg: '#0c0418', tabActiveBg: '#170a26', tabActiveFg: '#a78bfa',
      inputBg: '#170a26', inputFg: '#ddd6fe', inputBorder: '#3b0764', inputFocus: '#a78bfa',
      buttonBg: '#a78bfa', buttonFg: '#170a26', buttonHover: '#8b5cf6',
      tableHeaderBg: '#170a26', tableHeaderFg: '#c4b5fd', tableRowHover: '#21102f', tableBorder: '#3b0764',
      accent: '#a78bfa', accentFg: '#170a26',
    },
  },
  {
    id: 'crimson',
    name: 'Crimson',
    desc: 'Sharp corners · high-contrast red & charcoal',
    design: 'sharp',
    light: {
      bg: '#fef2f2', fg: '#450a0a',
      sidebarBg: '#7f1d1d', sidebarFg: '#fecaca', sidebarActiveBg: '#991b1b', sidebarActiveFg: '#fef2f2',
      topbarBg: '#ffffff', topbarFg: '#450a0a', topbarBorder: '#fecaca',
      cardBg: '#ffffff', cardFg: '#450a0a', cardBorder: '#fecaca',
      modalBg: '#ffffff', modalBorder: '#fca5a5',
      tabBg: '#fee2e2', tabActiveBg: '#ffffff', tabActiveFg: '#b91c1c',
      inputBg: '#ffffff', inputFg: '#450a0a', inputBorder: '#fecaca', inputFocus: '#dc2626',
      buttonBg: '#dc2626', buttonFg: '#ffffff', buttonHover: '#b91c1c',
      tableHeaderBg: '#fef2f2', tableHeaderFg: '#7f1d1d', tableRowHover: '#fee2e2', tableBorder: '#fecaca',
      accent: '#dc2626', accentFg: '#ffffff',
    },
    dark: {
      bg: '#170707', fg: '#fecaca',
      sidebarBg: '#0a0303', sidebarFg: '#fca5a5', sidebarActiveBg: '#7f1d1d', sidebarActiveFg: '#fee2e2',
      topbarBg: '#170707', topbarFg: '#fecaca', topbarBorder: '#450a0a',
      cardBg: '#170707', cardFg: '#fecaca', cardBorder: '#450a0a',
      modalBg: '#170707', modalBorder: '#7f1d1d',
      tabBg: '#0a0303', tabActiveBg: '#170707', tabActiveFg: '#f87171',
      inputBg: '#170707', inputFg: '#fecaca', inputBorder: '#450a0a', inputFocus: '#f87171',
      buttonBg: '#f87171', buttonFg: '#170707', buttonHover: '#ef4444',
      tableHeaderBg: '#170707', tableHeaderFg: '#fca5a5', tableRowHover: '#250b0b', tableBorder: '#450a0a',
      accent: '#f87171', accentFg: '#170707',
    },
  },
  {
    id: 'mocha',
    name: 'Mocha',
    desc: 'Warm cream cozy · soft rounded shapes',
    design: 'soft',
    light: {
      bg: '#fdf8f3', fg: '#3b2415',
      sidebarBg: '#43230b', sidebarFg: '#e7d4be', sidebarActiveBg: '#78350f', sidebarActiveFg: '#fef3c7',
      topbarBg: '#ffffff', topbarFg: '#3b2415', topbarBorder: '#e7d4be',
      cardBg: '#ffffff', cardFg: '#3b2415', cardBorder: '#e7d4be',
      modalBg: '#ffffff', modalBorder: '#d4b896',
      tabBg: '#f3e8d9', tabActiveBg: '#ffffff', tabActiveFg: '#92400e',
      inputBg: '#ffffff', inputFg: '#3b2415', inputBorder: '#e7d4be', inputFocus: '#92400e',
      buttonBg: '#92400e', buttonFg: '#fef3c7', buttonHover: '#78350f',
      tableHeaderBg: '#fdf8f3', tableHeaderFg: '#78350f', tableRowHover: '#f3e8d9', tableBorder: '#e7d4be',
      accent: '#92400e', accentFg: '#fef3c7',
    },
    dark: {
      bg: '#1c1208', fg: '#e7d4be',
      sidebarBg: '#0e0904', sidebarFg: '#d4b896', sidebarActiveBg: '#43230b', sidebarActiveFg: '#f3e8d9',
      topbarBg: '#1c1208', topbarFg: '#e7d4be', topbarBorder: '#3b2415',
      cardBg: '#1c1208', cardFg: '#e7d4be', cardBorder: '#3b2415',
      modalBg: '#1c1208', modalBorder: '#43230b',
      tabBg: '#0e0904', tabActiveBg: '#1c1208', tabActiveFg: '#d4a373',
      inputBg: '#1c1208', inputFg: '#e7d4be', inputBorder: '#3b2415', inputFocus: '#d4a373',
      buttonBg: '#d4a373', buttonFg: '#1c1208', buttonHover: '#b08858',
      tableHeaderBg: '#1c1208', tableHeaderFg: '#d4b896', tableRowHover: '#2a1d10', tableBorder: '#3b2415',
      accent: '#d4a373', accentFg: '#1c1208',
    },
  },
  {
    id: 'mono',
    name: 'Monochrome',
    desc: 'Brutalist mono · hard shadows, zero radius',
    design: 'brutalist',
    light: {
      bg: '#f5f5f5', fg: '#0a0a0a',
      sidebarBg: '#171717', sidebarFg: '#a3a3a3', sidebarActiveBg: '#262626', sidebarActiveFg: '#ffffff',
      topbarBg: '#ffffff', topbarFg: '#0a0a0a', topbarBorder: '#e5e5e5',
      cardBg: '#ffffff', cardFg: '#0a0a0a', cardBorder: '#e5e5e5',
      modalBg: '#ffffff', modalBorder: '#d4d4d4',
      tabBg: '#f5f5f5', tabActiveBg: '#ffffff', tabActiveFg: '#0a0a0a',
      inputBg: '#ffffff', inputFg: '#0a0a0a', inputBorder: '#e5e5e5', inputFocus: '#0a0a0a',
      buttonBg: '#0a0a0a', buttonFg: '#ffffff', buttonHover: '#262626',
      tableHeaderBg: '#fafafa', tableHeaderFg: '#525252', tableRowHover: '#f5f5f5', tableBorder: '#e5e5e5',
      accent: '#0a0a0a', accentFg: '#ffffff',
    },
    dark: {
      bg: '#0a0a0a', fg: '#fafafa',
      sidebarBg: '#000000', sidebarFg: '#a3a3a3', sidebarActiveBg: '#171717', sidebarActiveFg: '#ffffff',
      topbarBg: '#0a0a0a', topbarFg: '#fafafa', topbarBorder: '#262626',
      cardBg: '#0a0a0a', cardFg: '#fafafa', cardBorder: '#262626',
      modalBg: '#171717', modalBorder: '#404040',
      tabBg: '#0a0a0a', tabActiveBg: '#171717', tabActiveFg: '#fafafa',
      inputBg: '#171717', inputFg: '#fafafa', inputBorder: '#262626', inputFocus: '#fafafa',
      buttonBg: '#fafafa', buttonFg: '#0a0a0a', buttonHover: '#e5e5e5',
      tableHeaderBg: '#171717', tableHeaderFg: '#a3a3a3', tableRowHover: '#262626', tableBorder: '#262626',
      accent: '#fafafa', accentFg: '#0a0a0a',
    },
  },
];

// Sections grouped by component for the per-section pickers in the
// Appearance page. The order here drives the order in the UI.
export const TOKEN_SECTIONS = [
  {
    id: 'page',
    name: 'Page background',
    keys: [
      { key: 'bg', label: 'Background' },
      { key: 'fg', label: 'Text' },
    ],
  },
  {
    id: 'sidebar',
    name: 'Sidebar',
    keys: [
      { key: 'sidebarBg', label: 'Background' },
      { key: 'sidebarFg', label: 'Text' },
      { key: 'sidebarActiveBg', label: 'Active item background' },
      { key: 'sidebarActiveFg', label: 'Active item text' },
    ],
  },
  {
    id: 'topbar',
    name: 'Top bar',
    keys: [
      { key: 'topbarBg', label: 'Background' },
      { key: 'topbarFg', label: 'Text' },
      { key: 'topbarBorder', label: 'Border' },
    ],
  },
  {
    id: 'card',
    name: 'Cards & surfaces',
    keys: [
      { key: 'cardBg', label: 'Background' },
      { key: 'cardFg', label: 'Text' },
      { key: 'cardBorder', label: 'Border' },
    ],
  },
  {
    id: 'modal',
    name: 'Modal / drawer',
    keys: [
      { key: 'modalBg', label: 'Background' },
      { key: 'modalBorder', label: 'Border' },
    ],
  },
  {
    id: 'tab',
    name: 'Tabs',
    keys: [
      { key: 'tabBg', label: 'Inactive tab bg' },
      { key: 'tabActiveBg', label: 'Active tab bg' },
      { key: 'tabActiveFg', label: 'Active tab text' },
    ],
  },
  {
    id: 'input',
    name: 'Form inputs',
    keys: [
      { key: 'inputBg', label: 'Background' },
      { key: 'inputFg', label: 'Text' },
      { key: 'inputBorder', label: 'Border' },
      { key: 'inputFocus', label: 'Focus ring' },
    ],
  },
  {
    id: 'button',
    name: 'Primary buttons',
    keys: [
      { key: 'buttonBg', label: 'Background' },
      { key: 'buttonFg', label: 'Text' },
      { key: 'buttonHover', label: 'Hover' },
    ],
  },
  {
    id: 'table',
    name: 'Tables',
    keys: [
      { key: 'tableHeaderBg', label: 'Header bg' },
      { key: 'tableHeaderFg', label: 'Header text' },
      { key: 'tableRowHover', label: 'Row hover' },
      { key: 'tableBorder', label: 'Border' },
    ],
  },
  {
    id: 'accent',
    name: 'Accent (toast / focus / links)',
    keys: [
      { key: 'accent', label: 'Accent' },
      { key: 'accentFg', label: 'Accent text' },
    ],
  },
];

// All token keys in a flat list — used by the override-merge logic.
export const TOKEN_KEYS = TOKEN_SECTIONS.flatMap((s) => s.keys.map((k) => k.key));

export { PRESETS };

// Resolve the active token map: start from the chosen preset's tokens for
// the active mode, then apply per-key overrides on top.
export function resolveTokens(presetId, mode, overrides = {}) {
  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  const base = preset[mode] || preset.light;
  const modeOverrides = overrides[mode] || {};
  return { ...base, ...modeOverrides };
}

// Resolve the design profile for a preset. Defaults to 'soft' for any
// preset that hasn't declared one (forward-compat).
export function resolveDesign(presetId) {
  const preset = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  const id = preset.design || 'soft';
  return DESIGN_PROFILES[id] || DESIGN_PROFILES.soft;
}

// Convert a token map → flat array of [cssVarName, value] pairs that get
// applied to :root. Var names are kebab-cased token keys.
const VAR_NAMES = {
  bg: '--page-bg', fg: '--page-fg',
  sidebarBg: '--sidebar-bg', sidebarFg: '--sidebar-fg',
  sidebarActiveBg: '--sidebar-active-bg', sidebarActiveFg: '--sidebar-active-fg',
  topbarBg: '--topbar-bg', topbarFg: '--topbar-fg', topbarBorder: '--topbar-border',
  cardBg: '--card-bg', cardFg: '--card-fg', cardBorder: '--card-border',
  modalBg: '--modal-bg', modalBorder: '--modal-border',
  tabBg: '--tab-bg', tabActiveBg: '--tab-active-bg', tabActiveFg: '--tab-active-fg',
  inputBg: '--input-bg', inputFg: '--input-fg', inputBorder: '--input-border', inputFocus: '--input-focus',
  buttonBg: '--button-bg', buttonFg: '--button-fg', buttonHover: '--button-hover',
  tableHeaderBg: '--table-header-bg', tableHeaderFg: '--table-header-fg',
  tableRowHover: '--table-row-hover', tableBorder: '--table-border',
  accent: '--accent', accentFg: '--accent-fg',
};

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export function applyTokensToDocument(tokens) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(tokens)) {
    const varName = VAR_NAMES[key];
    if (varName && value) root.style.setProperty(varName, value);
  }
  // Also expose an `--accent-rgb` triplet so transparent overlays can use
  // rgba(var(--accent-rgb), 0.x) for ring tints.
  if (tokens.accent) {
    const [r, g, b] = hexToRgb(tokens.accent);
    root.style.setProperty('--accent-rgb', `${r}, ${g}, ${b}`);
  }
}

// Apply the design-profile structural CSS variables. Drives radii, shadow
// depth, and vertical density across every component that uses the
// `theme-*` utility classes.
export function applyDesignToDocument(design) {
  if (typeof document === 'undefined' || !design) return;
  const root = document.documentElement;
  root.style.setProperty('--radius-card',   design.radiusCard);
  root.style.setProperty('--radius-button', design.radiusButton);
  root.style.setProperty('--radius-input',  design.radiusInput);
  root.style.setProperty('--radius-modal',  design.radiusModal);
  root.style.setProperty('--shadow-card',   design.shadowCard);
  root.style.setProperty('--shadow-modal',  design.shadowModal);
  root.style.setProperty('--density-y',     design.densityY);
}
