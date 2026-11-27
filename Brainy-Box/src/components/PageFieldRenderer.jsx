import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Upload,
  Search,
  X,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Link2,
  HardDriveDownload,
  Sparkles,
  Maximize2,
  Monitor,
} from 'lucide-react';
import RichTextEditor from './RichTextEditor.jsx';
import Spinner from './Spinner.jsx';
import ImageLightbox from './ImageLightbox.jsx';
import { useToast } from './Toast.jsx';
import {
  fetchProducts,
  fetchProductCategories,
  fetchAgePages,
  uploadPageImage,
  importPageImage,
  deletePageImage,
  resolveAssetUrl,
  writePageCopy,
  translateFieldToBangla,
} from '../api/client.js';
import {
  googleDriveConfigured,
  dropboxConfigured,
  openGoogleDrivePicker,
  openDropboxChooser,
} from '../lib/cloudPickers.js';

/**
 * Renders one section of a page editor — a card with the section
 * title up top and each field below. Field type drives which input
 * component renders (text / textarea / image / richtext / url /
 * select / color / repeater).
 *
 * Repeater fields are recursive: each item is a mini object with
 * its own fields drawn from the schema's `item.fields` array. We
 * render add / remove / reorder controls for them.
 *
 * Pure presentational — parent owns the data + commits the save.
 */
export default function PageFieldSection({
  section,
  value,
  onChange,
  pageTitle = '',
  // Bangla mode: when true, this section edits the বাংলা variant and each
  // text field shows a "Generate Bangla" button that reads the matching
  // ENGLISH value from `enValue` (same shape) as the source.
  bnMode = false,
  enValue = null,
}) {
  function setField(key, v) {
    onChange({ ...value, [key]: v });
  }

  const aiContext = { pageTitle, sectionTitle: section.title };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <h4 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
        {section.title}
        {bnMode && (
          <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600 ring-1 ring-indigo-500/30 dark:text-indigo-300">
            বাংলা
          </span>
        )}
      </h4>
      <div className="space-y-4">
        {section.fields.map((field) => (
          <FieldRow
            key={field.key}
            field={field}
            value={value?.[field.key]}
            siblings={value}
            onChange={(v) => setField(field.key, v)}
            aiContext={aiContext}
            bnMode={bnMode}
            enValue={enValue?.[field.key]}
          />
        ))}
      </div>
    </div>
  );
}

function FieldRow({ field, value, siblings, onChange, aiContext, bnMode, enValue }) {
  const aiable = ['text', 'textarea', 'richtext'].includes(field.type);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
          {field.label}
        </label>
        {aiable &&
          (bnMode ? (
            <BanglaWriteButton
              field={field}
              enValue={enValue}
              value={value}
              onChange={onChange}
              context={aiContext}
            />
          ) : (
            <AiWriteButton
              field={field}
              value={value}
              onChange={onChange}
              context={aiContext}
            />
          ))}
      </div>
      {/* In Bangla mode, show the English source for reference. */}
      {bnMode && aiable && typeof enValue === 'string' && enValue.trim() && (
        <p className="mb-1 line-clamp-2 rounded bg-slate-50 px-2 py-1 text-[10px] text-slate-500 dark:bg-slate-800/60">
          EN: {enValue.replace(/<[^>]+>/g, ' ').trim()}
        </p>
      )}
      <FieldControl
        field={field}
        value={value}
        siblings={siblings}
        onChange={onChange}
        aiContext={aiContext}
        bnMode={bnMode}
        enValue={enValue}
      />
      {field.help && !bnMode && (
        <p className="mt-1 text-[11px] text-slate-500">{field.help}</p>
      )}
    </div>
  );
}

/* ─── "AI Bangla" dropdown — SEO Bangla generated from the English
       source (or fresh when English is empty), with an optional
       instruction box. Mirrors the English AiWriteButton UX. ─── */

