import type { Metadata } from 'next';
import CartPageBody from '@/components/cart/CartPageBody';

// Cart is per-user state held in localStorage, so there's nothing for
// Google to crawl here — we explicitly noindex it. Saves crawl budget
// and avoids "Soft 404" warnings on visitors who land here with an
// empty cart.
export const metadata: Metadata = {
  title: 'Your cart',
  robots: { index: false, follow: false },
};

export default function CartPage() {
  return <CartPageBody />;
}
