import { useMemo, useState } from 'react';
import { Plus, X, Trash2, SlidersHorizontal } from 'lucide-react';

/**
 * The product's filter sections — the groups a shopper sees in the shop's
 * sidebar (Type, Material, …) with the values this product belongs to.
 *
 * Each section is a WooCommerce product attribute: its NAME is the heading
 * in the sidebar and its VALUES are the checkboxes, so "Material" with
 * "Wood" and "Plastic" gives shoppers a Material filter. Colours have
 * their own field (with swatches) and are edited there instead.
 *
 * value/onChange: the product's non-colour attributes, WC shape:
 *   [{ id, name, position, visible, variation, options: [] }]
 * known: [{ name, values: [] }] seen across the catalogue — offered as
 * suggestions so sections and spellings stay consistent.
 */
export default function FilterSectionsEditor({ value = [], onChange, known = [] }) {
  const [newSection, setNewSection] = useState('');
  const sections = value;

  const usedNames = useMemo(
    () => new Set(sections.map((s) => String(s.name || '').toLowerCase())),
    [sections],
  );
  const suggestedSections = useMemo(
    () => known.filter((k) => !usedNames.has(k.name.toLowerCase()) && !/^colou?r$/i.test(k.name)),
    [known, usedNames],
  );

  const update = (index, patch) =>
    onChange(sections.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  const addSection = (name) => {
    const clean = String(name || '').trim();
    if (!clean || usedNames.has(clean.toLowerCase())) return;
    onChange([
      ...sections,
      {
        id: 0, // product-level attribute, not a global taxonomy
        name: clean,
        position: sections.length,
        visible: true, // visible = it shows in the shop's filter sidebar
        variation: false,
        options: [],
      },
    ]);
    setNewSection('');
  };

  const removeSection = (index) => onChange(sections.filter((_, i) => i !== index));

  return (
    <div className="space-y-3">
      {sections.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-slate-500 dark:border-slate-700">
          No filter sections on this product yet. Add one — for example
          &quot;Material&quot; with Wood, Plastic, Cloth.
        </p>
      )}

      {sections.map((section, i) => (
        <SectionCard
          key={`${section.name}-${i}`}
          section={section}
          suggestions={known.find((k) => k.name.toLowerCase() === String(section.name).toLowerCase())?.values || []}
          onChange={(patch) => update(i, patch)}
          onRemove={() => removeSection(i)}
        />
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-[220px] flex-1 items-center gap-1.5">
          <input
            value={newSection}
            onChange={(e) => setNewSection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addSection(newSection);
              }
            }}
            placeholder="New filter section, e.g. Material"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={() => addSection(newSection)}
            disabled={!newSection.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900"
          >
            <Plus size={12} />
            Add section
          </button>
        </div>
      </div>

      {suggestedSections.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <SlidersHorizontal size={11} />
            Already in your shop:
          </span>
          {suggestedSections.map((k) => (
            <button
              key={k.name}
              type="button"
              onClick={() => addSection(k.name)}
              className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300"
            >
              + {k.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SectionCard({ section, suggestions, onChange, onRemove }) {
  const [draft, setDraft] = useState('');
  const options = section.options || [];
  const lower = new Set(options.map((o) => String(o).toLowerCase()));

  const addValue = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean || lower.has(clean.toLowerCase())) return;
    onChange({ options: [...options, clean] });
    setDraft('');
  };
  const removeValue = (opt) => onChange({ options: options.filter((o) => o !== opt) });

  const unusedSuggestions = suggestions.filter((v) => !lower.has(String(v).toLowerCase()));

  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-center gap-2">
        <input
          value={section.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label="Filter section name"
          className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold text-slate-900 outline-none hover:border-slate-200 focus:border-emerald-500 dark:text-slate-100 dark:hover:border-slate-700"
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${section.name} from this product`}
          className="rounded p-1 text-slate-400 hover:bg-rose-500/10 hover:text-rose-600"
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {options.map((opt) => (
          <span
            key={opt}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600"
          >
            {opt}
            <button
              type="button"
              onClick={() => removeValue(opt)}
              aria-label={`Remove ${opt}`}
              className="rounded hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addValue(draft);
            }
          }}
          onBlur={() => addValue(draft)}
          placeholder={options.length ? 'Add value…' : 'e.g. Wood'}
          className="min-w-[110px] flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>

      {unusedSuggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {unusedSuggestions.slice(0, 12).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => addValue(v)}
              className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600 hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300"
            >
              + {v}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
