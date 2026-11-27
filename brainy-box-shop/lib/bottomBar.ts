/**
 * How tall the mobile bottom bar currently is, in pixels (0 when there
 * isn't one).
 *
 * The product page pins Add to Cart / Buy Now to the bottom of a phone
 * screen, and the floating WhatsApp + Call buttons live in the layout,
 * far away from it. They read this to sit ABOVE the bar instead of on
 * top of the buttons. Publishing the measured height rather than a
 * constant means the two can never drift apart when the bar's padding
 * or safe-area inset changes.
 */
let current = 0;
const listeners = new Set<() => void>();

export function setBottomBarHeight(px: number) {
  const next = Math.max(0, Math.round(px) || 0);
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

export function subscribeBottomBarHeight(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

// Stable snapshot (a number) — safe for useSyncExternalStore.
export function getBottomBarHeight() {
  return current;
}

// Nothing is pinned during SSR: the bar is client-only, so the server
// snapshot must be the "no bar" value or React warns about a mismatch.
export function getServerBottomBarHeight() {
  return 0;
}
