'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getProfile } from '@/lib/account';

/**
 * Header account trigger. When the shopper has "signed in" (i.e. placed an
 * order from this browser, so we saved their name locally) it shows their
 * first name next to the avatar; otherwise it's the plain account icon.
 *
 * Stays in sync via the `bb-account-changed` event (same-tab, fired by
 * saveProfile/signOut) and the native `storage` event (other tabs).
 */
export default function HeaderAccountButton() {
  const [name, setName] = useState('');

  useEffect(() => {
    const read = () => {
      const p = getProfile();
      setName(p.fullName?.trim().split(/\s+/)[0] || '');
    };
    read();
    window.addEventListener('bb-account-changed', read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('bb-account-changed', read);
      window.removeEventListener('storage', read);
    };
  }, []);

  return (
    <Link
      href="/account"
      aria-label={name ? `Account — ${name}` : 'Account'}
      className="flex h-11 items-center justify-center gap-2 rounded-full px-2.5 text-ink-700 hover:bg-ink-100 hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5 shrink-0">
        <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 20a7 7 0 0 1 14 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {name && (
        <span className="hidden max-w-[7rem] truncate text-sm font-medium sm:inline">
          {name}
        </span>
      )}
    </Link>
  );
}
