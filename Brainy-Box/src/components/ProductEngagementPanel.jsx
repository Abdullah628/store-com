import { useEffect, useState } from 'react';
import {
  Heart,
  Eye,
  Sparkles,
  RefreshCw,
  Star,
  Trash2,
  Plus,
  Save,
  Pencil,
  X,
} from 'lucide-react';
import {
  fetchProductEngagement,
  setProductFakeMetrics,
  fetchProductReviews,
  addProductReview,
  updateProductReview,
  deleteProductReview,
} from '../api/client.js';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';

/**
 * Engagement + reviews manager for a product (portal drawer).
 *   · Combined stats — real + fake views / reactions shoppers see.
 *   · Fake / social-proof controls — toggle on/off + set the numbers.
 *   · Reviews — list, edit, delete, add.
 * Keyed by the WC product id.
 */
export default function ProductEngagementPanel({ productId }) {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const toast = useToast();

  // Editable fake fields (local draft until saved).
  const [fake, setFake] = useState({ enabled: true, views: 0, impressions: 0, reactions: 0 });
  const [savingFake, setSavingFake] = useState(false);

  function load() {
    if (!productId) return;
    setLoading(true);
    setError(null);
    fetchProductEngagement(productId)
      .then((data) => {
        setStats(data);
        if (data.fake) setFake(data.fake);
      })
      .catch((err) =>
        setError(err.response?.data?.error || 'Failed to load engagement.'),
      )
      .finally(() => setLoading(false));
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [productId]);

  async function saveFake(next) {
    setSavingFake(true);
    try {
      const data = await setProductFakeMetrics(productId, next);
      setStats(data);
      if (data.fake) setFake(data.fake);
      toast.success('Social-proof numbers updated.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save.');
    } finally {
      setSavingFake(false);
    }
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
        {error}
      </div>
    );
  }
  if (loading && !stats) {
    return (
      <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
        <Spinner size={14} /> Loading engagement…
      </div>
    );
  }

  const real = stats?.real || { views: 0, reactions: 0 };

  return (
    <div className="space-y-5">
      {/* Combined stats shoppers see */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[11px] text-slate-500">
            What shoppers see on the storefront (real + social-proof).
          </p>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            title="Refresh"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[11px] text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <StatTile icon={<Eye size={16} />} label="Views" value={stats?.views ?? 0} sub={`${real.views} real`} accent="sky" />
          <StatTile icon={<Heart size={16} />} label="Reactions" value={stats?.reactions ?? 0} sub={`${real.reactions} real`} accent="rose" />
        </div>
      </div>

      {/* Fake / social-proof controls */}
      <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
            <Sparkles size={14} className="text-amber-500" /> Social proof (fake boost)
          </span>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <span className="text-[11px] text-slate-500">{fake.enabled ? 'On' : 'Off'}</span>
            <button
              type="button"
              role="switch"
              aria-checked={fake.enabled}
              onClick={() => {
                const next = { ...fake, enabled: !fake.enabled };
                setFake(next);
                saveFake({ enabled: next.enabled });
              }}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${fake.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'}`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${fake.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </button>
          </label>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          These numbers are ADDED to the real counts on the storefront. Seeded randomly per product.
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <FakeField label="Views" value={fake.views} onChange={(v) => setFake((f) => ({ ...f, views: v }))} />
          <FakeField label="Impressions" value={fake.impressions} onChange={(v) => setFake((f) => ({ ...f, impressions: v }))} />
          <FakeField label="Reactions" value={fake.reactions} onChange={(v) => setFake((f) => ({ ...f, reactions: v }))} />
        </div>
        <button
          type="button"
          onClick={() => saveFake({ views: fake.views, impressions: fake.impressions, reactions: fake.reactions })}
          disabled={savingFake}
          className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
        >
          {savingFake ? <Spinner size={11} /> : <Save size={12} />} Save numbers
        </button>
      </div>

      {/* Reviews */}
      <ReviewsManager productId={productId} />
    </div>
  );
}

function FakeField({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <input
        type="number"
        min="0"
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      />
    </label>
  );
}

/* ─────────── Reviews manager ─────────── */

function ReviewsManager({ productId }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const toast = useToast();

  function load() {
    setLoading(true);
    fetchProductReviews(productId)
      .then((d) => setItems(d.items || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [productId]);

  async function handleDelete(id) {
    if (!window.confirm('Delete this review?')) return;
    try {
      await deleteProductReview(productId, id);
      setItems((list) => list.filter((r) => r.id !== id));
      toast.success('Review deleted.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not delete.');
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <Star size={14} className="text-amber-500" /> Reviews ({items.length})
        </span>
        <button
          type="button"
          onClick={() => setAdding((a) => !a)}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200"
        >
          {adding ? <X size={11} /> : <Plus size={11} />} {adding ? 'Cancel' : 'Add review'}
        </button>
      </div>

      {adding && (
        <ReviewForm
          onCancel={() => setAdding(false)}
          onSave={async (payload) => {
            const created = await addProductReview(productId, payload);
            setItems((list) => [created, ...list]);
            setAdding(false);
            toast.success('Review added.');
          }}
        />
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-3 text-xs text-slate-500"><Spinner size={12} /> Loading reviews…</div>
      ) : items.length === 0 && !adding ? (
        <p className="py-3 text-center text-xs text-slate-400">No reviews yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((r) => (
            <ReviewRow
              key={r.id}
              review={r}
              onDelete={() => handleDelete(r.id)}
              onSave={async (payload) => {
                const updated = await updateProductReview(productId, r.id, payload);
                setItems((list) => list.map((x) => (x.id === r.id ? updated : x)));
                toast.success('Review updated.');
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewRow({ review, onDelete, onSave }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
        <ReviewForm
          initial={review}
          onCancel={() => setEditing(false)}
          onSave={async (payload) => {
            await onSave(payload);
            setEditing(false);
          }}
        />
      </li>
    );
  }
  return (
    <li className="rounded-lg border border-slate-100 p-2 dark:border-slate-800">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">{review.reviewer}</span>
            <Stars n={review.rating} />
            {review.status !== 'approved' && (
              <span className="rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-700">{review.status}</span>
            )}
          </div>
          <div
            className="mt-1 text-xs text-slate-600 dark:text-slate-300"
            dangerouslySetInnerHTML={{ __html: review.content }}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => setEditing(true)} title="Edit" className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <Pencil size={13} />
          </button>
          <button type="button" onClick={onDelete} title="Delete" className="text-slate-400 hover:text-rose-500">
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    </li>
  );
}

function ReviewForm({ initial, onCancel, onSave }) {
  const [reviewer, setReviewer] = useState(initial?.reviewer || '');
  const [rating, setRating] = useState(initial?.rating || 5);
  const [content, setContent] = useState(initial?.content || '');
  const [status, setStatus] = useState(initial?.status || 'approved');
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function submit() {
    if (!reviewer.trim() || !content.trim()) {
      toast.error('Reviewer name and content are required.');
      return;
    }
    setBusy(true);
    try {
      await onSave({ reviewer: reviewer.trim(), rating, content: content.trim(), status });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not save.');
    } finally {
      setBusy(false);
    }
  }

  const input = 'h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';
  return (
    <div className="mt-3 space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-800/50">
      <div className="grid grid-cols-2 gap-2">
        <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Reviewer name" className={input} />
        <select value={rating} onChange={(e) => setRating(Number(e.target.value))} className={input}>
          {[5, 4, 3, 2, 1].map((n) => (<option key={n} value={n}>{n} ★</option>))}
        </select>
      </div>
      <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={2} placeholder="Review text" className={`${input} h-auto py-1.5`} />
      <div className="flex items-center justify-between">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${input} w-28`}>
          <option value="approved">Approved</option>
          <option value="hold">On hold</option>
          <option value="spam">Spam</option>
        </select>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700">Cancel</button>
          <button type="button" onClick={submit} disabled={busy} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
            {busy ? <Spinner size={11} /> : <Save size={12} />} Save
          </button>
        </div>
      </div>
    </div>
  );
}

function Stars({ n }) {
  return (
    <span className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={11} className={i <= n ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />
      ))}
    </span>
  );
}

const ACCENTS = {
  sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
};

function StatTile({ icon, label, value, sub, accent }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/40">
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${ACCENTS[accent] || ACCENTS.sky}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-lg font-bold leading-tight text-slate-900 dark:text-white">
          {Number(value || 0).toLocaleString()}
        </div>
        <div className="text-[11px] text-slate-500">{label}{sub ? ` · ${sub}` : ''}</div>
      </div>
    </div>
  );
}
