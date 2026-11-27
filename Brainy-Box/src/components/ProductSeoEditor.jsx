import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Plus, Trash2, Search, Sparkles, Upload, Link as LinkIcon } from 'lucide-react';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import {
  fetchProductSeo,
  upsertProductSeo,
  suggestProductSeo,
  uploadProductImage,
  uploadProductImageFromUrl,
  resolveAssetUrl,
} from '../api/client.js';

/**
 * Per-product SEO editor. Renders inside the ProductDrawer (or as a
 * standalone panel). Loads the override doc from the backend keyed
 * on the WooCommerce product id; saving upserts.
 *
 * Why a dedicated editor:
 *   · Every product can rank for different long-tail queries — a
 *     "wooden bowling set" benefits from different keywords than a
 *     "newborn rattle".
 *   · The SEO snippet preview (title + URL + description block) is
 *     a strong UX cue. Merchants paste a description, see a Google-
 *     style preview, iterate. No guessing.
 *   · FAQ items map to FAQPage JSON-LD on the storefront — which
 *     gets surfaced both in Google's rich results AND by ChatGPT /
 *     Perplexity when answering shopping questions.
 *
 * All fields are optional. Leaving them blank means "use the
 * tenant defaults / auto-generated fallback" — the backend merges
 * tenant + product SEO at read time.
 *
 * This panel has no save button of its own: the drawer's "Save changes"
 * saves the product and these fields together, through the `save()`
 * handle exposed on the ref. Two save buttons meant SEO edits were
 * silently lost by anyone who pressed only the one at the bottom.
 */
