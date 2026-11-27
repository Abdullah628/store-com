'use client';

import { useId, useState } from 'react';
import { postContactMessage } from '@/lib/clientApi';

/**
 * Public contact form. Pill-styled inputs matching the rest of the
 * checkout / cart design. Client-side validates required fields and
 * shows a success / error banner under the form. Uses the storefront
 * same-origin proxy so the request reaches the backend with the
 * right tenant headers.
 */
export default function ContactForm({
  content,
}: {
  content?: { title?: string; subtitle?: string; submitLabel?: string };
} = {}) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    orderNumber: '',
    country: '',
    message: '',
  });
  const [status, setStatus] = useState<
    | { kind: 'idle' }
    | { kind: 'sending' }
    | { kind: 'ok'; message: string }
    | { kind: 'error'; message: string }
  >({ kind: 'idle' });

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (status.kind === 'sending') return;
    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setStatus({
        kind: 'error',
        message: 'Please fill in your name, email, and message.',
      });
      return;
    }
    setStatus({ kind: 'sending' });
    try {
      const out = await postContactMessage(form);
      setStatus({ kind: 'ok', message: out.message });
      setForm({
        name: '',
        email: '',
        phone: '',
        orderNumber: '',
        country: '',
        message: '',
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        message:
          err instanceof Error ? err.message : 'Could not send the message.',
      });
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5" aria-label="Contact form">
      <div>
        <h2 className="text-2xl font-bold text-ink-900">
          {content?.title || 'Wanna Say Hi?'}
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          {content?.subtitle ||
            "Here's where to find us & when we're around!"}
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Name" required>
          <PillInput
            value={form.name}
            onChange={(v) => set('name', v)}
            placeholder="Enter your name"
            required
            autoComplete="name"
          />
        </Field>
        <Field label="Email" required>
          <PillInput
            type="email"
            value={form.email}
            onChange={(v) => set('email', v)}
            placeholder="Enter your name"
            required
            autoComplete="email"
          />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Phone Number">
          <PillInput
            type="tel"
            value={form.phone}
            onChange={(v) => set('phone', v)}
            placeholder="Enter your name"
            autoComplete="tel"
          />
        </Field>
        <Field label="Order Number">
          <PillInput
            value={form.orderNumber}
            onChange={(v) => set('orderNumber', v)}
            placeholder="Enter your name"
          />
        </Field>
      </div>

      <Field label="Country">
        <PillSelect
          value={form.country}
          onChange={(v) => set('country', v)}
          options={[
            { value: '', label: 'Select country' },
            { value: 'BD', label: 'Bangladesh' },
            { value: 'IN', label: 'India' },
            { value: 'US', label: 'United States' },
            { value: 'GB', label: 'United Kingdom' },
            { value: 'AE', label: 'United Arab Emirates' },
            { value: 'OTHER', label: 'Other' },
          ]}
        />
      </Field>

      <Field label="Your Message">
        <textarea
          value={form.message}
          onChange={(e) => set('message', e.target.value)}
          rows={5}
          required
          placeholder="Write your message here…"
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
        className="inline-flex items-center gap-2 rounded-full bg-ink-900 pl-6 pr-2 py-2 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:opacity-60"
      >
        {status.kind === 'sending'
          ? 'Sending…'
          : content?.submitLabel || 'Send Message'}
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-ink-900">
          <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
            <path
              d="m9 6 6 6-6 6"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </span>
      </button>
    </form>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-sm font-medium text-ink-800"
      >
        {label}
        {required && <span className="ml-0.5 text-ink-900">*</span>}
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

function PillSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-11 w-full appearance-none rounded-full border border-ink-200 bg-white bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23999%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:14px] bg-[position:right_14px_center] bg-no-repeat px-4 pr-10 text-sm text-ink-800 focus:border-ink-400 focus:outline-none"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
