'use client';

import { useEffect } from 'react';
import type { Product } from '@/lib/types';
import { trackViewItemList } from '@/lib/tracking';

/**
 * GA4 view_item_list — fires once when a product grid/carousel/rail
 * renders. `listId`/`listName` identify WHICH list (Shop, a category
 * page, Search results, home page sections) so GA4 reports can compare
 * performance across placements.
 */
export default function Ga4ViewItemList({
  products,
  listId,
  listName,
}: {
  products: Product[];
  listId: string;
  listName: string;
}) {
  useEffect(() => {
    trackViewItemList(products, { id: listId, name: listName });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId]);
  return null;
}
