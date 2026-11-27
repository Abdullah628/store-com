'use client';

import { useEffect } from 'react';
import type { ProductDetail } from '@/lib/types';
import { trackViewItem } from '@/lib/tracking';

/** GA4 view_item — fires once when a product detail page renders. */
export default function Ga4ViewItem({ product }: { product: ProductDetail }) {
  useEffect(() => {
    trackViewItem(product);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);
  return null;
}
