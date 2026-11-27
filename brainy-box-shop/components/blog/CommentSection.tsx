'use client';

import { useState } from 'react';
import type { BlogComment } from '@/lib/types';
import { postBlogComment } from '@/lib/clientApi';

/**
 * Comment composer + approved comments list. Matches the Figma —
 * compact two-column Name + Email, full-width Message textarea,
 * dark pill "Post Comment" CTA.
 *
 * Submissions are stored as `pending` on the backend by default,
 * so newly-posted comments don't appear immediately — we surface a
 * "thanks, awaiting moderation" message instead. The merchant
 * approves them in the portal blog inbox.
 */
export default function CommentSection({
  postSlug,
  initialComments,
}: {
  postSlug: string;
  initialComments: BlogComment[];
}) {
  const [comments] = useState<BlogComment[]>(initialComments);
  const [form, setForm] = useState({ name: '', email: '', content: '' });
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'sending' }
    | { kind: 'ok'; message: string }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status.kind === 'sending') return;
    if (!form.name.trim() || !form.email.trim() || !form.content.trim()) {
      setStatus({
        kind: 'error',
        message: 'Please fill name, email and message.',
      });
      return;
    }
    setStatus({ kind: 'sending' });
    try {
      const out = await postBlogComment(postSlug, form);
      setStatus({ kind: 'ok', message: out.message });
      setForm({ name: '', email: '', content: '' });
    } catch (err) {
      setStatus({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to post.',
      });
    }
  }

  return (
    <section className="mt-16">
      {comments.length > 0 && (
        <div className="mb-12">
          <h3 className="text-lg font-semibold text-ink-900">
            Comments ({comments.length})
          </h3>
          <ul className="mt-6 space-y-4">
            {comments.map((c) => (
              <li
                key={c.id}
                className="rounded-card border border-ink-100 p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-ink-900">
                    {c.name}
                  </span>
                  <time className="text-xs text-ink-500">
                    {new Date(c.createdAt).toLocaleDateString('en-US', {
                      timeZone: 'Asia/Dhaka',
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </time>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-ink-700">
                  {c.content}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3 className="text-lg font-semibold text-ink-900">Leave a comment</h3>

      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <PillInput
              value={form.name}
              onChange={(v) => setForm((f) => ({ ...f, name: v }))}
              placeholder="Enter your name"
              required
              autoComplete="name"
            />
          </Field>
          <Field label="Email">
            <PillInput
              type="email"
              value={form.email}
              onChange={(v) => setForm((f) => ({ ...f, email: v }))}
              placeholder="Enter your name"
              required
              autoComplete="email"
            />
          </Field>
        </div>

        <Field label="Your Message">
          <textarea
            value={form.content}
            onChange={(e) =>
              setForm((f) => ({ ...f, content: e.target.value }))
            }
            rows={5}
            placeholder="Write your message here…"
            required
            className="w-full rounded-3xl border border-ink-200 bg-white px-4 py-3 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
          />
        </Field>

        {status.kind === 'ok' && (
          <p className="text-sm text-emerald-600">{status.message}</p>
        )}
        {status.kind === 'error' && (
          <p className="text-sm text-rose-600">{status.message}</p>
        )}

        <button
          type="submit"
          disabled={status.kind === 'sending'}
          className="rounded-full bg-ink-900 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:opacity-60"
        >
          {status.kind === 'sending' ? 'Posting…' : 'Post Comment'}
        </button>
      </form>
    </section>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-ink-800">
        {label} <span className="text-ink-900">*</span>
      </label>
      {children}
    </div>
  );
}

function PillInput({
  type = 'text',
  value,
  onChange,
  placeholder,
  required,
  autoComplete,
}: {
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  autoComplete?: string;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      required={required}
      autoComplete={autoComplete}
      className="h-11 w-full rounded-full border border-ink-200 bg-white px-4 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none"
    />
  );
}
