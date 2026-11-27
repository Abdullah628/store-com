import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getTenantInfo } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { isPublished } from '@/lib/tenant';
import CheckoutPageBody from '@/components/checkout/CheckoutPageBody';
import {
  CHECKOUT_DEFAULTS,
  type CheckoutContent,
} from '@/components/checkout/checkoutContent';

// Checkout is per-visitor and noindex — Google has no reason to crawl
// it, and indexing one of these would just produce a "Soft 404" once
// the visitor leaves.
export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  // Company name for the post-order thank-you modal + merchant-editable
  // checkout copy / payment logos (from the portal "Checkout page" editor).
  const [tenant, loaded] = await Promise.all([
    getTenantInfo().catch(() => null),
    // Cast the defaults through a plain record shape so the generic (which
    // needs an index signature) accepts our typed CheckoutContent.
    loadPageContent(
      'checkout',
      CHECKOUT_DEFAULTS as unknown as Record<string, Record<string, unknown>>,
    ),
  ]);
  const companyName = tenant && isPublished(tenant) ? tenant.name : '';
  const content = loaded.sections as unknown as CheckoutContent;
  // Per-store delivery rates (falls back to the flat defaults).
  const shippingRates =
    tenant && isPublished(tenant)
      ? tenant.shipping
      : { insideDhaka: 80, outsideDhaka: 120 };

  // CheckoutPageBody reads useSearchParams() (for ?buynow=1), which needs a
  // Suspense boundary during static rendering.
  return (
    <Suspense>
      <CheckoutPageBody
        companyName={companyName}
        content={content}
        shippingRates={shippingRates}
      />
    </Suspense>
  );
}
