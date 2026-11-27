'use client';

import { useState } from 'react';
import { notifyRestock } from '@/lib/clientApi';

/**
 * "Notify me when back in stock" email capture, shown on out-of-stock
 * products. Posts the email against the product; the backend emails
 * the shopper once the mirror sync sees it restocked.
 */
export default function RestockNotifyForm({ slug }: { slug: string }) {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>(
    'idle',
  );
  const [message, setMessage] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('sending');
    try {
      const res = await notifyRestock(slug, email.trim());
      setStatus('done');
      setMessage(res.message || "You're on the list!");
    } catch (err) {
      setStatus('error');
      setMessage(
        err instanceof Error ? err.message : 'Something went wrong.',
      );
    }
  }

  if (status === 'done') {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 shrink-0">
          <path
            d="m5 13 4 4 10-10"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {message}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor="restock-email" className="text-sm font-medium text-ink-700">
        Notify me when it&apos;s back in stock
      </label>
      <div className="flex gap-2">
        <input
          id="restock-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          className="h-11 flex-1 rounded-full border border-ink-200 bg-white px-4 text-sm focus:border-ink-400 focus:outline-none"
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="rounded-full bg-ink-900 px-5 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:opacity-60"
        >
          {status === 'sending' ? 'Saving…' : 'Notify me'}
        </button>
      </div>
      {status === 'error' && (
        <p className="text-xs text-rose-600">{message}</p>
      )}
    </form>
  );
}
