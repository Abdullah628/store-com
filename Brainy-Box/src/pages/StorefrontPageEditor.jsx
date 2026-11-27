import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  RefreshCw,
  Save,
  ExternalLink,
  Search,
  MousePointerClick,
  Ban,
  Copy,
  Sparkles,
} from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import PageFieldSection from '../components/PageFieldRenderer.jsx';
import OgImageInput from '../components/OgImageInput.jsx';
import { useToast } from '../components/Toast.jsx';
import {
  fetchStorefrontPage,
  fetchStorefrontPageSchemas,
  savePageContent,
  translateFieldToBangla,
} from '../api/client.js';

// Per-page editor. Left column = stacked section cards rendered from
// the schema. Right column = live iframe of the actual storefront
// page so the merchant sees their changes after saving.
//
// "Chrome" pages (header / footer) don't have their own route on the
// storefront — we point the iframe at the home page since the header
// and footer render on every page.

// Resolve the storefront's base URL for the live-preview iframe.
// Priority:
//   1. VITE_STOREFRONT_URL if explicitly set (production / custom).
//   2. Derive from the portal's own hostname — the portal and
//      storefront run on the same tunnel/host with different ports:
//        · VS Code dev tunnels: <id>-5173.<region>.devtunnels.ms
//          → swap to <id>-3000.<region>.devtunnels.ms
//        · localhost:5173 → localhost:3000
//   3. Fall back to localhost:3000.
function resolveStorefrontUrl() {
  if (import.meta.env.VITE_STOREFRONT_URL) {
    return import.meta.env.VITE_STOREFRONT_URL.replace(/\/$/, '');
  }
  if (typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    // Production: portal.<domain> → shop.<domain> (the live storefront).
    if (hostname.startsWith('portal.')) {
      return `${protocol}//${hostname.replace(/^portal\./, 'shop.')}`;
    }
    // dev-tunnel pattern: "<id>-5173.inc1.devtunnels.ms" → "-3000."
    if (/-5173\./.test(hostname)) {
      return `${protocol}//${hostname.replace('-5173.', '-3000.')}`;
    }
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return `${protocol}//${hostname}:3000`;
    }
  }
  return 'http://localhost:3000';
}

const STOREFRONT_URL = resolveStorefrontUrl();

// We render the preview iframe at a true desktop width and scale the
// whole thing down to fit the (narrower) preview pane. That way the
// merchant sees the real big-screen layout — not the storefront's
// mobile/tablet breakpoints, which would otherwise kick in because
// the pane is narrow.
const PREVIEW_DESKTOP_WIDTH = 1440;

