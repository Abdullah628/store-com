import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FileText,
  Home,
  ShoppingBag,
  Mail,
  Gift,
  ScrollText,
  PanelTop,
  PanelBottom,
  Plus,
  Layout,
} from 'lucide-react';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import { useDialog } from './Dialog.jsx';
import {
  listStorefrontPages,
  createCustomPage,
  deleteCustomPage,
} from '../api/client.js';

// The storefront-pages grid, designed to live INSIDE the Storefront
// settings page as a tab (not its own sidebar route). 4 cards per row,
// grouped by category. Clicking a card opens the per-page editor at
// /storefront-pages/<slug>. Header & Footer content are edited here
// too (they show under the "Header & Footer" group).

const CATEGORY_LABEL = {
  home: 'Home',
  content: 'Content pages',
  system: 'System pages',
  policy: 'Policies',
  chrome: 'Header & Footer',
  custom: 'Custom pages',
};

const CATEGORY_ORDER = ['home', 'chrome', 'content', 'system', 'policy', 'custom'];

const ICON_BY_SLUG = {
  home: Home,
  about: ScrollText,
  contact: Mail,
  gifting: Gift,
  shop: ShoppingBag,
  blog: ScrollText,
  'not-found': FileText,
  header: PanelTop,
  footer: PanelBottom,
};

export default function StorefrontPagesGrid() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const toast = useToast();
  const dialog = useDialog();
  const navigate = useNavigate();

  async function load() {
    setLoading(true);
    try {
      const { items: rows } = await listStorefrontPages();
      setItems(rows);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load pages.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleCreate() {
    const title = await dialog.prompt({
      title: 'New page',
      message: 'Give your page a title. You can edit its content next.',
      placeholder: 'e.g. Shipping Info',
      confirmLabel: 'Create page',
    });
    if (!title || !title.trim()) return;
    setCreating(true);
    try {
      const { page } = await createCustomPage({ title: title.trim() });
      toast.success('Page created.');
      navigate(`/storefront-pages/${page.slug}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not create page.');
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(slug, title) {
    const ok = await dialog.confirm({
      title: 'Delete page?',
      message: `"${title}" will be removed from your storefront.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteCustomPage(slug);
      toast.success('Page deleted.');
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not delete page.');
    }
  }

  const grouped = {};
  for (const item of items) {
    if (!grouped[item.category]) grouped[item.category] = [];
    grouped[item.category].push(item);
  }
  const orderedCategories = CATEGORY_ORDER.filter((c) => grouped[c]?.length);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Edit the content of every storefront page — text, images, and
          sections — plus your site header &amp; footer. Click a page to open
          its editor with a live preview.
        </p>
        <button
          type="button"
          onClick={handleCreate}
          disabled={creating}
          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {creating ? <Spinner size={13} /> : <Plus size={13} />}
          New page
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        orderedCategories.map((cat) => (
          <section key={cat}>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">
              {CATEGORY_LABEL[cat] || cat}
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {grouped[cat].map((item) => (
                <PageCard
                  key={item.slug}
                  item={item}
                  onDelete={
                    item.kind === 'custom'
                      ? () => handleDelete(item.slug, item.title)
                      : null
                  }
                />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function PageCard({ item, onDelete }) {
  const Icon = ICON_BY_SLUG[item.slug] || Layout;
  return (
    <div className="group relative">
      <Link
        to={`/storefront-pages/${item.slug}`}
        className="block rounded-xl border border-slate-200 bg-white p-5 transition hover:border-emerald-400 hover:shadow-md dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
            <Icon size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {item.title}
            </h4>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {item.routePath === '__chrome__' ? 'Header / Footer' : item.routePath}
            </p>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
          <span>{item.hasOverrides ? 'Customised' : 'Default content'}</span>
          {item.status === 'draft' && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-700">
              Draft
            </span>
          )}
        </div>
      </Link>
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete page"
          className="absolute right-3 top-3 hidden text-[11px] font-semibold text-rose-500 hover:underline group-hover:block"
        >
          Delete
        </button>
      )}
    </div>
  );
}
