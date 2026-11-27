'use client';

import { useEffect } from 'react';
import { recordProductImpressions } from '@/lib/clientApi';

/**
 * Invisible beacon that counts a product-card impression for each visible
 * product when a list/grid renders (shop grid, carousels, related products).
 * Mirrors the blog impression beacon. Fires once on mount with the ids shown.
 */
export default function ProductImpressionBeacon({
  productIds,
}: {
  productIds: number[];
}) {
  useEffect(() => {
    recordProductImpressions(productIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
