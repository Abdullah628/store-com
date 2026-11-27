import { useEffect, useImperativeHandle, useRef, forwardRef, useState } from 'react';
import { Eraser } from 'lucide-react';

// Lightweight signature pad — HTML5 canvas, supports mouse + touch + pen.
// Exposes `clear()` and `toDataURL()` via forwarded ref. The parent reads
// the data URL when the user clicks Approve.
const SignaturePad = forwardRef(function SignaturePad(
  { width = 480, height = 160, onChange },
  ref,
) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const lastRef = useRef({ x: 0, y: 0 });
  const [isEmpty, setIsEmpty] = useState(true);

  useImperativeHandle(ref, () => ({
    clear: () => {
      const c = canvasRef.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, c.width, c.height);
      // Repaint white background so the exported PNG isn't transparent.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      setIsEmpty(true);
      onChange?.(null);
    },
    toDataURL: () => {
      const c = canvasRef.current;
      return c ? c.toDataURL('image/png') : null;
    },
    isEmpty: () => isEmpty,
  }));

  // Initial paint — white background so the exported PNG has substance and
  // the pen-down strokes show clearly.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#0f172a';
  }, [width, height]);

  const pos = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const t = e.touches?.[0];
    const cx = t ? t.clientX : e.clientX;
    const cy = t ? t.clientY : e.clientY;
    return {
      x: ((cx - rect.left) / rect.width) * c.width,
      y: ((cy - rect.top) / rect.height) * c.height,
    };
  };

  const start = (e) => {
    e.preventDefault();
    drawingRef.current = true;
    lastRef.current = pos(e);
  };
  const move = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const c = canvasRef.current;
    const ctx = c.getContext('2d');
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(lastRef.current.x, lastRef.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastRef.current = p;
    if (isEmpty) setIsEmpty(false);
  };
  const end = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    onChange?.(canvasRef.current?.toDataURL('image/png') || null);
  };

  return (
    <div className="space-y-1.5">
      <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="block w-full touch-none"
          onMouseDown={start}
          onMouseMove={move}
          onMouseUp={end}
          onMouseLeave={end}
          onTouchStart={start}
          onTouchMove={move}
          onTouchEnd={end}
        />
        {isEmpty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
            Sign here with mouse, finger, or pen
          </div>
        )}
      </div>
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span>{isEmpty ? 'Awaiting signature' : 'Signed ✓'}</span>
        <button
          type="button"
          onClick={() => {
            const c = canvasRef.current;
            const ctx = c?.getContext('2d');
            if (!ctx) return;
            ctx.clearRect(0, 0, c.width, c.height);
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, c.width, c.height);
            setIsEmpty(true);
            onChange?.(null);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <Eraser size={11} /> Clear
        </button>
      </div>
    </div>
  );
});

export default SignaturePad;
