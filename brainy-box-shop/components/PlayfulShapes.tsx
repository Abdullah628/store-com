/**
 * The scattered playful shapes that flank section headers (around
 * "New Arrivals Product", "Why Choose Brainybox", etc.). Each carries
 * a single-word label and lives at an absolute-positioned spot
 * relative to its parent container.
 *
 * The component is purely decorative — `aria-hidden` so screen
 * readers skip it. Six shapes in the design — keep their sizes /
 * colours in the same earthy family as `theme.colors.playful` in
 * the Tailwind config.
 */

type Shape = {
  kind: 'star4' | 'star5' | 'blob' | 'circle' | 'triangle' | 'pill';
  color: string;
  label?: string;
  className: string; // absolute positioning + rotate
  sizeClass?: string;
};

const SHAPES: Shape[] = [
  {
    kind: 'star4',
    color: '#D3D3D3',
    label: 'Book',
    className: 'left-0 top-2 -rotate-12',
    sizeClass: 'h-24 w-24',
  },
  {
    kind: 'blob',
    color: '#C95A3A',
    label: 'Kids',
    className: 'left-[12%] top-20 rotate-6',
    sizeClass: 'h-24 w-24',
  },
  {
    kind: 'circle',
    color: '#D69447',
    label: 'Playful',
    className: 'left-[28%] top-4',
    sizeClass: 'h-20 w-20',
  },
  {
    kind: 'star5',
    color: '#9EC1D0',
    label: 'Toys',
    className: 'right-[18%] top-12 rotate-12',
    sizeClass: 'h-24 w-24',
  },
  {
    kind: 'pill',
    color: '#A8C8B4',
    label: 'Shop Now',
    className: 'right-[6%] top-0 -rotate-12',
    sizeClass: 'h-12 w-32',
  },
  {
    kind: 'triangle',
    color: '#C95A3A',
    label: 'Kids',
    className: 'right-0 top-16 rotate-6',
    sizeClass: 'h-24 w-24',
  },
];

export default function PlayfulShapes() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 hidden opacity-60 lg:block"
    >
      {SHAPES.map((s, i) => (
        <ShapeNode key={i} shape={s} />
      ))}
    </div>
  );
}

function ShapeNode({ shape }: { shape: Shape }) {
  return (
    <div className={`absolute ${shape.className} ${shape.sizeClass || ''}`}>
      <Glyph kind={shape.kind} color={shape.color} />
      {shape.label && (
        <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-white drop-shadow">
          {shape.label}
        </span>
      )}
    </div>
  );
}

function Glyph({ kind, color }: { kind: Shape['kind']; color: string }) {
  if (kind === 'circle') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <circle cx="50" cy="50" r="48" fill={color} />
      </svg>
    );
  }
  if (kind === 'triangle') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path d="M50 8 L92 88 L8 88 Z" fill={color} />
      </svg>
    );
  }
  if (kind === 'pill') {
    return (
      <svg viewBox="0 0 200 80" className="h-full w-full">
        <rect x="2" y="2" rx="40" ry="40" width="196" height="76" fill={color} />
      </svg>
    );
  }
  if (kind === 'star4') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path
          d="M50 4 C 60 40, 60 40, 96 50 C 60 60, 60 60, 50 96 C 40 60, 40 60, 4 50 C 40 40, 40 40, 50 4 Z"
          fill={color}
        />
      </svg>
    );
  }
  if (kind === 'star5') {
    return (
      <svg viewBox="0 0 100 100" className="h-full w-full">
        <path
          d="M50 5 L61 38 L96 38 L67 58 L78 92 L50 71 L22 92 L33 58 L4 38 L39 38 Z"
          fill={color}
        />
      </svg>
    );
  }
  // blob — splat-style organic shape
  return (
    <svg viewBox="0 0 100 100" className="h-full w-full">
      <path
        d="M50 6 C 70 6, 90 24, 92 50 C 96 70, 76 92, 56 92 C 36 92, 8 80, 8 56 C 4 30, 28 6, 50 6 Z"
        fill={color}
      />
    </svg>
  );
}
