import { QueryClient } from '@tanstack/react-query';

// Shared QueryClient instance — one per browser tab. Imported by both
// main.jsx (to wire it into <QueryClientProvider>) and useAuth.jsx (so
// tenant switch / logout can wipe every cached query in one call).
//
// Defaults explained:
//   · staleTime: 30s — data is "fresh" for 30 seconds after fetch. During
//     that window, navigating away and back uses the cached value
//     instantly with NO background refetch. That's the navigation
//     experience the operator asked for.
//   · gcTime: 5 min — once a query has no active subscribers it sits in
//     memory for 5 minutes before being garbage-collected. Visit the
//     same page within 5 min → instant from cache. After 5 min → fresh
//     fetch like normal.
//   · refetchOnWindowFocus: true — when the operator tabs back to the
//     app, queries that are past staleTime quietly refetch in the
//     background while the cached value stays on screen. No spinner
//     for the user; data is just current.
//   · retry: 1 — a single retry handles transient network blips
//     without turning a flaky connection into a thrash loop.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Cached data is treated as fresh FOREVER until the operator
      // explicitly refreshes. So once a page has loaded, navigating
      // away and back renders the cached version instantly — no
      // spinner, no network round-trip. The operator clicks the
      // refresh button when they want fresh data; that calls
      // queryClient.refetchQueries() (or invalidates) which bypasses
      // the freshness check and re-hits the backend.
      staleTime: Infinity,
      // Keep cache for 30 minutes after a page unmounts. Long enough
      // that bouncing around the app reuses cache; short enough that
      // we don't grow memory unbounded if the operator leaves a tab
      // open for hours.
      gcTime: 30 * 60_000,
      // No auto-refetch on focus/reconnect — those would fight the
      // "only refresh on demand" policy above.
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Don't refetch on remount when cache exists. Combined with
      // staleTime:Infinity, this means revisits are pure cache hits.
      refetchOnMount: false,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});
