import type { Metadata } from 'next';
import { getTenantInfo } from '@/lib/api';
import { isPublished } from '@/lib/tenant';
import AccountPageBody from '@/components/account/AccountPageBody';

export const metadata: Metadata = {
  title: 'My Account',
  description: 'Your saved details, wishlist, and orders.',
  robots: { index: false, follow: false },
};

export default async function AccountPage() {
  // companyId is needed client-side to build the public Pathao tracking URL
  // (/api/public/:companyId/track/...). It's safe to expose — it's already in
  // every public storefront URL.
  const tenant = await getTenantInfo().catch(() => null);
  const companyId = tenant && isPublished(tenant) ? tenant.id : '';
  return <AccountPageBody companyId={companyId} />;
}
