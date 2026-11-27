// Mini visual previews for each per-component design. Used in the
// Appearance page's design picker so users can SEE what each design
// looks like before applying it.
//
// Every preview renders a representative artefact (a tiny sidebar, a
// pretend button, a fake card) styled with the exact properties the
// real design would use. Colours are pulled from the active theme
// tokens so previews always match the user's palette.

const SAMPLE_TOKENS = {
  // Used only when no theme tokens are available (e.g. tests). The real
  // previews receive the active `tokens` map from useTheme() and these
  // are mostly fallbacks.
  bg: '#ffffff',
  fg: '#0f172a',
  sidebarBg: '#0f172a',
  sidebarFg: '#cbd5e1',
  sidebarActiveBg: '#1e293b',
  sidebarActiveFg: '#34d399',
  topbarBg: '#ffffff',
  topbarBorder: '#e2e8f0',
  cardBg: '#ffffff',
  cardBorder: '#e2e8f0',
  inputBg: '#ffffff',
  inputBorder: '#e2e8f0',
  inputFg: '#0f172a',
  buttonBg: '#10b981',
  buttonFg: '#ffffff',
  accent: '#10b981',
  accentFg: '#ffffff',
  tableHeaderBg: '#f8fafc',
  tableHeaderFg: '#64748b',
  tableRowHover: '#f1f5f9',
  tableBorder: '#e2e8f0',
};

export default function DesignPreview({ component, design, tokens }) {
  const t = { ...SAMPLE_TOKENS, ...(tokens || {}) };
  const v = design?.vars || {};
  switch (component) {
    case 'sidebar':
      return <SidebarPreview v={v} t={t} />;
    case 'topbar':
      return <TopbarPreview v={v} t={t} />;
    case 'card':
      return <CardPreview v={v} t={t} />;
    case 'modal':
      return <ModalPreview v={v} t={t} />;
    case 'tab':
      return <TabPreview v={v} t={t} />;
    case 'input':
      return <InputPreview v={v} t={t} />;
    case 'button':
      return <ButtonPreview v={v} t={t} />;
    case 'table':
      return <TablePreview v={v} t={t} />;
    case 'pagination':
      return <PaginationPreview v={v} t={t} />;
    default:
      return null;
  }
}

// ─── Sidebar ─────────────────────────────────────────────────────────────
function SidebarPreview({ v, t }) {
  // Tiny vertical strip with 3 items; active item rendered per style.
  const items = [false, true, false];
  const bgIsGradient = v.style === 'gradient';
  return (
    <div
      style={{
        width: 56,
        height: 72,
        background: bgIsGradient
          ? `linear-gradient(180deg, ${t.sidebarBg}, ${t.sidebarActiveBg})`
          : v.style === 'minimal'
            ? 'transparent'
            : t.sidebarBg,
        borderRadius: v.radius,
        padding: `${parseInt(v.padding, 10) / 3}px ${parseInt(v.padding, 10) / 4}px`,
        boxShadow: v.shadow,
        border: v.style === 'minimal' ? `1px dashed ${t.cardBorder}` : 'none',
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
      }}
    >
      {items.map((active, i) => (
        <SidebarItemMini key={i} active={active} v={v} t={t} />
      ))}
    </div>
  );
}
function SidebarItemMini({ active, v, t }) {
  const baseStyle = {
    height: 8,
    borderRadius: v.itemRadius,
    display: 'flex',
    alignItems: 'center',
    paddingLeft: v.itemStyle === 'stripe' ? 4 : 3,
    position: 'relative',
  };
  if (active && v.itemStyle === 'stripe') {
    return (
      <div style={{ ...baseStyle, background: 'transparent' }}>
        <span
          style={{
            position: 'absolute',
            left: 0,
            top: 1,
            bottom: 1,
            width: 2,
            background: t.sidebarActiveFg,
            borderRadius: 1,
          }}
        />
        <span
          style={{ width: 14, height: 2, background: t.sidebarActiveFg, borderRadius: 1 }}
        />
      </div>
    );
  }
  if (active && v.itemStyle === 'underline') {
    return (
      <div
        style={{
          ...baseStyle,
          background: 'transparent',
          borderBottom: `1px solid ${t.sidebarActiveFg}`,
        }}
      >
        <span
          style={{ width: 14, height: 2, background: t.sidebarActiveFg, borderRadius: 1 }}
        />
      </div>
    );
  }
  return (
    <div
      style={{
        ...baseStyle,
        background: active ? t.sidebarActiveBg : 'transparent',
      }}
    >
      <span
        style={{
          width: 14,
          height: 2,
          background: active ? t.sidebarActiveFg : t.sidebarFg,
          opacity: active ? 1 : 0.55,
          borderRadius: 1,
        }}
      />
    </div>
  );
}

