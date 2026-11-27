import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  X,
  Upload,
  Trash2,
  Save,
  Star,
  ArrowUp,
  ArrowDown,
  Boxes,
  AlertTriangle,
  CheckCircle2,
  Link as LinkIcon,
  Sparkles,
  Film,
  Plus,
} from 'lucide-react';
import clsx from 'clsx';
import Spinner from './Spinner.jsx';
import {
  createProduct,
  updateProduct,
  deleteProduct,
  uploadProductImage,
  uploadProductImageFromUrl,
  uploadProductVideo,
  deleteProductMedia,
  fetchProductCategories,
  fetchProductAttributes,
  createProductCategory,
  fetchProductTags,
  createProductTag,
  fetchProducts,
  saveProductPackage,
  fetchAllCostLots,
  writePageCopy,
  resolveAssetUrl,
} from '../api/client.js';
import RichTextEditor from './RichTextEditor.jsx';
import MultiSelect from './MultiSelect.jsx';
import ColorPicker from './ColorPicker.jsx';
import FilterSectionsEditor from './FilterSectionsEditor.jsx';
import NewCategoryDialog, { flattenTree } from './NewCategoryDialog.jsx';
import {
  readColors,
  buildAttributes,
  buildColorSwatchMeta,
  buildColorImageMeta,
  readColorImages,
  assignColorToImage,
  colorOfImage,
  imageKey,
} from '../lib/productAttributes.js';
import { swatchFor } from '../lib/colors.js';
import ProductSeoEditor from './ProductSeoEditor.jsx';
import ProductEngagementPanel from './ProductEngagementPanel.jsx';
import CostLotsManager from './CostLotsManager.jsx';
import PackageComponentsManager from './PackageComponentsManager.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import ImageLightbox from './ImageLightbox.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';

const EMPTY = {
  name: '',
  slug: '',
  sku: '',
  regular_price: '',
  sale_price: '',
  date_on_sale_from: '',
  date_on_sale_to: '',
  description: '',
  short_description: '',
  stock_quantity: '',
  manage_stock: true,
  stock_status: 'instock',
  status: 'publish',
  catalog_visibility: 'visible',
  featured: false,
  weight: '',
  dimensions: { length: '', width: '', height: '' },
  categories: [],
  tags: [],
  colors: [],
  // Which photo each colour shows on the storefront: { colour: filename }.
  colorImages: {},
  // Every other attribute the product already had (Type, Material, …) is
  // carried through untouched so saving colours never drops them.
  otherAttributes: [],
  images: [],
  videoUrl: '',
  extraSections: [],
  metaData: [],
};

// A product's video URL lives on meta_data under this key. Reused when
// reading (fromProduct) and writing (handleSave) so it round-trips.
const VIDEO_META_KEY = '_bb_product_video';

// Merchant-authored extra content blocks (title + rich HTML) shown on the
// storefront product page below the description — stored as a single
// JSON-encoded meta_data value, same pattern as the video URL above.
const SECTIONS_META_KEY = '_bb_extra_sections';

function readVideoUrl(p) {
  const meta = Array.isArray(p?.meta_data) ? p.meta_data : [];
  const hit = meta.find((m) => m?.key === VIDEO_META_KEY);
  return typeof hit?.value === 'string' ? hit.value : '';
}

function readExtraSections(p) {
  const meta = Array.isArray(p?.meta_data) ? p.meta_data : [];
  const hit = meta.find((m) => m?.key === SECTIONS_META_KEY);
  if (typeof hit?.value !== 'string' || !hit.value) return [];
  try {
    const parsed = JSON.parse(hit.value);
    return Array.isArray(parsed)
      ? parsed.map((s) => ({ title: s?.title || '', html: s?.html || '' }))
      : [];
  } catch {
    return [];
  }
}

// Return a new meta_data array with `key` set to `value`, replacing any
// existing entry for that key and leaving all others untouched.
function mergeMeta(meta, key, value) {
  const base = Array.isArray(meta) ? meta.filter((m) => m?.key !== key) : [];
  return [...base, { key, value }];
}

// A YouTube / Vimeo watch or share link → embeddable player URL. Returns
// null for anything that isn't a recognised YouTube/Vimeo link (a direct
// video file plays via <video> and needs no transform).
function embedUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return null;
  let m = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/,
  );
  if (m) return `https://www.youtube.com/embed/${m[1]}`;
  m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (m) return `https://player.vimeo.com/video/${m[1]}`;
  return null;
}

function fromProduct(p) {
  if (!p) return { ...EMPTY };
  return {
    id: p.id,
    name: p.name || '',
    slug: p.slug || '',
    sku: p.sku || '',
    regular_price: p.regular_price || p.price || '',
    sale_price: p.sale_price || '',
    date_on_sale_from: (p.date_on_sale_from || '').slice(0, 10),
    date_on_sale_to: (p.date_on_sale_to || '').slice(0, 10),
    description: p.description || '',
    short_description: p.short_description || '',
    stock_quantity: p.stock_quantity ?? '',
    manage_stock: p.manage_stock !== false,
    stock_status: p.stock_status || 'instock',
    status: p.status || 'publish',
    catalog_visibility: p.catalog_visibility || 'visible',
    featured: !!p.featured,
    weight: p.weight || '',
    dimensions: {
      length: p.dimensions?.length || '',
      width: p.dimensions?.width || '',
      height: p.dimensions?.height || '',
    },
    categories: (p.categories || []).map((c) => ({ id: c.id, name: c.name })),
    tags: (p.tags || []).map((t) => ({ id: t.id, name: t.name })),
    colors: readColors(p),
    colorImages: readColorImages(p),
    otherAttributes: (p.attributes || []).filter((a) => !/^colou?r$/i.test(String(a?.name || '').trim())),
    images: p.images || [],
    videoUrl: readVideoUrl(p),
    extraSections: readExtraSections(p),
    // Keep the product's existing meta_data so saving the video URL doesn't
    // clobber other keys (SEO, cost, WooCommerce internals, etc.).
    metaData: Array.isArray(p.meta_data) ? p.meta_data : [],
  };
}


