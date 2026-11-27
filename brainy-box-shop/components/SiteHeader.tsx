import Link from 'next/link';
import { listCategories, listAgeParents } from '@/lib/api';
import { isPublished } from '@/lib/tenant';
import { currentLang } from '@/lib/locale';
import type { TenantInfo } from '@/lib/types';
import AnnouncementBar from './AnnouncementBar';
import BrandLogo from './BrandLogo';
import HeaderCartButton from './cart/HeaderCartButton';
import HeaderWishlistButton from './wishlist/HeaderWishlistButton';
import HeaderAccountButton from './account/HeaderAccountButton';
import MobileNav from './MobileNav';
import LanguageToggle from './LanguageToggle';
import SearchSuggest from './SearchSuggest';

/**
 * Top-of-page navigation. Three rows:
 *
 *   1. Slate announcement bar with the running promo line.
 *   2. Main nav: Shop / Shop By Age / Gifting / Get to Know Us on the
 *      left, the colourful Brainybox-style logo dead-centre, search +
 *      account + cart icons on the right.
 *
 * The category dropdown for "Shop By Age" uses live data from the
 * backend so the bar mirrors the merchant's actual catalogue.
 */
export default async function SiteHeader({ tenant }: { tenant: TenantInfo }) {
  const lang = await currentLang();
  let categories: Awaited<ReturnType<typeof listCategories>>['items'] = [];
  let ageParents: Awaited<ReturnType<typeof listAgeParents>>['items'] = [];
  try {
    if (isPublished(tenant)) {
      const [c, ages] = await Promise.all([
        listCategories(),
        listAgeParents().catch(() => ({ items: [] })),
      ]);
      categories = c.items.slice(0, 8);
      ageParents = ages.items;
    }
  } catch {
    /* ignore */
  }

  return (
    <header className="sticky top-0 z-30 bg-white">
      <AnnouncementBar />

      <div className="border-b border-ink-100">
        <div className="mx-auto flex max-w-page items-center gap-2 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
          {/* Mobile hamburger (hidden on lg where the nav below shows) */}
          <MobileNav ageParents={ageParents} currentLang={lang} />

          {/* Logo first — allowed to shrink so the right cluster always fits
              on small phones. */}
          <Link
            href="/"
            className="flex min-w-0 shrink items-center overflow-hidden"
            aria-label={tenant.name}
          >
            <BrandLogo tenant={tenant} />
          </Link>

          {/* Then the menu (desktop) */}
          <nav
            className="ml-4 hidden items-center gap-6 text-sm text-ink-700 lg:flex xl:ml-8"
            aria-label="Primary"
          >
            <Link href="/shop" className="hover:text-ink-900">
              Shop
            </Link>
            <DropdownLink label="Shop By Age">
              {ageParents.length > 0 ? (
                ageParents.map((a) => (
                  <DropdownItem key={a.slug} href={`/shop-by-age/${a.slug}`}>
                    {a.name}
                  </DropdownItem>
                ))
              ) : (
                // Fallback when the tenant has no "Year Old" parent
                // categories yet — still surface a working link.
                <DropdownItem href="/shop">Browse all</DropdownItem>
              )}
            </DropdownLink>
            <Link href="/gifting" className="hover:text-ink-900">
              Gifting
            </Link>
            <DropdownLink label="Get to Know Us">
              <DropdownItem href="/about">About us</DropdownItem>
              <DropdownItem href="/contact">Contact</DropdownItem>
              <DropdownItem href="/impact">Impact</DropdownItem>
            </DropdownLink>
          </nav>

          {/* Right utility cluster — search, account, wishlist, cart, then
              the EN/বাংলা switch at the very end. Tighter gaps on mobile
              and the least-essential icon (wishlist) hides on the smallest
              phones so nothing overflows. */}
          <div className="ml-auto flex shrink-0 items-center justify-end gap-1 sm:gap-2">
            <SearchSuggest />

            {/* Account icon hidden below sm: to match the mobile header
                design (hamburger / logo / search / cart only) — still
                reachable from the burger menu drawer's "My Account" link. */}
            <span className="hidden sm:inline-flex">
              <HeaderAccountButton />
            </span>
            {/* Wishlist hidden on the tightest phones (still reachable via
                the account flow) so the cart + language toggle always fit. */}
            <span className="hidden min-[400px]:inline-flex">
              <HeaderWishlistButton />
            </span>
            <HeaderCartButton />
            {/* Language switch — desktop only. On mobile it lives inside
                the burger menu drawer. */}
            <span className="hidden lg:inline-flex">
              <LanguageToggle current={lang} />
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}

/* ─────────── Small bits ─────────── */

function DropdownLink({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="group relative">
      <button
        type="button"
        className="flex items-center gap-1 hover:text-ink-900"
        aria-haspopup="true"
      >
        {label}
        <svg viewBox="0 0 24 24" fill="none" className="h-3 w-3">
          <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </button>
      <div className="invisible absolute left-0 top-full z-10 min-w-[180px] translate-y-1 rounded-2xl border border-ink-100 bg-white p-2 shadow-xl opacity-0 transition group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
        <ul className="text-sm">{children}</ul>
      </div>
    </div>
  );
}

function DropdownItem({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link
        href={href}
        className="block rounded-lg px-3 py-2 text-ink-700 hover:bg-ink-100 hover:text-ink-900"
      >
        {children}
      </Link>
    </li>
  );
}
