import type { Metadata } from 'next';
import WishlistPageBody from '@/components/wishlist/WishlistPageBody';

export const metadata: Metadata = {
  title: 'My Wishlist',
  description: 'Products you have saved for later.',
  robots: { index: false, follow: false },
};

export default function WishlistPage() {
  return <WishlistPageBody />;
}
