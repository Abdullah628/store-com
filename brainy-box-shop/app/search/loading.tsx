/**
 * Search skeleton — Next.js renders this INSTANTLY while the server
 * is still fetching matching products in page.tsx. As soon as the
 * real results are ready, this is swapped out without a hard
 * navigation.
 *
 * SEO is untouched: Google receives the fully-rendered results
 * HTML (page.tsx finishes before the response stream closes), so
 * the skeleton is purely a UX win for humans on slow connections.
 */
export default function Loading() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <div className="h-7 w-44 rounded bg-slate-200" />
      <div className="mt-4 h-10 max-w-xl rounded-full bg-slate-100" />
      <div className="mt-6 h-4 w-32 rounded bg-slate-100" />
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="space-y-3">
            <div className="aspect-square w-full rounded-2xl bg-slate-100" />
            <div className="h-3 w-3/4 rounded bg-slate-100" />
            <div className="h-3 w-1/3 rounded bg-slate-100" />
          </div>
        ))}
      </div>
    </section>
  );
}