// ─── Topbar ──────────────────────────────────────────────────────────────
function TopbarPreview({ v, t }) {
  const hasStrip = v.style === 'strip';
  return (
    <div
      style={{
        width: 96,
        height: 28,
        background:
          v.style === 'minimal' || v.style === 'pill'
            ? 'transparent'
            : v.style === 'glass'
              ? `${t.topbarBg}88`
              : t.topbarBg,
        borderRadius: v.radius,
        boxShadow: v.shadow,
        borderBottom:
          v.border !== '0px' && !hasStrip
            ? `${v.border} solid ${t.topbarBorder}`
            : 'none',
        position: 'relative',
        padding: '6px 8px',
        backdropFilter: v.style === 'glass' ? 'blur(4px)' : undefined,
      }}
    >
      {hasStrip && (
        <span
          style={{
            position: 'absolute',
            inset: '0 0 auto 0',
            height: 3,
            background: t.accent,
            borderRadius: `${v.radius} ${v.radius} 0 0`,
          }}
        />
      )}
      <div
        style={{
          height: 4,
          width: 28,
          background: t.fg,
          opacity: 0.5,
          borderRadius: 1,
        }}
      />
    </div>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────
function CardPreview({ v, t }) {
  return (
    <div
      style={{
        width: 96,
        height: 70,
        background: v.style === 'glass' ? `${t.cardBg}cc` : t.cardBg,
        borderRadius: v.radius,
        border:
          v.style === 'elevated' || v.style === 'neumorphic'
            ? 'none'
            : `${v.border} solid ${t.cardBorder}`,
        boxShadow: v.shadow,
        padding: 6,
        backdropFilter: v.style === 'glass' ? 'blur(6px)' : undefined,
      }}
    >
      <div
        style={{ height: 5, width: 38, background: t.fg, opacity: 0.7, borderRadius: 1 }}
      />
      <div
        style={{ marginTop: 6, height: 3, width: 60, background: t.fg, opacity: 0.35, borderRadius: 1 }}
      />
      <div
        style={{ marginTop: 3, height: 3, width: 48, background: t.fg, opacity: 0.35, borderRadius: 1 }}
      />
    </div>
  );
}

// ─── Modal ───────────────────────────────────────────────────────────────
function ModalPreview({ v, t }) {
  return (
    <div
      style={{
        width: 96,
        height: 70,
        background: '#94a3b8',
        opacity: 0.15,
        borderRadius: 6,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 14,
          top: 12,
          width: 68,
          height: 44,
          background: t.cardBg,
          opacity: 1,
          borderRadius: v.radius,
          boxShadow: v.shadow,
          border: `1px solid ${t.cardBorder}`,
        }}
      />
    </div>
  );
}

// ─── Tab ─────────────────────────────────────────────────────────────────
function TabPreview({ v, t }) {
  const labels = ['One', 'Two'];
  if (v.style === 'underline' || v.style === 'stripe') {
    return (
      <div style={{ width: 96, height: 28, display: 'flex', gap: 4, alignItems: 'flex-end' }}>
        {labels.map((l, i) => (
          <div
            key={l}
            style={{
              fontSize: 8,
              padding: '3px 4px',
              color: i === 0 ? t.accent : t.fg,
              opacity: i === 0 ? 1 : 0.6,
              borderBottom:
                v.style === 'underline' && i === 0
                  ? `2px solid ${t.accent}`
                  : 'none',
              borderLeft:
                v.style === 'stripe' && i === 0 ? `2px solid ${t.accent}` : 'none',
              paddingLeft: v.style === 'stripe' && i === 0 ? 6 : 4,
            }}
          >
            {l}
          </div>
        ))}
      </div>
    );
  }
  if (v.style === 'segmented') {
    return (
      <div
        style={{
          width: 96,
          height: 22,
          display: 'flex',
          border: `1px solid ${t.cardBorder}`,
          borderRadius: v.radius,
          overflow: 'hidden',
        }}
      >
        {labels.map((l, i) => (
          <div
            key={l}
            style={{
              flex: 1,
              fontSize: 8,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: i === 0 ? t.accent : 'transparent',
              color: i === 0 ? t.accentFg : t.fg,
              borderRight: i === 0 ? `1px solid ${t.cardBorder}` : 'none',
            }}
          >
            {l}
          </div>
        ))}
      </div>
    );
  }
  // pill / soft / boxed
  return (
    <div style={{ width: 96, height: 22, display: 'flex', gap: 4 }}>
      {labels.map((l, i) => (
        <div
          key={l}
          style={{
            fontSize: 8,
            padding: v.padding || '4px 8px',
            borderRadius: v.radius,
            background: i === 0 ? t.accent : 'transparent',
            color: i === 0 ? t.accentFg : t.fg,
            opacity: i === 0 ? 1 : 0.6,
            border: i === 0 ? 'none' : `1px solid ${t.cardBorder}`,
          }}
        >
          {l}
        </div>
      ))}
    </div>
  );
}

// ─── Input ───────────────────────────────────────────────────────────────
function InputPreview({ v, t }) {
  if (v.style === 'underline') {
    return (
      <div style={{ width: 96, height: 22, display: 'flex', alignItems: 'center' }}>
        <div
          style={{
            width: '100%',
            borderBottom: `1.5px solid ${t.inputBorder}`,
            paddingBottom: 3,
            fontSize: 8,
            color: t.inputFg,
            opacity: 0.6,
          }}
        >
          input
        </div>
      </div>
    );
  }
  const filled = v.style === 'filled' || v.style === 'ghost';
  return (
    <div
      style={{
        width: 96,
        height: 22,
        background: filled ? `${t.accent}22` : t.inputBg,
        border: filled ? 'none' : `1px solid ${t.inputBorder}`,
        borderRadius: v.radius,
        padding: '4px 8px',
        fontSize: 8,
        color: t.inputFg,
        opacity: 0.7,
        display: 'flex',
        alignItems: 'center',
      }}
    >
      input
    </div>
  );
}

// ─── Button ──────────────────────────────────────────────────────────────
function ButtonPreview({ v, t }) {
  const style = v.style;
  const baseStyle = {
    fontSize: 9,
    fontWeight: 600,
    padding: v.padding || '6px 12px',
    borderRadius: v.radius,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: v.shadow,
  };
  let bg = t.buttonBg;
  let fg = t.buttonFg;
  let border = 'none';
  if (style === 'outlined') {
    bg = 'transparent';
    fg = t.buttonBg;
    border = `1.5px solid ${t.buttonBg}`;
  } else if (style === 'soft') {
    bg = `${t.accent}22`;
    fg = t.buttonBg;
  } else if (style === 'ghost') {
    bg = 'transparent';
    fg = t.buttonBg;
  } else if (style === 'gradient') {
    bg = `linear-gradient(135deg, ${t.buttonBg}, ${t.accent})`;
  }
  return (
    <div
      style={{
        ...baseStyle,
        background: bg,
        color: fg,
        border,
      }}
    >
      Button
    </div>
  );
}

// ─── Table ───────────────────────────────────────────────────────────────
function TablePreview({ v, t }) {
  const style = v.style;
  if (style === 'cards') {
    return (
      <div style={{ width: 96, display: 'flex', flexDirection: 'column', gap: 3 }}>
        {[0, 1].map((i) => (
          <div
            key={i}
            style={{
              height: 12,
              borderRadius: 4,
              background: t.cardBg,
              border: `1px solid ${t.cardBorder}`,
              boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}
          />
        ))}
      </div>
    );
  }
  return (
    <div style={{ width: 96, display: 'flex', flexDirection: 'column' }}>
      <div
        style={{
          fontSize: 7,
          fontWeight: 700,
          color: t.tableHeaderFg,
          background: t.tableHeaderBg,
          padding: '3px 5px',
          borderBottom: `${v.headerBorder} solid ${t.tableBorder}`,
          letterSpacing: '0.08em',
        }}
      >
        HEAD
      </div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            height: 10,
            background:
              v.stripeOpacity > 0 && i % 2 === 1
                ? `rgba(0,0,0,${v.stripeOpacity})`
                : 'transparent',
            borderBottom:
              v.rowBorderWidth !== '0px'
                ? `${v.rowBorderWidth} solid ${t.tableBorder}`
                : 'none',
          }}
        />
      ))}
    </div>
  );
}

