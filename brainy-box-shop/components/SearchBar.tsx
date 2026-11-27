/**
 * Search bar — server component that renders a form posting to /search.
 * Lives in its own file so the header file stays focused.
 *
 * Why a plain GET form instead of a client-side debounced typeahead:
 * SEO + zero JS dependency. A form submit takes the user to a fully
 * server-rendered /search?q=… page, which Google can index. We can
 * layer a typeahead on top later as a progressive enhancement.
 */
export default function SearchBar() {
  return (
    <form
      action="/search"
      method="get"
      className="hidden items-center md:flex"
      role="search"
    >
      <label htmlFor="storefront-search" className="sr-only">
        Search products
      </label>
      <div className="relative">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        >
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="m20 20-3-3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
        <input
          id="storefront-search"
          name="q"
          type="search"
          placeholder="Search products…"
          autoComplete="off"
          className="h-10 w-64 rounded-full border border-slate-200 bg-white pl-9 pr-3 text-sm placeholder:text-slate-400 focus:border-brand-primary focus:outline-none"
        />
      </div>
    </form>
  );
}
