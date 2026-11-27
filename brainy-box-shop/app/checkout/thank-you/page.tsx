import Link from 'next/link';
import type { Metadata } from 'next';

// Phase 1 placeholder. Phase 2 will replace with a real order details
// page (driven by an order token passed in the URL).
export const metadata: Metadata = {
  title: 'Thank you',
  robots: { index: false, follow: false },
};

export default function ThankYouPage() {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center px-6 py-20 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-8 w-8">
          <path d="m5 12 5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <h1 className="mt-6 text-3xl font-bold text-ink-900">Thank you!</h1>
      <p className="mt-3 text-sm text-ink-600">
        We&apos;ve received your order and our team will be in touch shortly to
        confirm the delivery details.
      </p>
      <Link
        href="/shop"
        className="mt-8 rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white hover:bg-ink-700"
      >
        Continue shopping
      </Link>
    </section>
  );
}