export default function StorefrontPageEditor() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const iframeRef = useRef(null);
  const previewBodyRef = useRef(null);

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  // Auto-scroll the preview to the section being edited. Persisted so
  // the merchant's choice sticks across pages.
  const [autoScroll, setAutoScroll] = useState(
    () => localStorage.getItem('bb-editor-autoscroll') !== 'off',
  );
  const [saving, setSaving] = useState(false);
  const [sections, setSections] = useState({});
  // Bangla variant of sections + which language the editor is editing.
  const [sectionsBn, setSectionsBn] = useState({});
  const [lang, setLang] = useState('en'); // 'en' | 'bn'
  const [genAllBn, setGenAllBn] = useState(false);
  // All page schemas, so we can offer "copy this section from another
  // page" for any section that also exists on a different page.
  const [allSchemas, setAllSchemas] = useState([]);
  // Per-page SEO override (meta title / description / keywords / OG
  // image). Powers the page's <title>, meta description + social card.
  const [seo, setSeo] = useState({
    title: '',
    description: '',
    keywords: '',
    ogImageUrl: '',
  });
  // Scale factor + the logical iframe height needed to fill the pane.
  const [preview, setPreview] = useState({ scale: 1, frameHeight: 900 });

  // Measure the preview pane and recompute the scale whenever it
  // resizes (window resize, sidebar toggle, devtools open, …).
  useEffect(() => {
    const el = previewBodyRef.current;
    if (!el) return;
    const recompute = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const scale = w / PREVIEW_DESKTOP_WIDTH;
      // Logical iframe height so that, after scaling, it fills the pane.
      const frameHeight = Math.max(600, Math.round(h / scale));
      setPreview({ scale, frameHeight });
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    ro.observe(el);
    window.addEventListener('resize', recompute);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recompute);
    };
    // Re-measure when loading flips (the pane mounts after data loads).
  }, [loading, slug]);

  async function load() {
    setLoading(true);
    try {
      const res = await fetchStorefrontPage(slug);
      setData(res);
      setSections(res.sections || {});
      setSectionsBn(res.page?.sectionsBn || {});
      setSeo({
        title: res.page?.seo?.title || '',
        description: res.page?.seo?.description || '',
        keywords: res.page?.seo?.keywords || '',
        ogImageUrl: res.page?.seo?.ogImageUrl || '',
      });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load page.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  // Tell the preview iframe to scroll to the section being edited.
  // Cross-origin (portal ↔ storefront), so we use postMessage; the
  // storefront's PreviewScrollListener handles it.
  function scrollPreviewToSection(sectionId) {
    if (!autoScroll) return;
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'bb-preview-scroll', section: sectionId },
        STOREFRONT_URL,
      );
    } catch {
      /* iframe not ready / cross-origin race — ignore */
    }
  }

  function toggleAutoScroll() {
    setAutoScroll((on) => {
      const next = !on;
      try {
        localStorage.setItem('bb-editor-autoscroll', next ? 'on' : 'off');
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  // Load every page schema once so we can offer cross-page section copy.
  useEffect(() => {
    fetchStorefrontPageSchemas()
      .then((res) => setAllSchemas(res.items || []))
      .catch(() => {});
  }, []);

  // Pages (other than this one) that have a section with the same id.
  function pagesWithSection(sectionId) {
    return allSchemas
      .filter((p) => p.slug !== slug)
      .filter((p) => (p.sections || []).some((s) => s.id === sectionId))
      .map((p) => ({ slug: p.slug, title: p.title || p.slug }));
  }

  // Copy a section's saved content from another page into this one.
  // Only fields that exist on THIS section's schema are copied, so an
  // incompatible source can't inject stray keys.
  async function copySectionFrom(sourceSlug, sourceTitle, sectionDef) {
    try {
      const res = await fetchStorefrontPage(sourceSlug);
      const src = res?.sections?.[sectionDef.id] || {};
      const keys = new Set((sectionDef.fields || []).map((f) => f.key));
      const filtered = {};
      for (const [k, v] of Object.entries(src)) {
        if (keys.has(k) && v != null) filtered[k] = v;
      }
      if (Object.keys(filtered).length === 0) {
        toast.error(`"${sourceTitle}" has no saved content for this section yet.`);
        return;
      }
      setSections((s) => ({
        ...s,
        [sectionDef.id]: { ...(s[sectionDef.id] || {}), ...filtered },
      }));
      toast.success(`Copied from ${sourceTitle}. Review, then Save.`);
    } catch {
      toast.error('Could not copy that section.');
    }
  }

  async function save() {
    setSaving(true);
    try {
      const { page } = await savePageContent(slug, { sections, sectionsBn, seo });
      setData((d) => ({ ...d, page }));
      toast.success('Saved.');
      // Force the iframe to fetch fresh content. Adding a cache-
      // buster query param sidesteps ISR for that one reload.
      if (iframeRef.current) {
        iframeRef.current.src = previewUrl + `?bb=${Date.now()}`;
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  // Generate Bangla for EVERY text/textarea/richtext field on the page
  // that has English content but no Bangla yet. Fills sectionsBn in place.
  async function generateAllBangla() {
    const pageSchema = data?.schema;
    if (!pageSchema?.sections) return;
    setGenAllBn(true);
    const AIABLE = ['text', 'textarea', 'richtext'];
    // Work on a deep-ish clone so we accumulate all fields (including
    // nested repeater items) then commit once at the end.
    const draft = JSON.parse(JSON.stringify(sectionsBn || {}));
    let filled = 0;
    let failed = 0;

    const gen = async (enVal, bnVal, field, sectionTitle) => {
      const en = typeof enVal === 'string' ? enVal.trim() : '';
      const bn = typeof bnVal === 'string' ? bnVal.trim() : '';
      if (!en || bn) return bnVal; // skip empty EN or already-filled BN
      try {
        const { text } = await translateFieldToBangla({
          pageTitle: data?.page?.title || pageSchema?.title || slug,
          sectionTitle,
          fieldLabel: field.label,
          fieldType: field.type,
          text: en,
        });
        if (text) {
          filled += 1;
          return text;
        }
      } catch {
        failed += 1;
      }
      return bnVal;
    };

    try {
      for (const section of pageSchema.sections) {
        const en = sections[section.id] || {};
        draft[section.id] = draft[section.id] || {};
        for (const field of section.fields || []) {
          if (AIABLE.includes(field.type)) {
            draft[section.id][field.key] = await gen(
              en[field.key],
              draft[section.id][field.key],
              field,
              section.title,
            );
          } else if (field.type === 'repeater') {
            // Mirror the English item list and generate each Bangla sub-field.
            const enItems = Array.isArray(en[field.key]) ? en[field.key] : [];
            const subFields = field.item?.fields || [];
            const bnItems = Array.isArray(draft[section.id][field.key])
              ? draft[section.id][field.key]
              : [];
            const outItems = [];
            for (let i = 0; i < enItems.length; i++) {
              const enRow = enItems[i] || {};
              const bnRow = { ...(bnItems[i] || {}) };
              for (const sub of subFields) {
                // Text sub-fields → AI Bangla; non-text (image/url/etc.)
                // copy the English value so the item still works. Picked
                // categories aren't copied: the storefront reads them from
                // the English row, so later English changes still apply.
                if (sub.type === 'categories') continue;
                if (AIABLE.includes(sub.type)) {
                  bnRow[sub.key] = await gen(
                    enRow[sub.key],
                    bnRow[sub.key],
                    sub,
                    `${section.title} — ${field.label}`,
                  );
                } else if (bnRow[sub.key] == null || bnRow[sub.key] === '') {
                  bnRow[sub.key] = enRow[sub.key];
                }
              }
              outItems.push(bnRow);
            }
            draft[section.id][field.key] = outItems;
          }
        }
      }
      setSectionsBn(draft);
      toast.success(
        `Bangla generated for ${filled} field${filled === 1 ? '' : 's'}` +
          (failed ? ` (${failed} failed)` : '') +
          '. Review, then Save.',
      );
    } finally {
      setGenAllBn(false);
    }
  }

  const schema = data?.schema || null;
  const isChrome = schema?.category === 'chrome';
  const previewPath = isChrome
    ? '/'
    : data?.page?.routePath && data.page.routePath !== '__chrome__'
      ? data.page.routePath
      : '/';
  const previewUrl = `${STOREFRONT_URL}${previewPath}`;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title={
          <span className="flex items-center gap-3">
            <Link
              to="/storefront-settings?tab=pages"
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
            >
              <ArrowLeft size={14} /> All pages
            </Link>
            <span className="text-slate-400">/</span>
            <span>{data?.page?.title || schema?.title || slug}</span>
          </span>
        }
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleAutoScroll}
              title={
                autoScroll
                  ? 'Auto-scroll preview to the section you edit (on)'
                  : 'Auto-scroll preview to the section you edit (off)'
              }
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium ${
                autoScroll
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-slate-300 text-slate-500 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800'
              }`}
            >
              {autoScroll ? <MousePointerClick size={12} /> : <Ban size={12} />}
              Auto-scroll {autoScroll ? 'on' : 'off'}
            </button>
            <a
              href={previewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              <ExternalLink size={12} /> Open
            </a>
            {/* EN / বাংলা editor toggle */}
            <div className="inline-flex overflow-hidden rounded-md border border-slate-300 dark:border-slate-600">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1.5 text-xs font-semibold ${
                  lang === 'en'
                    ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-900'
                    : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={`px-2.5 py-1.5 text-xs font-semibold ${
                  lang === 'bn'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                বাংলা
              </button>
            </div>
            {lang === 'bn' && (
              <button
                type="button"
                onClick={generateAllBangla}
                disabled={genAllBn || loading}
                title="Generate SEO-friendly Bangla for every field from the English content"
                className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-800 dark:bg-indigo-950/30 dark:text-indigo-300"
              >
                {genAllBn ? <Spinner size={12} /> : <Sparkles size={12} />}
                {genAllBn ? 'Generating…' : 'Generate all Bangla'}
              </button>
            )}
            <button
              type="button"
              onClick={save}
              disabled={saving || loading}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Spinner size={12} /> : <Save size={12} />} Save
            </button>
          </div>
        }
      />

      {loading ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : !schema && data?.page?.kind !== 'custom' ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
          No schema found for "{slug}". Custom block editor coming next.
        </div>
      ) : (
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[minmax(380px,1fr)_1.4fr]">
          <div className="relative flex flex-col overflow-hidden">
            <div className="space-y-4 overflow-y-auto px-0.5 pb-4 pr-2">
              <SeoSection
                value={seo}
                onChange={setSeo}
                pageTitle={data?.page?.title || schema?.title || slug}
              />

              {schema?.sections?.map((section) => (
                // Focusing any field in this section tells the preview
                // iframe to scroll to the matching storefront section.
                <div
                  key={section.id}
                  onFocusCapture={() => scrollPreviewToSection(section.id)}
                  onMouseDown={() => scrollPreviewToSection(section.id)}
                >
                  <CopyFromMenu
                    candidates={pagesWithSection(section.id)}
                    onCopy={(srcSlug, srcTitle) =>
                      copySectionFrom(srcSlug, srcTitle, section)
                    }
                  />
                  <PageFieldSection
                    section={section}
                    value={
                      lang === 'bn'
                        ? sectionsBn[section.id]
                        : sections[section.id]
                    }
                    onChange={(v) =>
                      lang === 'bn'
                        ? setSectionsBn((s) => ({ ...s, [section.id]: v }))
                        : setSections((s) => ({ ...s, [section.id]: v }))
                    }
                    pageTitle={data?.page?.title || schema?.title || slug}
                    bnMode={lang === 'bn'}
                    enValue={lang === 'bn' ? sections[section.id] : null}
                  />
                </div>
              ))}

              {!schema && data?.page?.kind === 'custom' && (
                <CustomPagePlaceholder />
              )}
            </div>

            {/* Sticky save bar — always visible at the bottom of the
                editor column so the action is never lost on scroll. */}
            <div className="mt-auto flex items-center justify-end gap-2 border-t border-slate-200 bg-white/95 px-1 py-3 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
              <span className="mr-auto text-xs text-slate-400">
                Changes apply to the live storefront after saving.
              </span>
              <button
                type="button"
                onClick={save}
                disabled={saving || loading}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? <Spinner size={14} /> : <Save size={14} />} Save
                changes
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-slate-700">
              <span className="font-medium">Preview</span>
              <span className="truncate">{previewUrl}</span>
              <button
                type="button"
                onClick={() => {
                  if (iframeRef.current) {
                    iframeRef.current.src =
                      previewUrl + `?bb=${Date.now()}`;
                  }
                }}
                className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-700"
                aria-label="Reload preview"
              >
                <RefreshCw size={12} />
              </button>
            </div>
            {/* Scaled desktop preview: the iframe renders at 1440px and
                is shrunk to fit the pane so the merchant sees the real
                big-screen layout. */}
            <div
              ref={previewBodyRef}
              className="relative h-[calc(100%-2.25rem)] w-full overflow-hidden bg-slate-100 dark:bg-slate-950"
            >
              <iframe
                ref={iframeRef}
                src={previewUrl}
                title="Storefront preview"
                style={{
                  width: `${PREVIEW_DESKTOP_WIDTH}px`,
                  height: `${preview.frameHeight}px`,
                  transform: `scale(${preview.scale})`,
                  transformOrigin: 'top left',
                  border: '0',
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Green-themed SEO card shown at the top of every page editor. Lets
// the merchant set the meta title / description / keywords / social
// image that override the storefront's auto-generated defaults.
function SeoSection({ value, onChange, pageTitle }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  const titleLen = (value.title || '').length;
  const descLen = (value.description || '').length;

  const previewTitle = value.title || pageTitle || 'Page title';
  const previewDesc =
    value.description ||
    'Add a meta description to control the snippet shown in Google and social shares.';

  return (
    <section className="overflow-hidden rounded-xl border border-emerald-300 bg-emerald-50/60 dark:border-emerald-700/60 dark:bg-emerald-900/10">
      <header className="flex items-center gap-2 border-b border-emerald-200 bg-emerald-100/70 px-4 py-3 dark:border-emerald-800/60 dark:bg-emerald-900/20">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white">
          <Search size={14} />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            SEO &amp; meta
          </h3>
          <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/70">
            Controls Google search results &amp; social link previews for
            this page.
          </p>
        </div>
      </header>

      <div className="space-y-4 p-4">
        {/* Google preview */}
        <div className="rounded-lg border border-emerald-200 bg-white p-3 dark:border-emerald-800/50 dark:bg-slate-900">
          <p className="truncate text-[15px] leading-snug text-[#1a0dab] dark:text-blue-400">
            {previewTitle}
          </p>
          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
            {previewDesc}
          </p>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
              Meta title
            </label>
            <span
              className={`text-[10px] ${
                titleLen > 60 ? 'text-amber-600' : 'text-slate-400'
              }`}
            >
              {titleLen}/60
            </span>
          </div>
          <input
            type="text"
            value={value.title}
            onChange={set('title')}
            maxLength={70}
            placeholder={pageTitle ? `${pageTitle} — Brand` : 'Page title'}
            className={seoInputCls}
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
              Meta description
            </label>
            <span
              className={`text-[10px] ${
                descLen > 160 ? 'text-amber-600' : 'text-slate-400'
              }`}
            >
              {descLen}/160
            </span>
          </div>
          <textarea
            value={value.description}
            onChange={set('description')}
            maxLength={180}
            rows={3}
            placeholder="A short, compelling summary of this page for search engines (≈155 chars)."
            className={seoInputCls}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-emerald-900 dark:text-emerald-200">
            Focus keywords
          </label>
          <input
            type="text"
            value={value.keywords}
            onChange={set('keywords')}
            maxLength={400}
            placeholder="baby toys, montessori toys bd, wooden toys dhaka"
            className={seoInputCls}
          />
          <p className="mt-1 text-[10px] text-emerald-700/70 dark:text-emerald-300/60">
            Comma-separated. Helps target what people search for in BD.
          </p>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-emerald-900 dark:text-emerald-200">
            Social share image (OG)
          </label>
          <OgImageInput
            value={value.ogImageUrl}
            onChange={(v) => set('ogImageUrl')({ target: { value: v } })}
          />
        </div>
      </div>
    </section>
  );
}

const seoInputCls =
  'w-full rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-emerald-700/60 dark:bg-slate-800 dark:text-slate-100';

function CustomPagePlaceholder() {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
      Custom page editor (drag-and-drop block builder) is coming in
      the next release. For now you can save SEO and status — full
      content editing arrives shortly.
    </div>
  );
}

// "Copy from another page" — appears above a section only when the same
// section exists on another page. Lets the merchant pull that page's
// saved content into this one (e.g. reuse the home "Why Choose" block)
// instead of re-entering it. The copy is a one-time snapshot.
function CopyFromMenu({ candidates, onCopy }) {
  const [open, setOpen] = useState(false);
  if (!candidates || candidates.length === 0) return null;
  return (
    <div className="relative -mb-1 flex justify-end">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        title="Copy this section's content from another page"
      >
        <Copy size={12} /> Copy from…
      </button>
      {open && (
        <>
          {/* click-away backdrop */}
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 top-7 z-20 w-48 overflow-hidden rounded-md border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-slate-400">
              Copy this section from
            </div>
            {candidates.map((c) => (
              <button
                key={c.slug}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onCopy(c.slug, c.title);
                }}
                className="block w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {c.title}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
