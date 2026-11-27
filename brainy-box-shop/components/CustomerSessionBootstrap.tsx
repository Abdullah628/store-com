'use client';

import { useEffect } from 'react';
import { getSession } from '@/lib/clientApi';
import { saveProfile, saveActiveCoupon, isSignedIn } from '@/lib/account';

/**
 * Defensive resync of the storefront's local "recognized shopper" state
 * from the backend's scoped session cookie (see customerSession.service.js)
 * — covers the case where the cookie survived but localStorage got
 * cleared (or vice versa is just a no-op). Renders nothing. Mounted once
 * in the root layout, same pattern as AttributionCapture.
 *
 * Only writes local state FORWARD (cookie → localStorage), never the
 * reverse — this component doesn't create or clear sessions, just keeps
 * the browser's own account.ts state in step with what the server
 * already confirmed.
 */
export default function CustomerSessionBootstrap() {
  useEffect(() => {
    // Already have a local profile — no need to hit the network. Keeps
    // this a true "only matters when local state was wiped" fallback.
    if (isSignedIn()) return;
    getSession().then((session) => {
      if (!session.signedIn || !session.customer) return;
      saveProfile({
        fullName: session.customer.fullName,
        email: session.customer.email,
        phone: session.customer.phone,
        district: session.customer.district,
        address: session.customer.address,
      });
      if (session.activeCoupon) saveActiveCoupon(session.activeCoupon);
    });
  }, []);
  return null;
}
