import { useMemo, useRef, useState, useEffect } from 'react';
import { X, Plus, Check, Pipette } from 'lucide-react';
import { COLOR_PALETTE, swatchFor, normalizeHex } from '../lib/colors.js';

/**
 * Pick the colours a product comes in: search the palette, or open the
 * colour wheel and name any shade. The names become the shop's Colour
 * filter and the swatches a shopper picks from under the product image;
 * a hand-picked shade also stores its hex so the swatch matches exactly.
 *
 * value/onChange: array of { name, hex } — hex is '' for palette colours.
 */
export default function ColorPicker({ value = [], onChange, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [customOpen, setCustomOpen] = useState(false);
  const [customHex, setCustomHex] = useState('#4F9CF2');
  const [customName, setCustomName] = useState('');
  const wrapRef = useRef(null);

  useEffect(() => {
    const onClickOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setCustomOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const colors = useMemo(
    () => value.map((c) => (typeof c === 'string' ? { name: c, hex: '' } : c)),
    [value],
  );
  const selected = useMemo(
    () => new Set(colors.map((c) => String(c.name).toLowerCase())),
    [colors],
  );
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COLOR_PALETTE.filter(
      (c) => !selected.has(c.name.toLowerCase()) && (!q || c.name.toLowerCase().includes(q)),
    );
  }, [query, selected]);

  const typed = query.trim();
  const canCreate =
    typed &&
    !selected.has(typed.toLowerCase()) &&
    !COLOR_PALETTE.some((c) => c.name.toLowerCase() === typed.toLowerCase());

  const add = (name, hex = '') => {
    if (!name || selected.has(name.toLowerCase())) return;
    onChange([...colors, { name, hex: normalizeHex(hex) }]);
    setQuery('');
  };
  const remove = (name) => onChange(colors.filter((c) => c.name !== name));

  const addCustom = () => {
    const hex = normalizeHex(customHex);
    const name = customName.trim() || hex;
    if (!hex || selected.has(name.toLowerCase())) return;
    add(name, hex);
    setCustomName('');
    setCustomOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative">
      <div
        onClick={() => !disabled && setOpen(true)}
        className={`flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900 ${
          disabled ? 'opacity-60' : ''
        }`}
      >
        {colors.map((c) => (
          <span
            key={c.name}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600"
          >
            <span
              className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10"
              style={{ background: swatchFor(c.name, c.hex) }}
              aria-hidden
            />
            {c.name}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                remove(c.name);
              }}
              className="rounded hover:bg-slate-200 dark:hover:bg-slate-700"
              aria-label={`Remove ${c.name}`}
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canCreate) {
              e.preventDefault();
              add(typed);
            }
          }}
          placeholder={colors.length ? '' : 'Search a colour…'}
          className="min-w-[110px] flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400 dark:text-slate-200"
        />
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {matches.length === 0 && !canCreate && !customOpen && (
            <div className="px-3 py-2 text-xs text-slate-500">
              {colors.length ? 'Every colour in the list is added.' : 'No colours match.'}
            </div>
          )}
          {matches.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => add(c.name)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span
                className="h-4 w-4 shrink-0 rounded-full ring-1 ring-black/10"
                style={{ background: c.hex }}
                aria-hidden
              />
              <span className="flex-1 text-slate-700 dark:text-slate-200">{c.name}</span>
              <Plus size={12} className="text-slate-400" />
            </button>
          ))}
          {canCreate && (
            <button
              type="button"
              onClick={() => add(typed)}
              className="flex w-full items-center gap-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-emerald-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-emerald-300"
            >
              <Check size={12} />
              Use &quot;{typed}&quot;
            </button>
          )}

          {/* Any shade off the colour wheel, with a name shoppers can read. */}
          <div className="sticky bottom-0 border-t border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
            {!customOpen ? (
              <button
                type="button"
                onClick={() => {
                  setCustomOpen(true);
                  setCustomName(typed);
                }}
                className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Pipette size={13} />
                Pick an exact colour…
              </button>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={normalizeHex(customHex) || '#4F9CF2'}
                    onChange={(e) => setCustomHex(e.target.value)}
                    aria-label="Choose a colour"
                    className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
                  />
                  <input
                    value={customHex}
                    onChange={(e) => setCustomHex(e.target.value)}
                    placeholder="#4F9CF2"
                    aria-label="Colour code"
                    className="w-24 rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs uppercase outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <input
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustom();
                      }
                    }}
                    placeholder="Name it, e.g. Ocean Teal"
                    aria-label="Colour name"
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">
                    Shoppers see the name, so give it a real one — it is the shop&apos;s colour
                    filter too.
                  </p>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCustomOpen(false)}
                      className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={addCustom}
                      disabled={!normalizeHex(customHex)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Add colour
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
