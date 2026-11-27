import { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Eye,
  Heart,
  MessageSquare,
  ArrowLeft,
  Upload,
  X,
  Search,
  Sparkles,
  Save,
} from 'lucide-react';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import RichTextEditor from '../components/RichTextEditor.jsx';
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import {
  listBlogPosts,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
  listBlogCategories,
  listBlogComments,
  moderateBlogComment,
  deleteBlogComment,
  uploadPageImage,
  resolveAssetUrl,
  fetchBlogFakeMetrics,
  setBlogFakeMetrics,
  generateBlogPost,
} from '../api/client.js';

const inputCls =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

const EMPTY_POST = {
  title: '',
  slug: '',
  excerpt: '',
  body: '',
  heroImageUrl: '',
  heroImageAlt: '',
  category: '',
  authorName: '',
  authorAvatarUrl: '',
  status: 'draft',
  seo: { title: '', description: '', keywords: '', ogImageUrl: '' },
};

export default function Blog() {
  const [tab, setTab] = useState('posts'); // posts | comments
  const [editing, setEditing] = useState(null); // null | 'new' | post object

  if (editing) {
    return <PostEditor initial={editing} onClose={() => setEditing(null)} />;
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title="Blog"
        right={
          tab === 'posts' ? (
            <button
              type="button"
              onClick={() => setEditing('new')}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus size={14} /> New post
            </button>
          ) : null
        }
      />
      <div className="border-b border-slate-200 px-4 dark:border-slate-700">
        <div className="flex gap-1">
          {[
            { key: 'posts', label: 'Posts' },
            { key: 'comments', label: 'Comments' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${
                tab === t.key
                  ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'posts' ? (
          <PostsList onEdit={(p) => setEditing(p)} />
        ) : (
          <CommentsModeration />
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Posts list ───────────────────────────── */

function PostsList({ onEdit }) {
  const toast = useToast();
  const dialog = useDialog();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  async function load() {
    setLoading(true);
    try {
      const { items } = await listBlogPosts();
      setPosts(items || []);
    } catch {
      toast.error('Could not load posts.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function remove(post) {
    const ok = await dialog.confirm({
      title: 'Delete post',
      message: `Delete “${post.title}”? This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteBlogPost(post.id);
      setPosts((p) => p.filter((x) => x.id !== post.id));
      toast.success('Post deleted.');
    } catch {
      toast.error('Delete failed.');
    }
  }

  const filtered = posts.filter((p) =>
    q ? p.title.toLowerCase().includes(q.toLowerCase()) : true,
  );

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <div className="relative max-w-xs">
        <Search
          size={14}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search posts…"
          className={inputCls + ' pl-8'}
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 py-16 text-center text-sm text-slate-400 dark:border-slate-700">
          No posts yet. Click “New post” to write your first article.
        </div>
      ) : (
        filtered.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-4 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="h-14 w-20 shrink-0 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
              {p.heroImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={resolveAssetUrl(p.heroImageUrl)}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {p.title}
                </span>
                <StatusPill status={p.status} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                {p.category && <span>· {p.category}</span>}
                <span className="inline-flex items-center gap-1">
                  <Eye size={12} /> {p.views ?? 0}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Heart size={12} /> {p.loveCount ?? 0}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MessageSquare size={12} /> {p.commentsCount ?? 0}
                  {p.commentsPending > 0 && (
                    <span className="ml-1 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-700">
                      {p.commentsPending} pending
                    </span>
                  )}
                </span>
                <span>· {(p.impressions ?? 0).toLocaleString()} impressions</span>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => onEdit(p)}
                className="rounded-md border border-slate-300 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-600 dark:hover:bg-slate-800"
                title="Edit"
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                onClick={() => remove(p)}
                className="rounded-md border border-slate-300 p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-600"
                title="Delete"
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function StatusPill({ status }) {
  const live = status === 'published';
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        live
          ? 'bg-emerald-100 text-emerald-700'
          : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
      }`}
    >
      {live ? 'Published' : 'Draft'}
    </span>
  );
}

/* ───────────────────────────── Post editor ──────────────────────────── */

function PostEditor({ initial, onClose }) {
  const toast = useToast();
  const isNew = initial === 'new';
  const [form, setForm] = useState(
    isNew ? { ...EMPTY_POST } : { ...EMPTY_POST, ...initial, seo: { ...EMPTY_POST.seo, ...(initial.seo || {}) } },
  );
  // Once a new post is created, we keep editing it via its id (so a
  // second save updates rather than creating a duplicate).
  const [currentId, setCurrentId] = useState(isNew ? null : initial.id);
  const [saving, setSaving] = useState(false);
  const [categories, setCategories] = useState([]);
  const [aiOpen, setAiOpen] = useState(isNew);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiForm, setAiForm] = useState({
    topic: '',
    keywords: '',
    audience: '',
    tone: '',
    instruction: '',
  });

  useEffect(() => {
    listBlogCategories()
      .then(({ items }) => setCategories(items || []))
      .catch(() => {});
  }, []);

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }
  function setSeo(key, value) {
    setForm((f) => ({ ...f, seo: { ...f.seo, [key]: value } }));
  }

  async function save(nextStatus) {
    if (!form.title.trim()) {
      toast.error('Title is required.');
      return;
    }
    setSaving(true);
    const payload = { ...form, status: nextStatus || form.status };
    try {
      if (currentId) {
        const { item } = await updateBlogPost(currentId, payload);
        setForm({ ...EMPTY_POST, ...item, seo: { ...EMPTY_POST.seo, ...(item.seo || {}) } });
        toast.success('Post saved.');
      } else {
        const { item } = await createBlogPost(payload);
        setCurrentId(item.id);
        setForm({ ...EMPTY_POST, ...item, seo: { ...EMPTY_POST.seo, ...(item.seo || {}) } });
        toast.success('Post created.');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function generateWithAi() {
    if (!aiForm.topic.trim()) {
      toast.error('Enter a topic first.');
      return;
    }
    setAiBusy(true);
    try {
      const { post } = await generateBlogPost(aiForm);
      setForm((f) => ({
        ...f,
        title: post.title || f.title,
        slug: post.slug || f.slug,
        excerpt: post.excerpt || f.excerpt,
        body: post.body || f.body,
        category: post.category || f.category,
        seo: {
          ...f.seo,
          title: post.seo?.title || f.seo.title,
          description: post.seo?.description || f.seo.description,
          keywords: post.seo?.keywords || f.seo.keywords,
        },
      }));
      toast.success('AI wrote your post — review, then Save.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI generation failed.');
    } finally {
      setAiBusy(false);
    }
  }

  const postId = currentId;

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <TopBar
        title={
          <span className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"
            >
              <ArrowLeft size={14} /> Blog
            </button>
            <span className="text-slate-400">/</span>
            <span>{isNew && !form.id ? 'New post' : 'Edit post'}</span>
          </span>
        }
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => save('draft')}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
            >
              {saving ? <Spinner size={12} /> : null} Save draft
            </button>
            <button
              type="button"
              onClick={() => save('published')}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {saving ? <Spinner size={12} /> : null} Publish
            </button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-6 p-6">
          {/* AI generate — writes the whole post from a topic + keywords */}
          <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 dark:border-violet-800 dark:bg-violet-950/30">
            <button
              type="button"
              onClick={() => setAiOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <span className="flex items-center gap-2 text-sm font-bold text-violet-800 dark:text-violet-300">
                <Sparkles size={15} /> Generate this post with AI
              </span>
              <span className="text-xs font-medium text-violet-600 dark:text-violet-400">
                {aiOpen ? 'Hide' : 'Give it a topic + keywords'}
              </span>
            </button>
            {aiOpen && (
              <div className="mt-3 space-y-3">
                <p className="text-xs text-violet-700/80 dark:text-violet-400/70">
                  Writes the full title, slug, excerpt, body — with proper
                  H2/H3 headings, paragraphs and lists — plus SEO title,
                  description &amp; keywords. Review and edit before saving.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Topic" hint="Required — what is this post about?">
                    <input
                      value={aiForm.topic}
                      onChange={(e) =>
                        setAiForm((f) => ({ ...f, topic: e.target.value }))
                      }
                      placeholder="e.g. How to pick the right toy for a 1-year-old"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Target keywords" hint="Comma-separated.">
                    <input
                      value={aiForm.keywords}
                      onChange={(e) =>
                        setAiForm((f) => ({ ...f, keywords: e.target.value }))
                      }
                      placeholder="montessori toys, baby toy guide bangladesh"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Audience (optional)">
                    <input
                      value={aiForm.audience}
                      onChange={(e) =>
                        setAiForm((f) => ({ ...f, audience: e.target.value }))
                      }
                      placeholder="First-time parents"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Tone (optional)">
                    <input
                      value={aiForm.tone}
                      onChange={(e) =>
                        setAiForm((f) => ({ ...f, tone: e.target.value }))
                      }
                      placeholder="Warm, friendly, expert"
                      className={inputCls}
                    />
                  </Field>
                </div>
                <Field label="Extra instruction (optional)">
                  <input
                    value={aiForm.instruction}
                    onChange={(e) =>
                      setAiForm((f) => ({ ...f, instruction: e.target.value }))
                    }
                    placeholder="Anything else to steer the AI"
                    className={inputCls}
                  />
                </Field>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={generateWithAi}
                    disabled={aiBusy}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-600 px-3.5 py-2 text-xs font-semibold text-white shadow disabled:opacity-50"
                  >
                    {aiBusy ? <Spinner size={13} /> : <Sparkles size={14} />}
                    {aiBusy ? 'Writing…' : 'Generate post'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Core */}
          <Field label="Title">
            <input
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              placeholder="Article title"
              className={inputCls}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Slug" hint="Leave blank to auto-generate from the title.">
              <input
                value={form.slug}
                onChange={(e) => set('slug', e.target.value)}
                placeholder="my-article"
                className={inputCls}
              />
            </Field>
            <Field label="Category">
              <input
                list="blog-cats"
                value={form.category}
                onChange={(e) => set('category', e.target.value)}
                placeholder="e.g. Parenting"
                className={inputCls}
              />
              <datalist id="blog-cats">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
          </div>

          <Field label="Cover image">
            <ImageUpload
              value={form.heroImageUrl}
              onChange={(v) => set('heroImageUrl', v)}
            />
            <input
              value={form.heroImageAlt}
              onChange={(e) => set('heroImageAlt', e.target.value)}
              placeholder="Image alt text (describe the image — for SEO + accessibility)"
              className={inputCls + ' mt-2'}
            />
          </Field>

          <Field label="Excerpt" hint="Short summary shown on cards + used as the meta description fallback.">
            <textarea
              rows={2}
              value={form.excerpt}
              onChange={(e) => set('excerpt', e.target.value)}
              className={inputCls}
            />
          </Field>

          <Field label="Body">
            <RichTextEditor
              value={form.body}
              onChange={(html) => set('body', html)}
              placeholder="Write your article…"
              minHeight={280}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Author name">
              <input
                value={form.authorName}
                onChange={(e) => set('authorName', e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Author avatar">
              <ImageUpload
                value={form.authorAvatarUrl}
                onChange={(v) => set('authorAvatarUrl', v)}
                compact
              />
            </Field>
          </div>

          {/* SEO — green card to match the page editor */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
            <h3 className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300">
              SEO & meta
            </h3>
            <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/70">
              Control how this post appears on Google + social shares. Empty
              fields fall back to the title / excerpt.
            </p>
            <div className="mt-4 space-y-4">
              <Field label="Meta title" hint="≤ 60 chars recommended.">
                <input
                  value={form.seo.title}
                  onChange={(e) => setSeo('title', e.target.value)}
                  maxLength={70}
                  className={inputCls}
                />
              </Field>
              <Field label="Meta description" hint="≤ 160 chars recommended.">
                <textarea
                  rows={2}
                  value={form.seo.description}
                  onChange={(e) => setSeo('description', e.target.value)}
                  maxLength={180}
                  className={inputCls}
                />
              </Field>
              <Field label="Keywords" hint="Comma-separated.">
                <input
                  value={form.seo.keywords}
                  onChange={(e) => setSeo('keywords', e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field
                label="Social share image (OG)"
                hint="1200×630 works best. Falls back to the cover image."
              >
                <ImageUpload
                  value={form.seo.ogImageUrl}
                  onChange={(v) => setSeo('ogImageUrl', v)}
                />
              </Field>
            </div>
          </div>

          {/* Social-proof (fake) metrics */}
          {postId && <PostFakeMetrics postId={postId} />}

          {/* Per-post comments moderation */}
          {postId && <PostComments postId={postId} />}
        </div>
      </div>
    </div>
  );
}

/* ─────────── Blog social-proof (fake) metrics ─────────── */

function PostFakeMetrics({ postId }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [fake, setFake] = useState({ enabled: true, views: 0, impressions: 0, reactions: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchBlogFakeMetrics(postId)
      .then((d) => {
        setData(d);
        if (d.fake) setFake(d.fake);
      })
      .catch(() => {});
  }, [postId]);

  async function save(patch) {
    setBusy(true);
    try {
      const d = await setBlogFakeMetrics(postId, patch);
      setData(d);
      if (d.fake) setFake(d.fake);
      toast.success('Social-proof numbers updated.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const real = data?.real || { views: 0, impressions: 0, reactions: 0 };
  const numCls = 'h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

  return (
    <div className="mt-6 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <Sparkles size={14} className="text-amber-500" /> Social proof (fake boost)
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={fake.enabled}
          onClick={() => {
            const next = { ...fake, enabled: !fake.enabled };
            setFake(next);
            save({ enabled: next.enabled });
          }}
          className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${fake.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'}`}
        >
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${fake.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        Added to real counts on the storefront. Real now: {real.views} views · {real.reactions} loves.
      </p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {['views', 'impressions', 'reactions'].map((k) => (
          <label key={k} className="block">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">{k}</span>
            <input
              type="number"
              min="0"
              value={fake[k]}
              onChange={(e) => setFake((f) => ({ ...f, [k]: Math.max(0, Number(e.target.value) || 0) }))}
              className={numCls}
            />
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() => save({ views: fake.views, impressions: fake.impressions, reactions: fake.reactions })}
        disabled={busy}
        className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
      >
        {busy ? <Spinner size={11} /> : <Save size={12} />} Save numbers
      </button>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

/* ─────────────────────────── Image uploader ─────────────────────────── */

function ImageUpload({ value, onChange, compact }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      toast.error('Please choose an image.');
      return;
    }
    setUploading(true);
    try {
      const { url } = await uploadPageImage(file);
      onChange(url);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Upload failed.');
    } finally {
      setUploading(false);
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
      <div className="flex gap-2">
        <input
          type="url"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste an image URL or upload"
          className={inputCls + ' flex-1'}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 text-xs font-medium hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800"
        >
          {uploading ? <Spinner size={12} /> : <Upload size={13} />}
          Upload
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="inline-flex items-center rounded-md border border-slate-300 px-2.5 text-slate-500 hover:bg-slate-50 dark:border-slate-600"
            title="Clear"
          >
            <X size={14} />
          </button>
        )}
      </div>
      {value && !compact && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolveAssetUrl(value)}
          alt=""
          className="h-32 w-full rounded-md border border-slate-200 object-cover dark:border-slate-700"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      )}
    </div>
  );
}

/* ───────────────── Per-post comments (inside editor) ────────────────── */

function PostComments({ postId }) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const { items } = await listBlogComments({ postId });
      setComments(items || []);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [postId]);

  if (loading) return null;
  if (comments.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 p-5 text-sm text-slate-400 dark:border-slate-700">
        No comments on this post yet.
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-slate-200 p-5 dark:border-slate-700">
      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
        Comments ({comments.length})
      </h3>
      <div className="mt-3 space-y-2">
        {comments.map((c) => (
          <CommentRow
            key={c.id}
            comment={c}
            onChanged={(updated) =>
              setComments((list) =>
                updated
                  ? list.map((x) => (x.id === c.id ? updated : x))
                  : list.filter((x) => x.id !== c.id),
              )
            }
          />
        ))}
      </div>
    </div>
  );
}

/* ──────────────────── Comments moderation (tab) ─────────────────────── */

function CommentsModeration() {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const { items } = await listBlogComments(
        status === 'all' ? {} : { status },
      );
      setComments(items || []);
    } catch {
      toast.error('Could not load comments.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, [status]);

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex gap-1">
        {['pending', 'approved', 'spam', 'all'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
              status === s
                ? 'bg-emerald-600 text-white'
                : 'border border-slate-300 text-slate-600 hover:bg-slate-50 dark:border-slate-600'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : comments.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 py-16 text-center text-sm text-slate-400 dark:border-slate-700">
          No {status === 'all' ? '' : status} comments.
        </div>
      ) : (
        comments.map((c) => (
          <CommentRow
            key={c.id}
            comment={c}
            showEmail
            onChanged={(updated) =>
              setComments((list) =>
                updated
                  ? // If it no longer matches the active filter, drop it.
                    status !== 'all' && updated.status !== status
                    ? list.filter((x) => x.id !== c.id)
                    : list.map((x) => (x.id === c.id ? updated : x))
                  : list.filter((x) => x.id !== c.id),
              )
            }
          />
        ))
      )}
    </div>
  );
}

function CommentRow({ comment, onChanged, showEmail }) {
  const toast = useToast();
  const dialog = useDialog();
  const [busy, setBusy] = useState(false);

  async function moderate(next) {
    setBusy(true);
    try {
      const { item } = await moderateBlogComment(comment.id, next);
      onChanged(item);
    } catch {
      toast.error('Action failed.');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const ok = await dialog.confirm({
      title: 'Delete comment',
      message: 'Permanently delete this comment?',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteBlogComment(comment.id);
      onChanged(null);
      toast.success('Comment deleted.');
    } catch {
      toast.error('Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {comment.name}
          {showEmail && (
            <span className="ml-2 font-normal text-slate-400">{comment.email}</span>
          )}
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ${
            comment.status === 'approved'
              ? 'bg-emerald-100 text-emerald-700'
              : comment.status === 'pending'
                ? 'bg-amber-100 text-amber-700'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
          }`}
        >
          {comment.status}
        </span>
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
        {comment.content}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {comment.status !== 'approved' && (
          <ModBtn disabled={busy} onClick={() => moderate('approved')} tone="emerald">
            Approve
          </ModBtn>
        )}
        {comment.status !== 'pending' && (
          <ModBtn disabled={busy} onClick={() => moderate('pending')}>Unapprove</ModBtn>
        )}
        {comment.status !== 'spam' && (
          <ModBtn disabled={busy} onClick={() => moderate('spam')}>Spam</ModBtn>
        )}
        <ModBtn disabled={busy} onClick={remove} tone="rose">
          Delete
        </ModBtn>
      </div>
    </div>
  );
}

function ModBtn({ children, onClick, disabled, tone }) {
  const tones = {
    emerald: 'border-emerald-300 text-emerald-700 hover:bg-emerald-50',
    rose: 'border-rose-300 text-rose-600 hover:bg-rose-50',
    default: 'border-slate-300 text-slate-600 hover:bg-slate-50',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium disabled:opacity-50 dark:border-slate-600 ${
        tones[tone] || tones.default
      }`}
    >
      {children}
    </button>
  );
}
