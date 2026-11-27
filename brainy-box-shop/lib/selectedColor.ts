/**
 * The colour the shopper picked in the buy box, shared with the gallery so
 * it can swap to that colour's photo. The two live in separate components
 * either side of the page, so a tiny store beats threading state through
 * the server component between them (same pattern as productWhatsApp.ts).
 */
let current: string | null = null;
const listeners = new Set<() => void>();

export function setSelectedColor(name: string | null) {
  const next = name || null;
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

export function subscribeSelectedColor(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function getSelectedColor() {
  return current;
}

export function getServerSelectedColor(): string | null {
  return null;
}

/**
 * Colours are paired to photos by file name — the portal saves
 * "hand-bell-blue.png", and the storefront serves that same file from its
 * own host, sometimes resized, so URLs and positions can't be compared.
 */
export function imageFileKey(src: string): string {
  const clean = String(src || '').split(/[?#]/)[0];
  return (clean.split('/').pop() || '').trim().toLowerCase();
}

/** Index of the photo paired with `colour`, or -1 when there isn't one. */
export function findImageForColor(
  images: { src: string }[],
  colorImages: Record<string, string> | undefined,
  colour: string | null,
): number {
  if (!colour || !colorImages) return -1;
  const file = imageFileKey(colorImages[colour] || '');
  if (!file) return -1;
  return images.findIndex((img) => imageFileKey(img.src) === file);
}
