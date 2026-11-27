import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';

/**
 * "New category" prompt used by the product drawer. A category can sit at
 * the top level or UNDER another one — that parent is what makes
 * "0-03 Months" show as a sub-category of "1 Year Old" in the shop's
 * filter sidebar.
 *
 * categories: [{ id, name, parent }] — every existing category.
 * onCancel() / onCreate({ name, parent }) -> Promise
 */
export default function NewCategoryDialog({ initialName = '', categories = [], onCancel, onCreate }) {
  const [name, setName] = useState(initialName);
  const [parent, setParent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setName(initialName), [initialName]);

  // Parent options as a tree, so the merchant can see what sits where.
  const tree = useMemo(() => flattenTree(categories), [categories]);

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return setError('Give the category a name.');
    setBusy(true);
    setError('');
    try {
      await onCreate({ name: name.trim(), parent: Number(parent) || 0 });
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not create the category.');
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">New category</h3>
          <button type="button" onClick={onCancel} className="rounded p-1 text-slate-400 hover:text-slate-700">
            <X size={16} />
          </button>
        </div>

        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">Name</label>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. 0-03 Months"
          className="mb-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />

        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
          Sits under
        </label>
        <select
          value={parent}
          onChange={(e) => setParent(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value={0}>Nothing — it's a main category</option>
          {tree.map((c) => (
            <option key={c.id} value={c.id}>
              {`${'— '.repeat(c.depth)}${c.name}`}
            </option>
          ))}
        </select>
        <p className="mt-1.5 text-[11px] text-slate-500">
          Pick a parent to make this a sub-category — shoppers see it nested under it in the shop
          filters, e.g. months under "1 Year Old".
        </p>

        {error && <p className="mt-3 text-xs font-medium text-rose-600">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? 'Creating…' : 'Create category'}
          </button>
        </div>
      </form>
    </div>
  );
}

// Parent-first ordering with a depth for indentation.
export function flattenTree(categories, parent = 0, depth = 0) {
  return (categories || [])
    .filter((c) => (Number(c.parent) || 0) === parent)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
    .flatMap((c) => [{ ...c, depth }, ...flattenTree(categories, c.id, depth + 1)]);
}