function ProductSeoEditor(
  { wooProductId, productSlug, storefrontOrigin = '' },
  ref,
) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiInstruction, setAiInstruction] = useState('');
  const [product, setProduct] = useState(null);
  const [seo, setSeo] = useState(null);
  // OG image: upload from file or import from a Drive / public URL.
  const [ogUploading, setOgUploading] = useState(false);
  const [ogUrl, setOgUrl] = useState('');
  const [ogImporting, setOgImporting] = useState(false);
  const ogFileRef = useRef(null);
  // Only write an override doc when the merchant actually changed
  // something. Upserting on every product save would turn "no override,
  // use the auto-generated fallback" into a stored copy of today's
  // fallback for every product that was ever opened.
  const [dirty, setDirty] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!wooProductId && !productSlug) return;
    let cancelled = false;
    setLoading(true);
    fetchProductSeo({ slug: productSlug, wooProductId })
      .then((data) => {
        if (cancelled) return;
        setProduct(data.product);
        // Default the OG image to the product's featured image when the
        // merchant hasn't set one, so social previews always have a picture.
        const defaultOg = data.product?.images?.[0]?.src || '';
        setSeo({
          ...data.seo,
          ogImageUrl: data.seo?.ogImageUrl || defaultOg,
        });
      })
      .catch((err) => {
        toast.error(err.response?.data?.error || 'Failed to load SEO settings.');
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [wooProductId, productSlug, toast]);

  // One way in for every edit, so nothing can change the form without
  // also marking it dirty.
  function edit(updater) {
    setDirty(true);
    setSeo((s) => (typeof updater === 'function' ? updater(s) : { ...s, ...updater }));
  }

  function update(patch) {
    edit(patch);
  }

  function updateFaq(i, patch) {
    edit((s) => ({
      ...s,
      faqs: s.faqs.map((f, idx) => (idx === i ? { ...f, ...patch } : f)),
    }));
  }

  function addFaq() {
    edit((s) => ({
      ...s,
      faqs: [...(s.faqs || []), { question: '', answer: '' }],
    }));
  }

  function removeFaq(i) {
    edit((s) => ({
      ...s,
      faqs: s.faqs.filter((_, idx) => idx !== i),
    }));
  }

  /**
   * Saved by the drawer's "Save changes", not by a button here.
   * Resolves without a request when nothing was edited, and throws on
   * failure so the drawer can report it and stay open rather than
   * closing over lost edits.
   */
  async function save() {
    if (!product || !seo || !dirty) return null;
    setSaving(true);
    try {
      const payload = {
        ...seo,
        faqs: (seo.faqs || []).filter((f) => f.question.trim() && f.answer.trim()),
      };
      const { seo: saved } = await upsertProductSeo(product.id, payload);
      setSeo(saved);
      setDirty(false);
      return saved;
    } finally {
      setSaving(false);
    }
  }

  // No dep array: the handle is rebuilt each render, so the drawer always
  // calls a `save` that closes over the current fields.
  useImperativeHandle(ref, () => ({ save, isDirty: () => dirty }));

  // AI-generate every SEO field (+ FAQs) from the product's own name,
  // price, description, tags and categories. The merchant reviews +
  // saves; we only fill empty fields' worth of suggestions into state.
  async function generateWithAi() {
    if (!product) return;
    setAiBusy(true);
    try {
      const { suggestion } = await suggestProductSeo(product.id, aiInstruction.trim());
      edit((s) => ({
        ...s,
        seoTitle: suggestion.seoTitle || s.seoTitle,
        seoDescription: suggestion.seoDescription || s.seoDescription,
        focusKeyword: suggestion.focusKeyword || s.focusKeyword,
        keywords: suggestion.keywords || s.keywords,
        brand: suggestion.brand || s.brand,
        mpn: suggestion.mpn || s.mpn,
        googleProductCategory:
          suggestion.googleProductCategory || s.googleProductCategory,
        // Default OG image to the product image (only fill if empty).
        ogImageUrl: s.ogImageUrl || suggestion.ogImageUrl || '',
        // Append AI FAQs to any the merchant already added (cap 12).
        faqs: [...(s.faqs || []), ...(suggestion.faqs || [])].slice(0, 12),
      }));
      toast.success('AI filled in the SEO fields — review, then Save changes.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI generation failed.');
    } finally {
      setAiBusy(false);
    }
  }

  // Upload an OG image file → WP media → set its URL.
  async function uploadOgImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOgUploading(true);
    try {
      const { url } = await uploadProductImage(file);
      update({ ogImageUrl: url });
      toast.success('OG image uploaded');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed.');
    } finally {
      setOgUploading(false);
      if (ogFileRef.current) ogFileRef.current.value = '';
    }
  }

  // Import an OG image from a Google Drive / public link.
  async function importOgFromUrl() {
    const url = ogUrl.trim();
    if (!url) return;
    setOgImporting(true);
    try {
      const { url: src } = await uploadProductImageFromUrl(url);
      update({ ogImageUrl: src });
      setOgUrl('');
      toast.success('OG image imported from link');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Import failed.');
    } finally {
      setOgImporting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Spinner size={16} /> Loading SEO settings…
      </div>
    );
  }
  if (!product || !seo) return null;

  // Derived previews. Falls back to product name/short description
  // when the merchant hasn't overridden — mirrors backend logic.
  const previewTitle = seo.seoTitle || product.name;
  const previewDescription =
    seo.seoDescription ||
    (product.shortDescription || '').replace(/<[^>]*>/g, ' ').trim().slice(0, 160);
  const previewUrl = `${storefrontOrigin || 'https://yourstore.com'}/products/${product.slug}`;

  return (
    <div className="space-y-6">
      {/* AI generate — fills every field from the product's own data */}
      <div className="space-y-2.5 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 dark:border-violet-800 dark:bg-violet-950/30">
        <div className="flex items-center justify-between gap-3">
          <div className="text-xs text-violet-700 dark:text-violet-300">
            <strong>Let AI write your SEO.</strong> Generates title, description,
            keywords, focus keyword & FAQs from this product's name, price,
            description & tags.
          </div>
          <button
            type="button"
            onClick={generateWithAi}
            disabled={aiBusy}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-600 px-3 py-2 text-xs font-semibold text-white shadow disabled:opacity-50"
          >
            {aiBusy ? <Spinner size={13} /> : <Sparkles size={14} />}
            {aiBusy ? 'Generating…' : 'Generate with AI'}
          </button>
        </div>
        <input
          type="text"
          value={aiInstruction}
          onChange={(e) => setAiInstruction(e.target.value)}
          maxLength={500}
          placeholder={
            'Optional — steer the AI, e.g. "focus on the safety angle for first-time parents" or "target the Chittagong market"'
          }
          className="w-full rounded-md border border-violet-200 bg-white px-3 py-2 text-xs focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500 dark:border-violet-800 dark:bg-gray-900"
        />
      </div>

      {/* Google-style preview */}
      <section className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        <h4 className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
          <Search size={14} /> Google search preview
        </h4>
        <div className="font-serif">
          <div className="truncate text-xs text-emerald-700">{previewUrl}</div>
          <div className="line-clamp-1 text-lg text-[#1a0dab] dark:text-blue-400">
            {previewTitle}
          </div>
          <div className="mt-1 line-clamp-2 text-sm text-gray-600 dark:text-gray-400">
            {previewDescription || 'No description set.'}
          </div>
        </div>
        <p className="mt-3 text-[11px] text-gray-400">
          Tip: a strong title includes the product type + main benefit + locale
          (e.g. <em>"Wooden Bowling Set – Eco-friendly Baby Toy in Bangladesh"</em>).
        </p>
      </section>

      {/* Main fields */}
      <section className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        <Field
          label="SEO title"
          help={`${(seo.seoTitle || '').length}/70 chars — what shows on Google + browser tabs`}
        >
          <input
            type="text"
            maxLength={70}
            value={seo.seoTitle}
            onChange={(e) => update({ seoTitle: e.target.value })}
            placeholder={product.name}
            className={inputCls}
          />
        </Field>

        <Field
          label="Meta description"
          help={`${(seo.seoDescription || '').length}/180 chars — the snippet under the title in search results`}
        >
          <textarea
            rows={3}
            maxLength={180}
            value={seo.seoDescription}
            onChange={(e) => update({ seoDescription: e.target.value })}
            placeholder="Eco-friendly, screen-free wooden toy designed for sensory development. Free delivery across Bangladesh."
            className={inputCls}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Focus keyword"
            help="The single phrase you most want this product to rank for"
          >
            <input
              type="text"
              maxLength={80}
              value={seo.focusKeyword}
              onChange={(e) => update({ focusKeyword: e.target.value })}
              placeholder="wooden bowling set bangladesh"
              className={inputCls}
            />
          </Field>
          <Field
            label="Brand"
            help="Override tenant default. Leave blank to use the store name."
          >
            <input
              type="text"
              value={seo.brand}
              onChange={(e) => update({ brand: e.target.value })}
              placeholder=""
              className={inputCls}
            />
          </Field>
        </div>

        <Field
          label="Additional keywords"
          help="Comma-separated. Cascaded WITH tenant defaults on the product page."
        >
          <input
            type="text"
            value={seo.keywords}
            onChange={(e) => update({ keywords: e.target.value })}
            placeholder="baby toy, kids learning toy, wooden toy bd, montessori"
            className={inputCls}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="GTIN (EAN/UPC/ISBN)">
            <input
              type="text"
              value={seo.gtin}
              onChange={(e) => update({ gtin: e.target.value })}
              className={inputCls}
            />
          </Field>
          <Field label="MPN (defaults to SKU)">
            <input
              type="text"
              value={seo.mpn}
              onChange={(e) => update({ mpn: e.target.value })}
              className={inputCls}
            />
          </Field>
          <Field label="Google product category">
            <input
              type="text"
              value={seo.googleProductCategory}
              onChange={(e) => update({ googleProductCategory: e.target.value })}
              placeholder="Toys & Games > Toys"
              className={inputCls}
            />
          </Field>
        </div>

        <Field
          label="Open Graph image URL"
          help="Shows when the product is shared on WhatsApp / Facebook / X. Defaults to the first product image."
        >
          <div className="flex items-start gap-3">
            <div className="flex-1 space-y-2">
              <input
                type="text"
                inputMode="url"
                value={seo.ogImageUrl}
                onChange={(e) => update({ ogImageUrl: e.target.value })}
                placeholder={product.images?.[0]?.src || ''}
                className={inputCls}
              />
              {/* Upload + Drive/URL import */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
                  <input
                    ref={ogFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={uploadOgImage}
                  />
                  {ogUploading ? <Spinner size={12} /> : <Upload size={12} />}
                  Upload
                </label>
                {product.images?.[0]?.src &&
                  seo.ogImageUrl !== product.images[0].src && (
                    <button
                      type="button"
                      onClick={() => update({ ogImageUrl: product.images[0].src })}
                      className="rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800"
                    >
                      Use product image
                    </button>
                  )}
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <LinkIcon
                    size={12}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
                  />
                  <input
                    type="text"
                    value={ogUrl}
                    onChange={(e) => setOgUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        importOgFromUrl();
                      }
                    }}
                    placeholder="Paste a Google Drive or image URL…"
                    className={inputCls + ' pl-7 text-xs'}
                  />
                </div>
                <button
                  type="button"
                  onClick={importOgFromUrl}
                  disabled={ogImporting || !ogUrl.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  {ogImporting ? <Spinner size={12} /> : <LinkIcon size={12} />}
                  Import
                </button>
              </div>
            </div>
            {(seo.ogImageUrl || product.images?.[0]?.src) && (
              <img
                src={resolveAssetUrl(seo.ogImageUrl || product.images?.[0]?.src)}
                alt=""
                className="h-14 w-14 shrink-0 rounded-md object-cover ring-1 ring-gray-200 dark:ring-gray-700"
              />
            )}
          </div>
        </Field>

        <Field label="Search engine indexing">
          <select
            value={seo.robots}
            onChange={(e) => update({ robots: e.target.value })}
            className={inputCls}
          >
            <option value="index,follow">Index — show in search results</option>
            <option value="noindex,follow">Noindex — hide from search results</option>
            <option value="noindex,nofollow">Noindex + nofollow — fully hidden</option>
          </select>
        </Field>
      </section>

      {/* FAQs */}
      <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <Sparkles size={14} className="text-amber-500" /> Product FAQs
            </h4>
            <p className="text-xs text-gray-500">
              Surfaces as FAQ rich snippets on Google AND helps ChatGPT /
              Perplexity / AI Overviews cite your product in answers.
            </p>
          </div>
          <button
            type="button"
            onClick={addFaq}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-xs font-medium hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-800"
          >
            <Plus size={12} /> Add FAQ
          </button>
        </div>

        {(seo.faqs || []).length === 0 && (
          <p className="rounded border border-dashed border-gray-300 p-4 text-center text-xs text-gray-400">
            No FAQs yet. Click <strong>Add FAQ</strong> to start.
          </p>
        )}

        {(seo.faqs || []).map((faq, i) => (
          <div
            key={i}
            className="space-y-2 rounded border border-gray-200 p-3 dark:border-gray-700"
          >
            <div className="flex items-start gap-2">
              <span className="mt-1 text-xs font-semibold text-gray-400">Q{i + 1}</span>
              <input
                type="text"
                value={faq.question}
                onChange={(e) => updateFaq(i, { question: e.target.value })}
                placeholder="Is this toy safe for babies under 1 year old?"
                className={inputCls + ' flex-1'}
                maxLength={200}
              />
              <button
                type="button"
                onClick={() => removeFaq(i)}
                className="text-gray-400 hover:text-red-500"
                title="Remove"
              >
                <Trash2 size={14} />
              </button>
            </div>
            <textarea
              rows={2}
              value={faq.answer}
              onChange={(e) => updateFaq(i, { answer: e.target.value })}
              placeholder="Yes. Made from EN-71 certified non-toxic wood with no sharp edges, suitable from 6 months."
              className={inputCls}
              maxLength={1500}
            />
          </div>
        ))}
      </section>

      {/* Structured-data markup */}
      <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-gray-500">
          Structured data (JSON-LD markup)
        </h4>
        <p className="text-[11px] text-gray-400">
          Your storefront already adds Product, FAQ & Breadcrumb markup to this
          page's <code>&lt;head&gt;</code> automatically. Paste any{' '}
          <strong>extra</strong> JSON-LD here (e.g. from a schema generator) and
          it's added too. Wrapped <code>&lt;script&gt;</code> tags are fine — we
          validate it's pure JSON before saving.
        </p>
        <textarea
          rows={5}
          value={seo.customJsonLd || ''}
          onChange={(e) => update({ customJsonLd: e.target.value })}
          placeholder='{ "@context": "https://schema.org", "@type": "Product", ... }'
          className={inputCls + ' font-mono text-xs'}
        />
      </section>

      {/* Saved with the rest of the product by "Save changes" below. */}
      <p className="flex items-center justify-end gap-1.5 text-[11px] text-gray-400">
        {saving && <Spinner size={12} />}
        {dirty
          ? 'Unsaved SEO changes — they save with “Save changes” below.'
          : 'These settings save with the product.'}
      </p>
    </div>
  );
}

export default forwardRef(ProductSeoEditor);

function Field({ label, help, children }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">
        {label}
      </label>
      {children}
      {help && <p className="mt-1 text-[11px] text-gray-400">{help}</p>}
    </div>
  );
}

const inputCls =
  'w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-600 dark:bg-gray-800';
