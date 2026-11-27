import type { Metadata } from 'next';

// Next.js' built-in 404 boundary. Keeps the layout (header + footer)
// because we're inside app/, so the visitor sees the brand chrome
// around the message — same shape as the Figma.
export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <section className="mx-auto flex min-h-[60vh] max-w-page flex-col items-center justify-center px-6 py-24 text-center">
      <h1 className="text-2xl font-bold text-ink-900 sm:text-3xl">
        This page doesn&apos;t seem to exist.
      </h1>
      <p className="mt-3 text-2xl font-semibold text-ink-700 sm:text-3xl">
        It looks like the link pointing here was faulty. Maybe try searching?
      </p>

      <form
        action="/search"
        method="get"
        role="search"
        aria-label="Search the storefront"
        className="mt-10 flex w-full max-w-xl items-center gap-2 rounded-full border border-ink-200 bg-white px-4 py-2"
      >
        <label htmlFor="not-found-search" className="sr-only">
          Search
        </label>
        <input
          id="not-found-search"
          type="search"
          name="q"
          placeholder="Search"
          className="h-9 flex-1 bg-transparent text-sm placeholder:text-ink-500 focus:outline-none"
          autoFocus
          required
        />
        <button
          type="submit"
          aria-label="Search"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-900 text-white hover:bg-ink-700"
        >
          <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
            <circle
              cx="11"
              cy="11"
              r="7"
              stroke="currentColor"
              strokeWidth="1.8"
            />
            <path
              d="m20 20-3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </form>
    </section>
  );
}
