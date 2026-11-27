/**
 * The product page publishes its pre-filled WhatsApp order message here
 * (product name, price, chosen colour + quantity, link) so the floating
 * WhatsApp button — which lives in the layout, far from the product data —
 * sends exactly the same message. Cleared when the page unmounts, so the
 * button falls back to a plain chat everywhere else.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

export function setProductWhatsAppMessage(text: string | null) {
  const next = text || null;
  if (next === current) return;
  current = next;
  listeners.forEach((fn) => fn());
}

export function subscribeProductWhatsAppMessage(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

// Stable snapshot (a plain string or null) — safe for useSyncExternalStore.
export function getProductWhatsAppMessage() {
  return current;
}

export function getServerProductWhatsAppMessage(): string | null {
  return null;
}