function Section({ title, right, children }) {
  return (
    <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
          {title}
        </div>
        {right}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children, hint }) {
  return (
    <div>
      {label && (
        <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-400">
          {label}
        </label>
      )}
      {children}
      {hint && <div className="mt-1 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}

const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200';

// Small "write/improve with AI" pill shown above a description editor.
function AiWriteButton({ busy, disabled, onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 transition hover:bg-violet-100 disabled:opacity-50 dark:border-violet-800 dark:bg-violet-950/30 dark:text-violet-300"
    >
      {busy ? <Spinner size={11} /> : <Sparkles size={12} />}
      {busy ? 'Writing…' : label}
    </button>
  );
}

// Inline preview of the chosen product video — an embedded iframe for
// YouTube/Vimeo links, a native <video> for a direct file URL.
function VideoPreview({ url }) {
  const embed = embedUrl(url);
  if (embed) {
    return (
      <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black ring-1 ring-slate-200 dark:ring-slate-700">
        <iframe
          src={embed}
          title="Product video"
          className="absolute inset-0 h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }
  return (
    <video
      src={resolveAssetUrl(url)}
      controls
      preload="metadata"
      className="aspect-video w-full rounded-lg bg-black object-contain ring-1 ring-slate-200 dark:ring-slate-700"
    />
  );
}

export default function ProductDrawer({
  open,
  product,
  kind = 'single',
  onClose,
  onSaved,
}) {
  const [form, setForm] = useState(fromProduct(product));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [allCategories, setAllCategories] = useState([]);
  // Set while the "New category" dialog is open; carries the promise the
  // category picker is waiting on.
  const [newCategory, setNewCategory] = useState(null);
  // Categories shown parent-first and indented, so a sub-category reads as
  // one ("1 Year Old" ▸ "— 0-03 Months") in the picker.
  const categoryOptions = useMemo(
    () =>
      flattenTree(allCategories).map((c) => ({
        ...c,
        name: `${'— '.repeat(c.depth)}${c.name}`,
      })),
    [allCategories],
  );
  const dialog = useDialog();
  const toast = useToast();
  const [allTags, setAllTags] = useState([]);
  // Filter sections already in use across the shop, for suggestions.
  const [knownAttributes, setKnownAttributes] = useState([]);
  const fileRef = useRef(null);
  const videoRef = useRef(null);
  // The SEO panel saves through this handle as part of "Save changes".
  const seoRef = useRef(null);
  const videoUploadId = useId();
  // The video URL as it exists on the SAVED product right now — used to
  // know what to delete from disk once a replacement/removal is actually
  // saved. Deliberately NOT the same as form.videoUrl, which changes the
  // instant the operator picks a file or hits Remove, before Save is ever
  // clicked; deleting on that click alone would leave a broken video on
  // the live storefront if the drawer is closed without saving.
  const savedVideoUrlRef = useRef(form.videoUrl);
  // Drive / URL image import + AI description writing.
  const [driveUrl, setDriveUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [aiBusy, setAiBusy] = useState(''); // '' | 'short' | 'full'
  // Product video upload — progress 0..100 while a file uploads.
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);

  // Package-mode local state — only used when creating a NEW package
  // product. Components are kept in local state until the Woo product is
  // created; then we POST them via saveProductPackage(newId, {components}).
  const isPackageMode = kind === 'package' && !product;
  const [pkgComponents, setPkgComponents] = useState([]);
  const [pkgOptions, setPkgOptions] = useState([]);
  const [pkgMap, setPkgMap] = useState({});
  // productId → most recent cost lot's per-unit cost. Surfaced in the
  // package picker as the "buying price" hint.
  const [buyingPriceMap, setBuyingPriceMap] = useState({});
  // Image clicked in the picker / component rows → opens ImageLightbox.
  const [lightboxSrc, setLightboxSrc] = useState(null);

  useEffect(() => {
    if (open) {
      const fresh = fromProduct(product);
      setForm(fresh);
      savedVideoUrlRef.current = fresh.videoUrl;
      setError(null);
      setPkgComponents([]);
      // Lazy-load taxonomy lists once the drawer is opened.
      if (allCategories.length === 0)
        fetchProductCategories().then(setAllCategories).catch(() => {});
      if (knownAttributes.length === 0)
        fetchProductAttributes().then(setKnownAttributes).catch(() => {});
      if (allTags.length === 0)
        fetchProductTags().then(setAllTags).catch(() => {});
      // Load the products list + cost-lot index for the package picker.
      if (kind === 'package' && !product) {
        Promise.all([
          fetchProducts().catch(() => ({ items: [] })),
          fetchAllCostLots().catch(() => ({ items: [] })),
        ]).then(([prodRes, lotsRes]) => {
          const all = prodRes.items || [];
          setPkgOptions(
            all.map((p) => ({
              value: p.id,
              label: `${p.name}${p.sku ? ` · ${p.sku}` : ''}${
                typeof p.stock_quantity === 'number'
                  ? ` · ${p.stock_quantity} in stock`
                  : ''
              }`,
            })),
          );
          const map = {};
          for (const p of all) map[p.id] = p;
          setPkgMap(map);
          // Build "latest buying price" per productId. fetchAllCostLots
          // typically returns lots sorted by receivedAt desc — but we
          // still walk + reduce to be defensive about ordering.
          const lots = lotsRes.items || [];
          const buy = {};
          for (const lot of lots) {
            const pid = Number(lot.productId);
            if (!pid) continue;
            const lotTime = new Date(lot.receivedAt || 0).getTime();
            const cur = buy[pid];
            if (!cur || lotTime > cur.time) {
              buy[pid] = { cost: Number(lot.cost) || 0, time: lotTime };
            }
          }
          // Flatten to { pid: cost }.
          const flat = {};
          for (const [pid, v] of Object.entries(buy)) flat[pid] = v.cost;
          setBuyingPriceMap(flat);
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product, kind]);

  // Live computed-stock preview for the new-package picker — mirrors the
  // logic in PackageComponentsManager (MIN of stock / qty across rows).
  const pkgPreview = useMemo(() => {
    if (pkgComponents.length === 0) return { stock: 0, rows: [] };
    let min = Infinity;
    const rows = pkgComponents.map((c) => {
      const p = pkgMap[c.productId];
      const stock =
        typeof p?.stock_quantity === 'number' ? p.stock_quantity : 0;
      const qpp = Math.max(1, Number(c.quantityPerPackage) || 1);
      const allows = Math.floor(stock / qpp);
      if (allows < min) min = allows;
      const salePrice =
        Number(p?.sale_price) > 0
          ? Number(p.sale_price)
          : Number(p?.price) || Number(p?.regular_price) || 0;
      return {
        productId: c.productId,
        name: p?.name || `#${c.productId}`,
        sku: p?.sku || '',
        image: p?.images?.[0]?.src || '',
        stock,
        qpp,
        allows,
        salePrice,
        regularPrice: Number(p?.regular_price) || 0,
        buyingPrice: buyingPriceMap[c.productId] ?? null,
      };
    });
    return { stock: min === Infinity ? 0 : Math.max(0, min), rows };
  }, [pkgComponents, pkgMap, buyingPriceMap]);

  const addPkgComponent = (pid) => {
    if (!pid) return;
    if (pkgComponents.some((c) => Number(c.productId) === Number(pid))) {
      toast.info('That product is already a component of this package.');
      return;
    }
    setPkgComponents((cs) => [
      ...cs,
      {
        key: `new-${pid}-${Date.now()}`,
        productId: Number(pid),
        quantityPerPackage: 1,
      },
    ]);
  };
  const removePkgComponent = (key) =>
    setPkgComponents((cs) => cs.filter((c) => c.key !== key));
  const setPkgQty = (key, qty) =>
    setPkgComponents((cs) =>
      cs.map((c) =>
        c.key === key
          ? { ...c, quantityPerPackage: Math.max(1, Number(qty) || 1) }
          : c,
      ),
    );

  const isNew = !form.id;
  const setField = (k) => (e) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  // Once the merchant edits the slug by hand we stop deriving it from the
  // name — otherwise their wording would be silently overwritten on the
  // next keystroke in Name.
  const slugEdited = useRef(false);

  // Typing pass: spaces and underscores become hyphens immediately, but a
  // TRAILING hyphen survives so "flash-" can still become "flash-cards".
  // Leading/trailing hyphens are trimmed on blur instead.
  const slugifyLive = (raw) =>
    String(raw || '')
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-{2,}/g, '-');

  // Final shape, matching the backend's normalizeSlug exactly.
  const slugifyFinal = (raw) => slugifyLive(raw).replace(/^-+|-+$/g, '');

  const onNameChange = (e) => {
    const name = e.target.value;
    setForm((f) => ({
      ...f,
      name,
      // Only auto-fill on a NEW product. Editing an existing one leaves
      // the slug alone: it is a live URL, and changing it silently would
      // break inbound links and anything Google has indexed.
      ...(isNew && !slugEdited.current ? { slug: slugifyFinal(name) } : {}),
    }));
  };

  const onSlugChange = (e) => {
    slugEdited.current = true;
    setForm((f) => ({ ...f, slug: slugifyLive(e.target.value) }));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name,
        // Only send the slug when the merchant set one — a blank field means
        // "leave the current slug untouched" (WooCommerce keeps it).
        ...(form.slug && form.slug.trim() ? { slug: form.slug.trim() } : {}),
        sku: form.sku,
        regular_price: String(form.regular_price || '0'),
        sale_price: form.sale_price ? String(form.sale_price) : '',
        date_on_sale_from: form.date_on_sale_from || null,
        date_on_sale_to: form.date_on_sale_to || null,
        description: form.description,
        short_description: form.short_description,
        manage_stock: form.manage_stock,
        stock_quantity: form.manage_stock ? Number(form.stock_quantity || 0) : null,
        stock_status: form.stock_status,
        status: form.status,
        catalog_visibility: form.catalog_visibility,
        featured: !!form.featured,
        weight: form.weight ? String(form.weight) : '',
        dimensions: {
          length: String(form.dimensions.length || ''),
          width: String(form.dimensions.width || ''),
          height: String(form.dimensions.height || ''),
        },
        categories: form.categories.map((c) => ({ id: c.id })),
        tags: form.tags.map((t) => ({ id: t.id })),
        // Colours ride on the product's "Color" attribute: that's what the
        // shop's Color filter lists and what the product page turns into
        // swatches. Other attributes are preserved as-is.
        attributes: buildAttributes(form),
        images: form.images.map((img, i) => ({
          id: img.id,
          src: img.src,
          position: i,
        })),
        // Merge the video URL + extra sections into meta_data without
        // disturbing other keys. Empty string clears it (WooCommerce keeps
        // the key with ''). Blank sections (no title AND no content) are
        // dropped so an accidental "Add section" click doesn't ship an
        // empty card to the storefront.
        // Video, extra sections, colour shades and the colour→photo
        // pairing all live on meta_data — merged one key at a time so
        // nothing else on the product is disturbed.
        meta_data: [
          [VIDEO_META_KEY, form.videoUrl.trim()],
          [
            SECTIONS_META_KEY,
            JSON.stringify(
              form.extraSections.filter((s) => s.title.trim() || s.html.trim()),
            ),
          ],
          [buildColorSwatchMeta(form).key, buildColorSwatchMeta(form).value],
          [buildColorImageMeta(form).key, buildColorImageMeta(form).value],
        ].reduce((meta, [key, value]) => mergeMeta(meta, key, value), form.metaData),
      };
      const saved = isNew
        ? await createProduct(payload)
        : await updateProduct(form.id, payload);
      // The product now points at the NEW video (or none) — safe to clean
      // up the OLD file from disk. Only do this now, after the save has
      // actually landed; deleting on Remove/Replace's own click would
      // orphan a live storefront reference if the drawer got closed
      // without saving. Best-effort: a WordPress media URL is silently
      // ignored by the backend, and a failed delete never blocks the
      // save that already succeeded.
      const newVideoUrl = form.videoUrl.trim();
      const oldVideoUrl = savedVideoUrlRef.current;
      if (oldVideoUrl && oldVideoUrl !== newVideoUrl) {
        deleteProductMedia(oldVideoUrl).catch(() => {});
      }
      savedVideoUrlRef.current = newVideoUrl;
      // New-package flow: link components now that we have a productId.
      if (isNew && isPackageMode) {
        if (pkgComponents.length === 0) {
          toast.error(
            'Add at least one component before saving the package.',
          );
          setSaving(false);
          return;
        }
        try {
          const out = await saveProductPackage(saved.id, {
            components: pkgComponents.map((c) => ({
              productId: Number(c.productId),
              quantityPerPackage: Math.max(
                1,
                Number(c.quantityPerPackage) || 1,
              ),
            })),
          });
          toast.success(
            `Package created · computed stock: ${out.computed?.stock ?? '—'}`,
            { title: 'Package product ready' },
          );
        } catch (pkgErr) {
          // The Woo product was created but the package link failed.
          // Surface the error and keep the drawer open so the operator can
          // retry from the embedded manager (which now appears since the
          // product has been saved).
          setError(
            `Product created but package link failed: ${
              pkgErr.response?.data?.error || pkgErr.message
            }. Add components from the drawer below.`,
          );
          setForm(fromProduct(saved));
          setSaving(false);
          return;
        }
      }
      // The SEO panel has no save button of its own — its fields belong to
      // this same save. It no-ops when untouched, and throws when the
      // upsert fails, which keeps the drawer open on the error instead of
      // closing over edits that never landed.
      try {
        await seoRef.current?.save();
      } catch (seoErr) {
        setError(
          `Product saved, but its SEO settings could not be: ${
            seoErr.response?.data?.error || seoErr.message
          }`,
        );
        setForm(fromProduct(saved));
        onSaved(saved);
        setSaving(false);
        return;
      }
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
    const ok = await dialog.confirm({
      title: `Delete "${form.name}"?`,
      message:
        'This permanently removes the product from WooCommerce. Existing orders will keep their line items but the product itself will be gone.',
      confirmLabel: 'Delete product',
      variant: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await deleteProduct(form.id);
      toast.success(`"${form.name}" deleted`);
      onSaved(null);
      onClose();
    } catch (e) {
      const msg = e.response?.data?.error || e.message;
      setError(msg);
      toast.error(msg, { title: 'Delete failed' });
    } finally {
      setDeleting(false);
    }
  };

  const handleFile = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of files) {
        const { url, id } = await uploadProductImage(file);
        setForm((f) => ({ ...f, images: [...f.images, { id, src: url }] }));
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Import an image from a Google Drive (or any public) link.
  const importFromUrl = async () => {
    const url = driveUrl.trim();
    if (!url) return;
    setImporting(true);
    setError(null);
    try {
      const { url: src, id } = await uploadProductImageFromUrl(url);
      setForm((f) => ({ ...f, images: [...f.images, { id, src }] }));
      setDriveUrl('');
      toast.success('Image imported from link');
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setError(msg);
      toast.error(msg);
    } finally {
      setImporting(false);
    }
  };

  // Persist a video URL change (new upload, or '' to remove) onto the
  // SAVED product immediately, instead of only holding it in local form
  // state until the operator clicks the main Save button. Without this,
  // uploading a video, then closing the drawer without saving the rest of
  // the form, silently threw the upload away — reopening showed no video
  // at all, with no error to explain why.
  //
  // Only possible once the product actually exists (editing, not the
  // create-new-product flow) — there's nothing to attach media to yet on
  // a product that hasn't been created. In that case we fall back to the
  // old local-only behaviour; the video ships as part of the product's
  // initial creation payload when Save is clicked.
  const persistVideoUrl = async (newUrl) => {
    if (isNew || !form.id) {
      setForm((f) => ({ ...f, videoUrl: newUrl }));
      return true;
    }
    const mergedMeta = mergeMeta(form.metaData, VIDEO_META_KEY, newUrl);
    try {
      await updateProduct(form.id, { meta_data: mergedMeta });
    } catch (err) {
      toast.error(err.response?.data?.error || err.message, {
        title: 'Could not save the video to the product',
      });
      return false;
    }
    const oldUrl = savedVideoUrlRef.current;
    if (oldUrl && oldUrl !== newUrl) {
      deleteProductMedia(oldUrl).catch(() => {});
    }
    savedVideoUrlRef.current = newUrl;
    setForm((f) => ({ ...f, videoUrl: newUrl, metaData: mergedMeta }));
    return true;
  };

  // Upload a product video file → hosts it, then saves the URL onto the
  // product right away (see persistVideoUrl above).
  const handleVideoFile = async (e) => {
    const file = (e.target.files || [])[0];
    if (!file) return;
    if (!/^video\//i.test(file.type)) {
      toast.error('Please choose a video file (mp4, webm, or mov).');
      if (videoRef.current) videoRef.current.value = '';
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      toast.error('Video must be under 50 MB. Trim it or use a YouTube/Vimeo link.');
      if (videoRef.current) videoRef.current.value = '';
      return;
    }
    setVideoUploading(true);
    setVideoProgress(0);
    setError(null);
    try {
      const { url } = await uploadProductVideo(file, (evt) => {
        if (evt.total) setVideoProgress(Math.round((evt.loaded / evt.total) * 100));
      });
      const saved = await persistVideoUrl(url);
      toast.success(
        saved
          ? 'Video uploaded and saved to the product.'
          : 'Video uploaded, but not saved yet — click Save to attach it.',
      );
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setError(msg);
      toast.error(msg, { title: 'Video upload failed' });
    } finally {
      setVideoUploading(false);
      setVideoProgress(0);
      if (videoRef.current) videoRef.current.value = '';
    }
  };

  const clearVideo = async () => {
    const saved = await persistVideoUrl('');
    if (saved) toast.success('Video removed.');
  };

  // AI-write a product description. `which` is 'short' or 'full'.
  const writeDescription = async (which) => {
    setAiBusy(which);
    try {
      const { text } = await writePageCopy({
        pageTitle: 'Product page',
        sectionTitle: form.name || 'Product',
        fieldLabel:
          which === 'short' ? 'Short product description' : 'Full product description',
        fieldType: 'richtext',
        current: which === 'short' ? form.short_description : form.description,
        instruction:
          `Write a compelling product description for "${form.name || 'this product'}". ` +
          'Highlight benefits, materials, safety, and why parents will love it. ' +
          (which === 'short'
            ? 'Keep it to one short teaser paragraph.'
            : 'Use a short intro paragraph plus a bullet list of key features.'),
      });
      if (text) {
        setForm((f) => ({
          ...f,
          [which === 'short' ? 'short_description' : 'description']: text,
        }));
        toast.success('AI description ready — review and tweak as needed');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI write failed.');
    } finally {
      setAiBusy('');
    }
  };

  const removeImage = (idx) =>
    setForm((f) => ({ ...f, images: f.images.filter((_, i) => i !== idx) }));

  const moveImage = (idx, direction) => {
    setForm((f) => {
      const next = [...f.images];
      const target = idx + direction;
      if (target < 0 || target >= next.length) return f;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...f, images: next };
    });
  };

  const setFeatured = (idx) => {
    setForm((f) => {
      if (idx === 0) return f;
      const next = [...f.images];
      const [picked] = next.splice(idx, 1);
      return { ...f, images: [picked, ...next] };
    });
  };

  const addSection = () =>
    setForm((f) => ({
      ...f,
      extraSections: [...f.extraSections, { title: '', html: '' }],
    }));

  const updateSection = (idx, patch) =>
    setForm((f) => ({
      ...f,
      extraSections: f.extraSections.map((s, i) =>
        i === idx ? { ...s, ...patch } : s,
      ),
    }));

  const removeSection = (idx) =>
    setForm((f) => ({
      ...f,
      extraSections: f.extraSections.filter((_, i) => i !== idx),
    }));

  const moveSection = (idx, direction) => {
    setForm((f) => {
      const next = [...f.extraSections];
      const target = idx + direction;
      if (target < 0 || target >= next.length) return f;
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...f, extraSections: next };
    });
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative ml-auto flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div>
            <div className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              {isNew
                ? isPackageMode
                  ? 'New Package Product'
                  : 'New Product'
                : 'Edit Product'}
              {isNew && isPackageMode && (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 ring-1 ring-indigo-500/30 dark:text-indigo-300">
                  <Boxes size={10} /> Package
                </span>
              )}
            </div>
            {!isNew && (
              <div className="text-xs text-slate-500">
                ID #{form.id} · synced with WordPress
              </div>
            )}
            {isNew && isPackageMode && (
              <div className="text-xs text-slate-500">
                Bundles existing products · stock auto-computes from
                components
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <Section title="Basics">
            <Field label="Name">
              <input value={form.name} onChange={onNameChange} className={inputCls} placeholder="Product name" />
            </Field>
            <Field label="Slug (product URL)">
              <input
                value={form.slug}
                onChange={onSlugChange}
                onBlur={() =>
                  setForm((f) => ({ ...f, slug: slugifyFinal(f.slug) }))
                }
                className={inputCls}
                placeholder="auto-generated-from-name"
                spellCheck={false}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {form.slug?.trim()
                  ? `URL: /products/${form.slug.trim()}`
                  : isNew
                    ? 'Fills in from the product name — type here to set your own.'
                    : 'Leave blank to keep the current slug. Lowercase letters, numbers and hyphens only.'}
              </p>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="SKU">
                <input value={form.sku} onChange={setField('sku')} className={inputCls} />
              </Field>
              <Field label="Status">
                <select value={form.status} onChange={setField('status')} className={inputCls}>
                  <option value="publish">Published</option>
                  <option value="draft">Draft</option>
                  <option value="private">Private</option>
                  <option value="pending">Pending Review</option>
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Catalog visibility">
                <select value={form.catalog_visibility} onChange={setField('catalog_visibility')} className={inputCls}>
                  <option value="visible">Shop and search</option>
                  <option value="catalog">Shop only</option>
                  <option value="search">Search only</option>
                  <option value="hidden">Hidden</option>
                </select>
              </Field>
              <Field label="Featured product">
                <label className="flex h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                  <input
                    type="checkbox"
                    checked={form.featured}
                    onChange={(e) => setForm((f) => ({ ...f, featured: e.target.checked }))}
                  />
                  <Star size={13} className={form.featured ? 'text-amber-500' : 'text-slate-400'} />
                  <span className="text-slate-700 dark:text-slate-300">
                    {form.featured ? 'Featured on storefront' : 'Not featured'}
                  </span>
                </label>
              </Field>
            </div>
          </Section>

          <Section title="Pricing">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Regular price (৳)">
                <input type="number" value={form.regular_price} onChange={setField('regular_price')} className={inputCls} />
              </Field>
              <Field label="Sale price (৳)">
                <input type="number" value={form.sale_price} onChange={setField('sale_price')} className={inputCls} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sale starts">
                <input type="date" value={form.date_on_sale_from} onChange={setField('date_on_sale_from')} className={inputCls} />
              </Field>
              <Field label="Sale ends">
                <input type="date" value={form.date_on_sale_to} onChange={setField('date_on_sale_to')} className={inputCls} />
              </Field>
            </div>
          </Section>

          {isNew && isPackageMode && (
            <Section title="Package components">
              <div className="flex items-start gap-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                  <Boxes size={16} />
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Add the existing products that make up this package and the
                  quantity of each per package. On save, the package's stock
                  becomes <strong>MIN(component stock ÷ qty)</strong> and is
                  pushed back to WooCommerce automatically.
                </p>
              </div>

              <div
                className={clsx(
                  'flex items-center justify-between rounded-xl border p-3',
                  pkgPreview.stock > 0
                    ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20'
                    : 'border-rose-200 bg-rose-50/60 dark:border-rose-900/60 dark:bg-rose-950/20',
                )}
              >
                <div className="flex items-center gap-2 text-sm">
                  {pkgPreview.stock > 0 ? (
                    <CheckCircle2 size={14} className="text-emerald-600" />
                  ) : (
                    <AlertTriangle size={14} className="text-rose-600" />
                  )}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Computed stock (preview):
                  </span>
                  <span
                    className={clsx(
                      'font-mono text-base font-bold',
                      pkgPreview.stock > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400',
                    )}
                  >
                    {pkgPreview.stock}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                {pkgComponents.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/40 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
                    No components yet. Pick a product below to add it.
                  </div>
                ) : (
                  pkgComponents.map((c) => {
                    const row = pkgPreview.rows.find(
                      (r) => r.productId === c.productId,
                    );
                    const bottleneck =
                      row &&
                      row.allows === pkgPreview.stock &&
                      pkgComponents.length > 1;
                    return (
                      <div
                        key={c.key}
                        className={clsx(
                          'flex items-center gap-2 rounded-lg border bg-white p-2 dark:bg-slate-900',
                          bottleneck
                            ? 'border-amber-300 dark:border-amber-700'
                            : 'border-slate-200 dark:border-slate-700',
                        )}
                      >
                        {row?.image ? (
                          <button
                            type="button"
                            onClick={() => setLightboxSrc(resolveAssetUrl(row.image))}
                            title="Click to enlarge"
                            className="h-11 w-11 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400 dark:ring-slate-700"
                          >
                            <img
                              src={resolveAssetUrl(row.image)}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="h-11 w-11 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-slate-900 dark:text-white">
                              {row?.name}
                            </span>
                            {bottleneck && (
                              <span
                                className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300"
                                title="This component limits the package's stock"
                              >
                                bottleneck
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                            <span
                              className={clsx(
                                'rounded-md px-1 py-0.5 font-semibold',
                                (row?.stock ?? 0) > 0
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                              )}
                            >
                              stock: {row?.stock ?? 0}
                            </span>
                            {row?.salePrice > 0 && (
                              <span className="text-slate-600 dark:text-slate-300">
                                sale: ৳{row.salePrice}
                              </span>
                            )}
                            {row?.buyingPrice != null && (
                              <span className="text-slate-600 dark:text-slate-300">
                                buy: ৳{row.buyingPrice}
                              </span>
                            )}
                            <span>
                              → allows{' '}
                              <strong>{row?.allows ?? 0}</strong> package
                              {row?.allows === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                        <label className="flex items-center gap-1 text-[10px] text-slate-500">
                          qty/pkg
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={c.quantityPerPackage}
                            onChange={(e) =>
                              setPkgQty(c.key, e.target.value)
                            }
                            className="h-7 w-14 rounded-md border border-slate-200 bg-white px-1 text-center text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => removePkgComponent(c.key)}
                          title="Remove component"
                          className="rounded-md p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <div>
                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Add a component product
                </div>
                <SearchableSelect
                  options={pkgOptions}
                  value=""
                  onChange={(v) => addPkgComponent(v)}
                  placeholder="Search by name or SKU…"
                  renderOption={(o) => {
                    const p = pkgMap[o.value];
                    if (!p) return <span>{o.label}</span>;
                    const stock =
                      typeof p.stock_quantity === 'number'
                        ? p.stock_quantity
                        : null;
                    const sale =
                      Number(p.sale_price) > 0
                        ? Number(p.sale_price)
                        : Number(p.price) || Number(p.regular_price) || 0;
                    const buy = buyingPriceMap[p.id];
                    const img = resolveAssetUrl(p.images?.[0]?.src);
                    return (
                      <div className="flex w-full items-center gap-2">
                        {img ? (
                          <span
                            role="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLightboxSrc(img);
                            }}
                            title="Click to enlarge"
                            className="block h-10 w-10 shrink-0 overflow-hidden rounded-md ring-1 ring-slate-200 transition hover:ring-2 hover:ring-indigo-400 dark:ring-slate-700"
                          >
                            <img
                              src={img}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          </span>
                        ) : (
                          <span className="block h-10 w-10 shrink-0 rounded-md bg-slate-100 dark:bg-slate-800" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {p.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                            {stock != null && (
                              <span
                                className={clsx(
                                  'rounded-md px-1 py-0.5 font-semibold',
                                  stock > 0
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
                                )}
                              >
                                stock: {stock}
                              </span>
                            )}
                            {sale > 0 && <span>sale: ৳{sale}</span>}
                            {buy != null && <span>buy: ৳{buy}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />
              </div>
            </Section>
          )}

          {!isNew && (
            <CostLotsManager
              productId={form.id}
              productType={product?.type || 'simple'}
              legacyCost={
                Number(
                  (product?.meta_data || []).find(
                    (m) => m.key === '_wc_cog_cost',
                  )?.value,
                ) || 0
              }
              sellingPrice={
                Number(product?.sale_price) > 0
                  ? Number(product.sale_price)
                  : Number(product?.price) ||
                    Number(product?.regular_price) ||
                    0
              }
            />
          )}

          {!isNew && (
            <PackageComponentsManager
              productId={form.id}
              productName={form.name}
            />
          )}

          <Section title="Inventory">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.manage_stock}
                onChange={(e) => setForm((f) => ({ ...f, manage_stock: e.target.checked }))}
              />
              <span className="text-slate-700 dark:text-slate-300">Manage stock quantity</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              {form.manage_stock && (
                <Field label="Stock quantity">
                  <input type="number" value={form.stock_quantity} onChange={setField('stock_quantity')} className={inputCls} />
                </Field>
              )}
              <Field label="Stock status">
                <select value={form.stock_status} onChange={setField('stock_status')} className={inputCls}>
                  <option value="instock">In stock</option>
                  <option value="outofstock">Out of stock</option>
                  <option value="onbackorder">On backorder</option>
                </select>
              </Field>
            </div>
          </Section>

          <Section title="Shipping">
            <Field label="Weight (kg)">
              <input type="number" step="0.01" value={form.weight} onChange={setField('weight')} className={inputCls} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Length (cm)">
                <input type="number" step="0.1" value={form.dimensions.length} onChange={(e) => setForm((f) => ({ ...f, dimensions: { ...f.dimensions, length: e.target.value } }))} className={inputCls} />
              </Field>
              <Field label="Width (cm)">
                <input type="number" step="0.1" value={form.dimensions.width} onChange={(e) => setForm((f) => ({ ...f, dimensions: { ...f.dimensions, width: e.target.value } }))} className={inputCls} />
              </Field>
              <Field label="Height (cm)">
                <input type="number" step="0.1" value={form.dimensions.height} onChange={(e) => setForm((f) => ({ ...f, dimensions: { ...f.dimensions, height: e.target.value } }))} className={inputCls} />
              </Field>
            </div>
          </Section>

          <Section title="Description">
            <Field label="Short description" hint="Shown on category and search pages.">
              <div className="mb-1.5 flex justify-end">
                <AiWriteButton
                  busy={aiBusy === 'short'}
                  disabled={!!aiBusy}
                  onClick={() => writeDescription('short')}
                  label={form.short_description ? 'Improve with AI' : 'Write with AI'}
                />
              </div>
              <RichTextEditor
                value={form.short_description}
                onChange={(html) => setForm((f) => ({ ...f, short_description: html }))}
                placeholder="A one-paragraph teaser…"
                minHeight={100}
              />
            </Field>
            <Field label="Full description">
              <div className="mb-1.5 flex justify-end">
                <AiWriteButton
                  busy={aiBusy === 'full'}
                  disabled={!!aiBusy}
                  onClick={() => writeDescription('full')}
                  label={form.description ? 'Improve with AI' : 'Write with AI'}
                />
              </div>
              <RichTextEditor
                value={form.description}
                onChange={(html) => setForm((f) => ({ ...f, description: html }))}
                placeholder="Headings, bullets, links…"
                minHeight={200}
              />
            </Field>
          </Section>

          <Section
            title="Additional info sections"
            right={
              <button
                type="button"
                onClick={addSection}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Plus size={12} /> Add section
              </button>
            }
          >
            <p className="text-[11px] text-slate-500">
              Optional extra content blocks shown on the storefront below the
              description — e.g. Features, FAQs, sizing guide. Each is
              unique, real content written for this product; nothing here is
              shared across products, which is what search engines want to
              see.
            </p>
            {form.extraSections.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400 dark:border-slate-700">
                No extra sections yet.
              </p>
            ) : (
              <div className="space-y-3">
                {form.extraSections.map((s, i) => (
                  <div
                    key={i}
                    className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
                  >
                    <div className="mb-2 flex items-center gap-2">
                      <input
                        value={s.title}
                        onChange={(e) => updateSection(i, { title: e.target.value })}
                        placeholder="Section title, e.g. What's in the box"
                        className={clsx(inputCls, 'flex-1')}
                      />
                      <button
                        type="button"
                        onClick={() => moveSection(i, -1)}
                        disabled={i === 0}
                        title="Move up"
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSection(i, 1)}
                        disabled={i === form.extraSections.length - 1}
                        title="Move down"
                        className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-30 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSection(i)}
                        title="Remove section"
                        className="rounded-lg border border-rose-200 p-2 text-rose-500 hover:bg-rose-50 dark:border-rose-900/60 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <RichTextEditor
                      value={s.html}
                      onChange={(html) => updateSection(i, { html })}
                      placeholder="Write this section's content…"
                      minHeight={120}
                    />
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Organization">
            <Field
              label="Categories"
              hint="These are the shop's category filter. Type to search, or create one — a new category can sit under another (months under “1 Year Old”)."
            >
              <MultiSelect
                options={categoryOptions}
                value={form.categories}
                onChange={(next) =>
                  setForm((f) => ({
                    ...f,
                    // Strip the indent markers the options carry.
                    categories: next.map((c) => ({
                      ...c,
                      name: String(c.name).replace(/^(—\s)+/, ''),
                    })),
                  }))
                }
                onCreate={(name) =>
                  // Resolved by the dialog below once the merchant picks a
                  // parent (or "main category").
                  new Promise((resolve, reject) => {
                    setNewCategory({ name, resolve, reject });
                  })
                }
                placeholder="Add categories…"
              />
            </Field>
            <Field
              label="Colours"
              hint="Shoppers pick from these under the product image, and they become the shop's Colour filter. Leave empty if the product comes in one colour."
            >
              <ColorPicker
                value={form.colors}
                onChange={(next) => setForm((f) => ({ ...f, colors: next }))}
              />
            </Field>
            <Field
              label="Filter sections"
              hint="Extra groups in the shop's filter sidebar, next to Categories and Colour — e.g. a Material section with Wood, Plastic, Cloth. A section appears in the shop as soon as a product uses it."
            >
              <FilterSectionsEditor
                value={form.otherAttributes}
                onChange={(next) => setForm((f) => ({ ...f, otherAttributes: next }))}
                known={knownAttributes}
              />
            </Field>
            <Field label="Tags" hint="Useful for promotional pills like Bestseller, New Arrival, etc.">
              <MultiSelect
                options={allTags}
                value={form.tags}
                onChange={(next) => setForm((f) => ({ ...f, tags: next }))}
                onCreate={async (name) => {
                  const created = await createProductTag({ name });
                  setAllTags((all) => [...all, created]);
                  return created;
                }}
                placeholder="Add tags…"
              />
            </Field>
          </Section>

          <Section title="Images">
            {form.colors.length > 1 && (
              <p className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                This product comes in {form.colors.length} colours — pick which photo each colour
                shows. Choosing a colour on the shop swaps the main image to its photo. Each colour
                goes on one photo.
              </p>
            )}
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {form.images.map((img, i) => (
                <div key={img.id || img.src || i} className="space-y-1">
                <div
                  className="group relative aspect-square overflow-hidden rounded-lg ring-1 ring-slate-200 dark:ring-slate-700"
                >
                  <img src={resolveAssetUrl(img.src)} alt="" className="h-full w-full object-cover" />
                  {i === 0 && (
                    <div className="absolute left-1 top-1 inline-flex items-center gap-1 rounded-md bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                      <Star size={9} /> Featured
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-black/60 px-1 py-1 opacity-0 transition group-hover:opacity-100">
                    <div className="flex gap-0.5">
                      {i !== 0 && (
                        <button
                          onClick={() => setFeatured(i)}
                          title="Set as featured"
                          className="rounded bg-white/20 p-1 text-white hover:bg-white/30"
                        >
                          <Star size={11} />
                        </button>
                      )}
                      <button
                        onClick={() => moveImage(i, -1)}
                        disabled={i === 0}
                        title="Move up"
                        className="rounded bg-white/20 p-1 text-white hover:bg-white/30 disabled:opacity-30"
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        onClick={() => moveImage(i, 1)}
                        disabled={i === form.images.length - 1}
                        title="Move down"
                        className="rounded bg-white/20 p-1 text-white hover:bg-white/30 disabled:opacity-30"
                      >
                        <ArrowDown size={11} />
                      </button>
                    </div>
                    <button
                      onClick={() => removeImage(i)}
                      title="Remove"
                      className="rounded bg-rose-500/80 p-1 text-white hover:bg-rose-500"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                  {/* The colour this photo belongs to, as a corner chip. */}
                  {colorOfImage(form.colorImages, img.src) && (
                    <span className="pointer-events-none absolute right-1 top-1 inline-flex items-center gap-1 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 shadow-sm">
                      <span
                        className="h-2 w-2 rounded-full ring-1 ring-black/10"
                        style={{
                          background: swatchFor(
                            colorOfImage(form.colorImages, img.src),
                            (form.colors.find(
                              (c) => c.name === colorOfImage(form.colorImages, img.src),
                            ) || {}).hex,
                          ),
                        }}
                      />
                      {colorOfImage(form.colorImages, img.src)}
                    </span>
                  )}
                </div>
                {form.colors.length > 1 && (
                  <select
                    value={colorOfImage(form.colorImages, img.src)}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        colorImages: assignColorToImage(
                          f.colorImages,
                          e.target.value,
                          imageKey(img.src),
                        ),
                      }))
                    }
                    aria-label={`Colour shown by photo ${i + 1}`}
                    className="w-full rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-600 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <option value="">No colour</option>
                    {form.colors.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
                </div>
              ))}
              <label className="flex aspect-square cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-slate-300 text-slate-400 transition hover:border-emerald-500 hover:text-emerald-500 dark:border-slate-700">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleFile}
                />
                {uploading ? (
                  <Spinner size={24} />
                ) : (
                  <Upload size={20} />
                )}
              </label>
            </div>
            {/* Import from a Google Drive / public image link */}
            <div className="mt-2 flex items-center gap-2">
              <div className="relative flex-1">
                <LinkIcon
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      importFromUrl();
                    }
                  }}
                  placeholder="Paste a Google Drive or image URL…"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="button"
                onClick={importFromUrl}
                disabled={importing || !driveUrl.trim()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {importing ? <Spinner size={12} /> : <LinkIcon size={13} />}
                Import
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              First image is the featured / main product image. Hover any tile to reorder, set featured, or remove. Upload files, or import from a Google Drive link (set it to <strong>“Anyone with the link”</strong> first). All images are saved to your WordPress Media Library.
            </p>
          </Section>

          <Section title="Product video">
            {form.videoUrl ? (
              <div className="space-y-2">
                <VideoPreview url={form.videoUrl} />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => videoRef.current?.click()}
                    disabled={videoUploading}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Upload size={12} /> Replace video
                  </button>
                  <button
                    type="button"
                    onClick={clearVideo}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </div>
            ) : (
              <label
                htmlFor={videoUploadId}
                className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-300 py-6 text-slate-400 transition hover:border-emerald-500 hover:text-emerald-500 dark:border-slate-700"
              >
                {videoUploading ? (
                  <>
                    <Spinner size={20} />
                    <span className="text-xs font-medium">
                      Uploading… {videoProgress}%
                    </span>
                    <span className="h-1 w-40 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <span
                        className="block h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${videoProgress}%` }}
                      />
                    </span>
                  </>
                ) : (
                  <>
                    <Film size={20} />
                    <span className="text-xs font-medium">Upload a video</span>
                    <span className="text-[10px] text-slate-400">
                      MP4 / WebM / MOV · up to 50 MB
                    </span>
                  </>
                )}
              </label>
            )}
            <input
              id={videoUploadId}
              ref={videoRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              className="hidden"
              onChange={handleVideoFile}
            />

            <div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-slate-400">
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
              or paste a link
              <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
            </div>
            <div className="relative">
              <LinkIcon
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="url"
                value={form.videoUrl}
                onChange={(e) => setForm((f) => ({ ...f, videoUrl: e.target.value }))}
                placeholder="YouTube / Vimeo / direct .mp4 URL…"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Shown on the storefront as the <strong>2nd</strong> gallery item,
              right after the featured image. Paste a YouTube or Vimeo link, a
              direct <code>.mp4</code> URL, or upload a file.
            </p>
          </Section>

          {/*
            SEO panel — only available once the product exists in WC.
            For a freshly-created product the merchant needs to save it
            first so the WC id is known; we show a placeholder hint
            until then.
          */}
          <Section title="SEO & AI search">
            {form.id ? (
              <ProductSeoEditor
                ref={seoRef}
                wooProductId={form.id}
                productSlug={form.slug}
              />
            ) : (
              <p className="rounded border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                Save the product first to configure its SEO settings.
              </p>
            )}
          </Section>

          {/* Storefront engagement — views + heart reactions. Only once the
              product exists in WC (so we have its id to key the stats). */}
          {form.id && (
            <Section title="Engagement">
              <ProductEngagementPanel productId={form.id} />
            </Section>
          )}
        </div>

        <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-slate-200/70 bg-white/80 px-5 py-3 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          {!isNew ? (
            <button
              onClick={handleDelete}
              disabled={deleting || saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              {deleting ? <Spinner size={13} /> : <Trash2 size={13} />}
              Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              onClick={onClose}
              disabled={saving || deleting}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={
                saving ||
                deleting ||
                !form.name ||
                (isNew && isPackageMode && pkgComponents.length === 0)
              }
              className={clsx(
                'inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50',
                isNew && isPackageMode
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700',
              )}
            >
              {saving ? <Spinner size={13} /> : <Save size={13} />}
              {isNew
                ? isPackageMode
                  ? 'Create package product'
                  : 'Create product'
                : 'Save changes'}
            </button>
          </div>
        </div>
      </div>

      <ImageLightbox
        src={lightboxSrc}
        onClose={() => setLightboxSrc(null)}
      />

      {newCategory && (
        <NewCategoryDialog
          initialName={newCategory.name}
          categories={allCategories}
          onCancel={() => {
            newCategory.reject(new Error('cancelled'));
            setNewCategory(null);
          }}
          onCreate={async ({ name, parent }) => {
            const created = await createProductCategory({ name, parent });
            setAllCategories((all) => [...all, created]);
            newCategory.resolve(created);
            setNewCategory(null);
          }}
        />
      )}
    </div>
  );
}
