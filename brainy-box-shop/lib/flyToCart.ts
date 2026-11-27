'use client';

/**
 * "Product flies to the cart" animation. Given the source element that was
 * clicked (an add-to-cart button inside a product card, or the product
 * image), we find the nearest product image, clone it, and animate the
 * clone from the image's position into the floating cart anchor
 * (`[data-cart-anchor]`), shrinking + fading as it arrives. Then we pulse
 * the cart to acknowledge the drop.
 *
 * Purely visual + progressive-enhancement: does nothing (silently) if the
 * cart anchor isn't mounted, an image can't be found, or the user prefers
 * reduced motion. Never blocks the actual add-to-cart.
 */
export function flyToCart(sourceEl?: Element | null, imageSrc?: string) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Respect reduced-motion.
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

  const cart = document.querySelector('[data-cart-anchor]') as HTMLElement | null;
  if (!cart) return;

  // Resolve a source image: explicit src wins, else the nearest <img> to
  // the clicked element (walk up to the card, then query an img).
  let src = imageSrc || '';
  let rect: DOMRect | null = null;
  if (sourceEl) {
    const card =
      sourceEl.closest('[data-product-card]') ||
      sourceEl.closest('article') ||
      sourceEl.parentElement;
    const img = (card?.querySelector('img') ||
      sourceEl.querySelector?.('img')) as HTMLImageElement | null;
    if (img) {
      if (!src) src = img.currentSrc || img.src;
      rect = img.getBoundingClientRect();
    } else {
      rect = (sourceEl as HTMLElement).getBoundingClientRect();
    }
  }
  if (!src || !rect || rect.width === 0) {
    pulseCart(cart);
    return;
  }

  const cartRect = cart.getBoundingClientRect();

  // The flying clone.
  const fly = document.createElement('img');
  fly.src = src;
  fly.setAttribute('aria-hidden', 'true');
  Object.assign(fly.style, {
    position: 'fixed',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    objectFit: 'cover',
    borderRadius: '16px',
    zIndex: '60',
    pointerEvents: 'none',
    boxShadow: '0 10px 30px rgba(0,0,0,0.25)',
    willChange: 'transform, opacity',
  } as CSSStyleDeclaration);
  document.body.appendChild(fly);

  const targetX = cartRect.left + cartRect.width / 2 - (rect.left + rect.width / 2);
  const targetY = cartRect.top + cartRect.height / 2 - (rect.top + rect.height / 2);

  const anim = fly.animate(
    [
      { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0 },
      {
        transform: `translate(${targetX * 0.5}px, ${targetY * 0.5 - 60}px) scale(0.6)`,
        opacity: 0.9,
        offset: 0.6,
      },
      {
        transform: `translate(${targetX}px, ${targetY}px) scale(0.12)`,
        opacity: 0.2,
        offset: 1,
      },
    ],
    { duration: 750, easing: 'cubic-bezier(0.5, -0.2, 0.4, 1)' },
  );

  anim.onfinish = () => {
    fly.remove();
    pulseCart(cart);
  };
  anim.oncancel = () => fly.remove();
}

// A quick bounce on the cart to acknowledge the drop.
function pulseCart(cart: HTMLElement) {
  cart.animate(
    [
      { transform: 'translateY(-50%) scale(1)' },
      { transform: 'translateY(-50%) scale(1.14)' },
      { transform: 'translateY(-50%) scale(1)' },
    ],
    { duration: 320, easing: 'ease-out' },
  );
}
