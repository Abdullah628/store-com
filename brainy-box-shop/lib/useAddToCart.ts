'use client';

import { useRouter } from 'next/navigation';
import type { Product } from './types';
import { useCart } from './cart';
import { flyToCart } from './flyToCart';
import { useUiT } from './useLang';

/**
 * Shared add-to-cart behaviour for product cards / showcases.
 *
 *   · simple + in stock → adds to the cart and opens the drawer
 *   · variable          → routes to the detail page to choose options
 *   · out of stock      → disabled
 *
 * Returns a click handler that stops propagation (so it works inside a
 * card that is itself a link) plus the derived state for labelling.
 */
export function useAddToCart(product: Product) {
  const { addItem } = useCart();
  const router = useRouter();
  const t = useUiT();

  const outOfStock = product.stockStatus === 'outofstock';
  const isVariable =
    product.type === 'variable' || (product.variationIds?.length ?? 0) > 0;

  function addToCart(e?: React.MouseEvent) {
    e?.preventDefault();
    e?.stopPropagation();
    if (outOfStock) return;
    if (isVariable) {
      router.push(`/products/${product.slug}`);
      return;
    }
    // Fly the product image into the sticky cart. We don't auto-open the
    // drawer — the flight + the cart's count bump are the feedback, and a
    // drawer popping over the animation would fight it. The sticky cart
    // then makes the cart one tap away.
    flyToCart(e?.currentTarget, product.images?.[0]?.src);
    addItem(
      {
        productId: product.id,
        slug: product.slug,
        name: product.name,
        imageSrc: product.images?.[0]?.src,
        imageAlt: product.images?.[0]?.alt,
        unitPrice: Number(product.salePrice || product.price) || 0,
        category: product.categories?.[0]?.name,
      },
      { openDrawer: false },
    );
  }

  const label = outOfStock
    ? t('soldOut')
    : isVariable
      ? t('chooseOptions')
      : t('addToCart');

  return { addToCart, outOfStock, isVariable, label };
}
