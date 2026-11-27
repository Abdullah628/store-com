import { redirect } from 'next/navigation';
import { listAgeParents } from '@/lib/api';

// Index page for /shop-by-age. We don't render an empty hub — we
// redirect straight to the first year bucket so visitors always land
// on the colourful tile grid. If the merchant has no age categories
// at all, fall back to /shop.
export const dynamic = 'force-dynamic';

export default async function ShopByAgeIndex() {
  const { items } = await listAgeParents().catch(() => ({ items: [] }));
  if (items.length === 0) redirect('/shop');
  redirect(`/shop-by-age/${items[0].slug}`);
}