// ─── Pagination ──────────────────────────────────────────────────────────
function PaginationPreview({ v, t }) {
  const style = v.style;
  const chip = (label, active) => (
    <span
      key={label}
      style={{
        fontSize: 8,
        padding: '3px 6px',
        borderRadius: v.radius,
        background: active ? t.accent : 'transparent',
        color: active ? t.accentFg : t.fg,
        border: active ? 'none' : `1px solid ${t.cardBorder}`,
        opacity: active ? 1 : 0.7,
      }}
    >
      {label}
    </span>
  );
  if (style === 'arrows') {
    return (
      <div style={{ display: 'flex', gap: v.gap, alignItems: 'center', fontSize: 9 }}>
        {chip('←', false)} <span style={{ fontSize: 9 }}>2 / 8</span> {chip('→', false)}
      </div>
    );
  }
  if (style === 'compact') {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          padding: '3px 8px',
          fontSize: 9,
          borderRadius: v.radius,
          border: `1px solid ${t.cardBorder}`,
        }}
      >
        2 / 8
      </div>
    );
  }
  if (style === 'dots') {
    return (
      <div style={{ display: 'flex', gap: v.gap, alignItems: 'center' }}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            style={{
              width: 6,
              height: 6,
              borderRadius: 9999,
              background: i === 1 ? t.accent : t.cardBorder,
            }}
          />
        ))}
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', gap: v.gap, alignItems: 'center' }}>
      {chip('1', false)}
      {chip('2', true)}
      {chip('3', false)}
    </div>
  );
}