function BanglaWriteButton({ field, enValue, value, onChange, context }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const source = typeof enValue === 'string' ? enValue.trim() : '';
  const hasBn = typeof value === 'string' && value.trim().length > 0;

  async function generate() {
    setLoading(true);
    try {
      const { text } = await translateFieldToBangla({
        pageTitle: context?.pageTitle || '',
        sectionTitle: context?.sectionTitle || '',
        fieldLabel: field.label,
        fieldType: field.type,
        // Read the SAME field's English value as the source. When English
        // is empty the backend writes fresh Bangla SEO content instead.
        text: source,
        instruction: instruction.trim(),
      });
      if (text) {
        onChange(text);
        setOpen(false);
        setInstruction('');
        toast.success('Bangla generated — review and edit as needed.');
      } else {
        toast.error('The AI returned nothing. Try again.');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || 'Bangla generation failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Generate SEO-friendly Bangla (from the English text when present)"
        className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300"
      >
        <Sparkles size={11} /> {hasBn ? 'Redo বাংলা' : 'AI বাংলা'}
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-20 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <p className="mb-2 text-[11px] text-slate-500">
              {source
                ? 'Generates Bangla from the English text of this field.'
                : 'No English text — the AI will write fresh Bangla SEO copy.'}
            </p>
            {source && (
              <p className="mb-2 line-clamp-3 rounded bg-slate-50 px-2 py-1 text-[10px] text-slate-500 dark:bg-slate-800/60">
                EN: {source.replace(/<[^>]+>/g, ' ').trim()}
              </p>
            )}
            <textarea
              rows={2}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Optional: extra instruction (tone, keywords…)"
              className="mb-2 w-full rounded border border-slate-200 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={generate}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {loading ? <Spinner size={10} /> : <Sparkles size={11} />}
                {loading ? 'Writing…' : 'Generate'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ─────────── AI "write with AI" button (text/textarea/richtext) ─────────── */

function AiWriteButton({ field, value, onChange, context }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const hasText = typeof value === 'string' && value.trim().length > 0;

  async function generate() {
    setLoading(true);
    try {
      const { text } = await writePageCopy({
        pageTitle: context?.pageTitle || '',
        sectionTitle: context?.sectionTitle || '',
        fieldLabel: field.label,
        fieldType: field.type,
        current: typeof value === 'string' ? value : '',
        instruction: instruction.trim(),
      });
      if (text) {
        onChange(text);
        setOpen(false);
        setInstruction('');
        toast.success('Copy generated — review and edit as needed.');
      } else {
        toast.error('The AI returned nothing. Try again.');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || 'AI write failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Write or improve this with AI"
        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
      >
        <Sparkles size={11} /> AI
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-7 z-20 w-72 rounded-lg border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <p className="mb-2 text-[11px] font-medium text-slate-500">
              {hasText ? 'Improve this copy, or' : 'Write this copy'} — add an
              optional instruction:
            </p>
            <textarea
              rows={2}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="e.g. friendlier tone, mention free shipping…"
              className={inputCls + ' text-xs'}
            />
            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={generate}
                disabled={loading}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? <Spinner size={11} /> : <Sparkles size={11} />}
                {hasText ? 'Improve' : 'Generate'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function FieldControl({ field, value, siblings, onChange, aiContext, bnMode, enValue }) {
  switch (field.type) {
    case 'textarea':
      return (
        <textarea
          rows={4}
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls}
        />
      );
    case 'richtext':
      return (
        <div className="rounded-md border border-slate-200 dark:border-slate-700">
          <RichTextEditor value={value || ''} onChange={onChange} />
        </div>
      );
    case 'image':
      return (
        <ImageField
          value={value || ''}
          onChange={onChange}
          // `fallbackFrom` names a sibling field whose image is used when
          // this one is empty (e.g. a slide's mobile image falls back to
          // its desktop image). The storefront does the same, so what the
          // editor previews here is exactly what phones get.
          fallback={field.fallbackFrom ? siblings?.[field.fallbackFrom] || '' : ''}
        />
      );
    case 'url':
      return (
        <input
          type="url"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://… or /path"
          className={inputCls}
        />
      );
    case 'color':
      return (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={value || '#000000'}
            onChange={(e) => onChange(e.target.value)}
            className="h-9 w-12 cursor-pointer rounded border border-slate-200"
          />
          <input
            type="text"
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder="#0F0F0F"
            className={inputCls + ' flex-1'}
          />
        </div>
      );
    case 'select':
      return (
        <select
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls}
        >
          {(field.options || []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case 'repeater':
      return (
        <RepeaterField
          field={field}
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
          aiContext={aiContext}
          bnMode={bnMode}
          enValue={Array.isArray(enValue) ? enValue : []}
        />
      );
    case 'products':
      return (
        <ProductPickerField
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
        />
      );
    case 'categories':
      return (
        <CategoryPickerField
          value={Array.isArray(value) ? value : []}
          onChange={onChange}
          emptyText={field.emptyText}
        />
      );
    case 'agePage':
      return <AgePageField value={value} onChange={onChange} />;
    case 'toggle':
      return <ToggleField field={field} value={value} onChange={onChange} />;
    case 'text':
    default:
      return (
        <input
          type="text"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          className={inputCls}
        />
      );
  }
}

/* ─────────── Repeater ─────────── */

function RepeaterField({ field, value, onChange, aiContext, bnMode, enValue }) {
  const itemFields = field.item?.fields || [];
  const enItems = Array.isArray(enValue) ? enValue : [];

  // In Bangla mode we mirror the ENGLISH structure so the merchant sees
  // exactly the same items (same count/order) and can generate Bangla for
  // each. The displayed rows are max(Bangla rows, English rows); any row
  // beyond the saved Bangla array is a blank placeholder that becomes real
  // as soon as it's edited/generated.
  const rowCount = bnMode ? Math.max(value.length, enItems.length) : value.length;
  const rows = Array.from({ length: rowCount }, (_, i) => value[i] || {});

  function blankItem() {
    const fresh = {};
    for (const f of itemFields) fresh[f.key] = f.default ?? '';
    return fresh;
  }

  function addItem() {
    onChange([...value, blankItem()]);
  }

  function removeItem(i) {
    onChange(value.filter((_, idx) => idx !== i));
  }

  function updateItem(i, key, v) {
    // Grow the array to index i if this is a mirrored placeholder row that
    // hasn't been persisted yet (Bangla mode), so edits land on the right
    // index.
    const next = [...value];
    while (next.length <= i) next.push(blankItem());
    next[i] = { ...next[i], [key]: v };
    onChange(next);
  }

  return (
    <div className="space-y-3">
      {rowCount === 0 && (
        <p className="rounded border border-dashed border-slate-300 px-3 py-4 text-center text-[11px] text-slate-400">
          No items yet.
        </p>
      )}
      {rows.map((row, i) => {
        const enRow = enItems[i] || {};
        return (
          <div
            key={i}
            className="space-y-2 rounded-md border border-slate-200 p-3 dark:border-slate-700"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                #{i + 1}
              </span>
              {/* In Bangla mode, mirrored rows track the English list — hide
                  remove there so the two lists don't drift apart. */}
              {!bnMode && (
                <button
                  type="button"
                  onClick={() => removeItem(i)}
                  className="text-slate-400 hover:text-rose-500"
                  aria-label="Remove"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
            {itemFields.map((sub) => (
              <FieldRow
                key={sub.key}
                field={sub}
                value={row[sub.key]}
                siblings={row}
                onChange={(v) => updateItem(i, sub.key, v)}
                aiContext={
                  aiContext
                    ? { ...aiContext, sectionTitle: `${aiContext.sectionTitle} — ${field.label}` }
                    : undefined
                }
                bnMode={bnMode}
                enValue={enRow[sub.key]}
              />
            ))}
          </div>
        );
      })}
      {/* Adding items is done on the English side; Bangla mirrors it. */}
      {!bnMode && (
        <button
          type="button"
          onClick={addItem}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
        >
          <Plus size={12} /> Add item
        </button>
      )}
    </div>
  );
}

/* ─────────── Image picker ─────────── */

// An image field value is `<url>` (cover, centered, the default) or
// `<url>#fit=contain` / `<url>#pos=<x>_<y>` / `<url>#scale=<pct>` (any
// combination). The hash carries the cover/contain choice, a focal point
// (0-100 %) the merchant sets by dragging, and a display SIZE multiplier
// (50-150 %) so the storefront shows the image larger / smaller.
function clampPct(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 50;
}
// Display-size multiplier as a percentage. Clamped to a sane 50-150 %
// range; defaults to 100 (no scaling).
function clampScale(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(150, Math.max(50, Math.round(v))) : 100;
}
function parseImageValue(v) {
  const s = String(v || '');
  const i = s.indexOf('#');
  if (i === -1) return { url: s, fit: 'cover', posX: 50, posY: 50, scale: 100 };
  const url = s.slice(0, i);
  const params = new URLSearchParams(s.slice(i + 1));
  const fit = params.get('fit') === 'contain' ? 'contain' : 'cover';
  let posX = 50;
  let posY = 50;
  const pos = params.get('pos');
  if (pos) {
    const [x, y] = pos.split('_');
    posX = clampPct(x);
    posY = clampPct(y);
  }
  const scale = params.has('scale') ? clampScale(params.get('scale')) : 100;
  return { url, fit, posX, posY, scale };
}
function joinImageValue(url, fit, posX = 50, posY = 50, scale = 100) {
  if (!url) return '';
  const parts = [];
  if (fit === 'contain') parts.push('fit=contain');
  // Focal point only matters for cover (the only mode that crops).
  if (fit !== 'contain' && (Math.round(posX) !== 50 || Math.round(posY) !== 50)) {
    parts.push(`pos=${Math.round(posX)}_${Math.round(posY)}`);
  }
  // Only emit scale when it differs from the 100 % default.
  const sc = clampScale(scale);
  if (sc !== 100) parts.push(`scale=${sc}`);
  return parts.length ? `${url}#${parts.join('&')}` : url;
}

// Draggable focal-point preview. For "Cover" images, dragging the dot
// (or clicking anywhere) sets where the crop centres — exactly what the
// storefront shows. For "Contain" the whole image is visible, so there's
// nothing to position.
function FocalPreview({ src, fit, posX, posY, scale = 100, onPos }) {
  const ref = useRef(null);
  const [dragging, setDragging] = useState(false);
  const isCover = fit !== 'contain';
  const scaled = Number(scale) !== 100;

  function applyFromEvent(e) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = clampPct(((e.clientX - r.left) / r.width) * 100);
    const y = clampPct(((e.clientY - r.top) / r.height) * 100);
    onPos(Math.round(x), Math.round(y));
  }

  return (
    <div
      ref={ref}
      className={`relative h-40 w-full select-none ${isCover ? 'cursor-crosshair' : ''}`}
      onPointerDown={(e) => {
        if (!isCover) return;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        applyFromEvent(e);
      }}
      onPointerMove={(e) => dragging && applyFromEvent(e)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        draggable={false}
        className={`h-full w-full ${isCover ? 'object-cover' : 'object-contain'}`}
        style={{
          ...(isCover ? { objectPosition: `${posX}% ${posY}%` } : {}),
          // Mirror the storefront: the display-size multiplier scales the
          // image within its slot (contain-mode only — cover already fills).
          ...(scaled && !isCover
            ? { transform: `scale(${Number(scale) / 100})` }
            : {}),
        }}
        onError={(e) => {
          e.currentTarget.style.visibility = 'hidden';
        }}
      />
      {isCover && (
        <>
          <span
            className="pointer-events-none absolute z-10 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-500/70 shadow-[0_0_0_2px_rgba(0,0,0,0.3)]"
            style={{ left: `${posX}%`, top: `${posY}%` }}
          />
          <span className="pointer-events-none absolute left-2 top-2 z-10 rounded bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white">
            Drag to set focus
          </span>
        </>
      )}
    </div>
  );
}

function ImageField({ value, onChange, fallback = '' }) {
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const toast = useToast();
  const inputRef = useRef(null);

  const { url: imgUrl, fit, posX, posY, scale } = parseImageValue(value);
  // Shown when this field is empty but a sibling supplies a default — the
  // desktop image standing in for an unset mobile one. It is displayed,
  // not copied: copying would freeze a snapshot, so replacing the desktop
  // photo later would leave phones on the old one. Left unset, the mobile
  // slot keeps tracking the desktop image until a dedicated one is added.
  const fallbackUrl = !value && fallback ? parseImageValue(fallback).url : '';

  // Re-host a remote image (direct link or Drive/Dropbox/OneDrive share
  // link) onto our server, then set it on the field — keeping the
  // current fit. `extra` carries the Google picker's OAuth token + id.
  async function importFromLink(url, extra = {}) {
    if (!url && !extra.fileId) return;
    setImporting(true);
    try {
      const { url: stored } = await importPageImage({ url, ...extra });
      if (imgUrl && imgUrl !== stored && imgUrl.startsWith('/api/uploads/')) {
        deletePageImage(imgUrl).catch(() => {});
      }
      onChange(joinImageValue(stored, fit, posX, posY, scale));
      setLinkInput('');
      toast.success('Image imported.');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || 'Import failed.');
    } finally {
      setImporting(false);
    }
  }

  async function pickGoogleDrive() {
    try {
      const picked = await openGoogleDrivePicker();
      if (picked) await importFromLink(picked.url, { token: picked.token, fileId: picked.id });
    } catch (err) {
      toast.error(err.message || 'Google Drive picker failed.');
    }
  }

  async function pickDropbox() {
    try {
      const picked = await openDropboxChooser();
      if (picked) await importFromLink(picked.url);
    } catch (err) {
      toast.error(err.message || 'Dropbox chooser failed.');
    }
  }

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast.error('Please choose an image file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Image must be under 8 MB.');
      return;
    }
    setUploading(true);
    try {
      const { url } = await uploadPageImage(file);
      // Replacing an existing upload? Clean up the old file.
      if (imgUrl && imgUrl !== url && imgUrl.startsWith('/api/uploads/')) {
        deletePageImage(imgUrl).catch(() => {});
      }
      onChange(joinImageValue(url, fit, posX, posY, scale)); // keep fit + focal point + size
      toast.success('Image uploaded.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  // Clear the field and, when the image was uploaded to our server,
  // delete the file too (best-effort — external URLs are left alone).
  function clearImage() {
    const prev = imgUrl;
    onChange('');
    if (prev && prev.startsWith('/api/uploads/')) {
      deletePageImage(prev).catch(() => {});
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Option 1 — paste an image link */}
      <div className="flex gap-2">
        <input
          type="url"
          value={imgUrl}
          onChange={(e) => onChange(joinImageValue(e.target.value, fit, posX, posY, scale))}
          placeholder="Paste an image URL (https://…)"
          className={inputCls + ' flex-1'}
        />
        {value && (
          <button
            type="button"
            onClick={clearImage}
            title="Clear"
            className="inline-flex items-center rounded-md border border-slate-300 px-2.5 text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
        or upload
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
      </div>

      {/* Option 2 — upload a file to our server (click or drag-drop) */}
      <button
        type="button"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
        className={`flex h-24 w-full flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-xs transition ${
          dragOver
            ? 'border-emerald-400 bg-emerald-50/60 text-emerald-700 dark:bg-emerald-900/10'
            : 'border-slate-300 text-slate-500 hover:border-slate-400 dark:border-slate-600'
        }`}
      >
        {uploading ? (
          <>
            <Spinner size={16} />
            <span>Uploading…</span>
          </>
        ) : (
          <>
            <Upload size={16} />
            <span className="font-medium">Click or drop an image</span>
            <span className="text-[10px] text-slate-400">
              PNG / JPG / WebP · up to 8 MB · stored on our server
            </span>
          </>
        )}
      </button>

      <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
        or import from a link / drive
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
      </div>

      {/* Option 3 — paste any Drive / Dropbox / OneDrive / direct link */}
      <div className="flex gap-2">
        <input
          type="url"
          value={linkInput}
          onChange={(e) => setLinkInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              importFromLink(linkInput.trim());
            }
          }}
          placeholder="Paste a Google Drive / Dropbox / OneDrive link…"
          className={inputCls + ' flex-1'}
        />
        <button
          type="button"
          disabled={importing || !linkInput.trim()}
          onClick={() => importFromLink(linkInput.trim())}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
        >
          {importing ? <Spinner size={12} /> : <HardDriveDownload size={13} />}
          Import
        </button>
      </div>

      {/* One-click pickers — shown only when the provider is configured */}
      {(googleDriveConfigured || dropboxConfigured) && (
        <div className="flex flex-wrap gap-2">
          {googleDriveConfigured && (
            <button
              type="button"
              disabled={importing}
              onClick={pickGoogleDrive}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Link2 size={13} /> Choose from Google Drive
            </button>
          )}
          {dropboxConfigured && (
            <button
              type="button"
              disabled={importing}
              onClick={pickDropbox}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Link2 size={13} /> Choose from Dropbox
            </button>
          )}
        </div>
      )}
      <p className="text-[10px] text-slate-400">
        Drive / Dropbox / OneDrive links must be shared as “Anyone with the
        link”. We copy the file to our server so it always loads.
      </p>

      {/* Cover / Contain — how the image fills its slot on the storefront */}
      {value && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-slate-500">Fit:</span>
          <div className="inline-flex overflow-hidden rounded-md border border-slate-300 dark:border-slate-600">
            {[
              { v: 'cover', label: 'Cover (fill & crop)' },
              { v: 'contain', label: 'Contain (show all)' },
            ].map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => onChange(joinImageValue(imgUrl, opt.v, posX, posY, scale))}
                className={`px-2.5 py-1 text-[11px] font-medium transition ${
                  fit === opt.v
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Display size — how large the image renders in its slot on the
          storefront. 100 % = its natural fit; lower shrinks it (leaving
          padding around it), higher enlarges it. */}
      {value && (
        <div className="flex items-center gap-3">
          <span className="shrink-0 text-[11px] font-medium text-slate-500">
            Size:
          </span>
          <input
            type="range"
            min="50"
            max="150"
            step="5"
            value={scale}
            onChange={(e) =>
              onChange(joinImageValue(imgUrl, fit, posX, posY, Number(e.target.value)))
            }
            className="h-1 flex-1 cursor-pointer accent-emerald-600"
          />
          <span className="w-10 shrink-0 text-right text-[11px] font-semibold tabular-nums text-slate-700 dark:text-slate-300">
            {scale}%
          </span>
          {scale !== 100 && (
            <button
              type="button"
              onClick={() => onChange(joinImageValue(imgUrl, fit, posX, posY, 100))}
              className="shrink-0 rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              Reset
            </button>
          )}
        </div>
      )}

      {/* Preview with a draggable focal point (Cover only) + Replace/Remove */}
      {value && (
        <div className="group relative overflow-hidden rounded-md border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
          <FocalPreview
            src={resolveAssetUrl(imgUrl)}
            fit={fit}
            posX={posX}
            posY={posY}
            scale={scale}
            onPos={(x, y) => onChange(joinImageValue(imgUrl, fit, x, y, scale))}
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/60 to-transparent p-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="pointer-events-auto inline-flex items-center gap-1 rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-white disabled:opacity-50"
              >
                <Upload size={11} /> Replace
              </button>
              <button
                type="button"
                onClick={() => setZoomed(true)}
                title="View full size"
                className="pointer-events-auto inline-flex items-center gap-1 rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-white"
              >
                <Maximize2 size={11} /> Enlarge
              </button>
            </div>
            <button
              type="button"
              onClick={clearImage}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-md bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-white"
            >
              <Trash2 size={11} /> Remove
            </button>
          </div>
        </div>
      )}

      {/* Default: the desktop image, standing in until a mobile one is
          set. Read-only — its crop and focal point belong to the desktop
          field. Uploading or pasting a link above replaces it. */}
      {fallbackUrl && (
        <div className="relative overflow-hidden rounded-md border border-dashed border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-800">
          <img
            src={resolveAssetUrl(fallbackUrl)}
            alt=""
            className="block max-h-44 w-full object-cover opacity-70"
          />
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent p-2">
            <span className="inline-flex items-center gap-1 rounded-md bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-800">
              <Monitor size={11} /> Using the desktop image
            </span>
            <span className="text-[11px] text-white/90">
              Upload or paste a link above to use a different one on phones.
            </span>
          </div>
        </div>
      )}

      {/* Full-size preview so the merchant can inspect the actual image. */}
      {zoomed && (
        <ImageLightbox
          src={resolveAssetUrl(imgUrl)}
          alt=""
          onClose={() => setZoomed(false)}
        />
      )}
    </div>
  );
}

/* ─────────── Product picker (hand-pick + reorder) ─────────── */

function ProductPickerField({ value, onChange }) {
  // value is an array of WC product ids. We fetch the catalogue once
  // to resolve names/images + power the search-to-add box.
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchProducts()
      .then((data) => {
        if (cancelled) return;
        setAll(data.items || []);
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const byId = useMemo(() => {
    const m = new Map();
    for (const p of all) m.set(p.id, p);
    return m;
  }, [all]);

  const selectedIds = value.map(Number);
  const selectedSet = new Set(selectedIds);

  // Always offer options: with no query we show the first available
  // products so the merchant can pick without searching first.
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const available = all.filter((p) => !selectedSet.has(p.id));
    if (!q) return available.slice(0, 12);
    return available
      .filter((p) => `${p.name} ${p.sku || ''}`.toLowerCase().includes(q))
      .slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, all, value]);

  const showDropdown = focused && !loading;

  function add(id) {
    onChange([...selectedIds, id]);
    setQuery('');
  }
  function remove(id) {
    onChange(selectedIds.filter((x) => x !== id));
  }
  function move(i, dir) {
    const next = [...selectedIds];
    const j = i + dir;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  }

  return (
    <div className="space-y-3">
      {/* Search to add */}
      <div className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={
            loading ? 'Loading products…' : 'Search or pick from the list…'
          }
          disabled={loading}
          className={inputCls + ' pl-9'}
        />
        {showDropdown && matches.length > 0 && (
          <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
            {matches.map((p) => (
              <button
                key={p.id}
                type="button"
                // mousedown (not click) so the add fires before the
                // input blurs and closes the dropdown.
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(p.id);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <Thumb src={p.images?.[0]?.src} />
                <span className="truncate">{p.name}</span>
              </button>
            ))}
          </div>
        )}
        {showDropdown && matches.length === 0 && (
          <div className="absolute z-10 mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-400 shadow-lg dark:border-slate-700 dark:bg-slate-800">
            {query ? 'No matching products.' : 'All products are already added.'}
          </div>
        )}
      </div>

      {/* Selected list */}
      {selectedIds.length === 0 ? (
        <p className="rounded border border-dashed border-slate-300 px-3 py-4 text-center text-[11px] text-slate-400">
          No products picked yet. Click the field to pick from the list.
        </p>
      ) : (
        <ul className="space-y-2">
          {selectedIds.map((id, i) => {
            const p = byId.get(id);
            return (
              <li
                key={id}
                className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 dark:border-slate-700"
              >
                <span className="w-5 text-center text-[11px] font-semibold text-slate-400">
                  {i + 1}
                </span>
                <Thumb src={p?.images?.[0]?.src} />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {p?.name || `Product #${id}`}
                </span>
                <button
                  type="button"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  aria-label="Move up"
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === selectedIds.length - 1}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  aria-label="Move down"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(id)}
                  className="text-slate-400 hover:text-rose-500"
                  aria-label="Remove"
                >
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Thumb({ src }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-slate-100 dark:bg-slate-700">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resolveAssetUrl(src)} alt="" className="h-full w-full object-cover" />
      ) : null}
    </span>
  );
}

/* ─────────── Toggle (on/off switch) ─────────── */

// A boolean switch. When the value has never been set we fall back to the
// schema's `default` so a brand-new page reflects the intended default
// (e.g. payment methods "on" until the merchant turns one off).
function ToggleField({ field, value, onChange }) {
  const on = value == null ? field.default !== false : value !== false;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
        on ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
          on ? 'translate-x-5' : 'translate-x-0.5'
        }`}
      />
      <span className="sr-only">{on ? 'On' : 'Off'}</span>
    </button>
  );
}

/* ─────────── Age-page picker (single select) ─────────── */

// Dropdown of the merchant's age "pages" (the /shop-by-age/<slug>
// parent categories). Stores a single slug string. Used by the
// per-age banner repeater so the merchant clearly picks WHICH age
// page a banner belongs to.
function AgePageField({ value, onChange }) {
  const [pages, setPages] = useState([]);
  const [loading, setLoading] = useState(true);
  // Back-compat: older saved banners stored the age as an array of
  // slugs (it was a categories picker). Read the first one.
  const current = Array.isArray(value) ? value[0] || '' : value || '';

  useEffect(() => {
    let alive = true;
    fetchAgePages()
      .then((res) => {
        if (alive) setPages(res.items || []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <select
      value={current}
      onChange={(e) => onChange(e.target.value)}
      className={inputCls}
    >
      <option value="">
        {loading ? 'Loading age pages…' : 'Select an age page…'}
      </option>
      {/* Keep a previously-saved slug selectable even if it's not in
          the current age list (e.g. renamed in WooCommerce). */}
      {current && !pages.some((p) => p.slug === current) && (
        <option value={current}>{current}</option>
      )}
      {pages.map((p) => (
        <option key={p.slug} value={p.slug}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

/* ─────────── Category picker (drag-and-drop reorder) ─────────── */

function CategoryPickerField({ value, onChange, emptyText }) {
  // value is an array of category slugs (order = display order).
  const [all, setAll] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [dragIndex, setDragIndex] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetchProductCategories()
      .then((data) => {
        if (cancelled) return;
        // Endpoint returns an array (or {items}) of WC categories.
        const list = Array.isArray(data) ? data : data.items || [];
        setAll(list);
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const bySlug = useMemo(() => {
    const m = new Map();
    for (const c of all) m.set(c.slug, c);
    return m;
  }, [all]);

  const selected = value;
  const selectedSet = new Set(selected);

  // Always offer options: with no query we show the first available
  // categories so the merchant can pick without searching first.
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const available = all.filter((c) => c.slug && !selectedSet.has(c.slug));
    if (!q) return available.slice(0, 12);
    return available
      .filter((c) => `${c.name}`.toLowerCase().includes(q))
      .slice(0, 12);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, all, value]);

  const showDropdown = focused && !loading;

  function add(slug) {
    onChange([...selected, slug]);
    setQuery('');
  }
  function remove(slug) {
    onChange(selected.filter((s) => s !== slug));
  }
  function reorder(from, to) {
    if (from === to || from == null || to == null) return;
    const next = [...selected];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  }

  return (
    <div className="space-y-3">
      {/* Search to add */}
      <div className="relative">
        <Search
          size={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={
            loading ? 'Loading categories…' : 'Search or pick from the list…'
          }
          disabled={loading}
          className={inputCls + ' pl-9'}
        />
        {showDropdown && matches.length > 0 && (
          <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
            {matches.map((c) => (
              <button
                key={c.slug}
                type="button"
                // mousedown so the add fires before the input blurs.
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(c.slug);
                }}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <span className="truncate">{c.name}</span>
                {typeof c.count === 'number' && (
                  <span className="text-xs text-slate-400">{c.count}</span>
                )}
              </button>
            ))}
          </div>
        )}
        {showDropdown && matches.length === 0 && (
          <div className="absolute z-10 mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-400 shadow-lg dark:border-slate-700 dark:bg-slate-800">
            {query
              ? 'No matching categories.'
              : 'All categories are already added.'}
          </div>
        )}
      </div>

      {/* Selected filter tabs — drag to reorder */}
      {selected.length === 0 ? (
        <p className="rounded border border-dashed border-slate-300 px-3 py-4 text-center text-[11px] text-slate-400">
          {emptyText ||
            'No filter tabs yet. Click the field to pick age bands (e.g. month ranges). Drag to set their order.'}
        </p>
      ) : (
        <ul className="space-y-2">
          {selected.map((slug, i) => {
            const c = bySlug.get(slug);
            return (
              <li
                key={slug}
                draggable
                onDragStart={() => setDragIndex(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  reorder(dragIndex, i);
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`flex cursor-grab items-center gap-2 rounded-md border px-2 py-1.5 active:cursor-grabbing ${
                  dragIndex === i
                    ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-900/10'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <GripVertical size={14} className="shrink-0 text-slate-400" />
                <span className="w-5 text-center text-[11px] font-semibold text-slate-400">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {c?.name || slug}
                </span>
                <button
                  type="button"
                  onClick={() => reorder(i, Math.max(0, i - 1))}
                  disabled={i === 0}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  aria-label="Move up"
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => reorder(i, Math.min(selected.length - 1, i + 1))}
                  disabled={i === selected.length - 1}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30"
                  aria-label="Move down"
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => remove(slug)}
                  className="text-slate-400 hover:text-rose-500"
                  aria-label="Remove"
                >
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const inputCls =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';
