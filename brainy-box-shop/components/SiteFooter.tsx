import Link from 'next/link';
import { isPublished } from '@/lib/tenant';
import { loadPageContent } from '@/lib/pageContent';
import type { TenantInfo } from '@/lib/types';
import SmartImage from './shared/SmartImage';
import SiteFooterNav, { type FooterSection } from './SiteFooterNav';
import SiteFooterBreadcrumb from './SiteFooterBreadcrumb';

/**
 * Storefront footer. Layout mirrors the reference agency footer:
 *   1. an outer padding wrapper (aligns with the SEO text above),
 *   2. a breadcrumb path track,
 *   3. link groups — columns on desktop, accordions on mobile,
 *   4. a brand strip (logo + about + socials),
 *   5. a bottom bar: copyright on the left, legal links separated by "|".
 * Content is BrainyBox's own (real store links + tenant data), not the
 * agency's — only the structure is shared.
 */

// Six full-width footer columns, matching the reference layout. The
// Contact column's phone/email/address come from live tenant data and are
// appended at render time.
const SHOP_LINKS = [
  { label: 'All Products', href: '/shop' },
  { label: 'Shop by Age', href: '/shop-by-age' },
  { label: 'Categories', href: '/categories' },
  { label: 'Search', href: '/search' },
];

const COMPANY_LINKS = [
  { label: 'About Us', href: '/about' },
  { label: 'Our Impact', href: '/impact' },
  { label: 'Why Choose Us', href: '/about#why' },
  { label: 'Gifting', href: '/gifting' },
];

const EXPLORE_LINKS = [
  { label: 'Blog', href: '/blog' },
  { label: 'New Arrivals', href: '/shop?sort=date-desc' },
  { label: 'Best Sellers', href: '/shop?sort=rating-desc' },
  { label: 'Testimonials', href: '/testimonials' },
];

const RESOURCES_LINKS = [
  { label: 'Contact Us', href: '/contact' },
  { label: 'Track Order', href: '/account' },
  { label: 'Wishlist', href: '/wishlist' },
  { label: 'Benefits', href: '/policies/benefits' },
];

const LEGAL_LINKS = [
  { label: 'Privacy Policy', href: '/policies/privacy' },
  { label: 'Terms & Conditions', href: '/policies/terms-conditions' },
  { label: 'Refund Policy', href: '/policies/refund-return' },
  { label: 'Disclaimer', href: '/policies/disclaimer' },
];

// Bottom-bar links (only Site Map now — the policy links live in the Legal
// column above).
const BOTTOM_LEGAL = [{ label: 'Site Map', href: '/sitemap.xml' }];

export default async function SiteFooter({ tenant }: { tenant: TenantInfo }) {
  const year = new Date().getFullYear();

  if (!isPublished(tenant)) {
    return (
      <footer className="bg-ink-100 py-6 text-center text-xs text-ink-500">
        © {year} {tenant.name}
      </footer>
    );
  }

  const social = tenant.social || {};
  const contact = tenant.contact || { email: '', phone: '', address: '' };

  // Merchant-editable footer content (Footer editor):
  //   · legal line — copyright + "Powered by" name/link
  //   · payment — uploaded payment-method logos (bottom row)
  //   · aiThinks — uploaded AI badges (image + link), under the tagline
  // Nothing is shown for the badge/payment rows until the merchant adds them.
  const { sections } = await loadPageContent('footer', {
    seoText: { body: '' },
    legal: {
      copyright: '',
      poweredByPrefix: 'Powered by',
      poweredByText: '',
      poweredByHref: '',
    },
    payment: {
      items: [] as { image?: string; label?: string }[],
    },
    aiThinks: {
      title: 'What AI really thinks about us',
      items: [] as { image?: string; href?: string; label?: string }[],
    },
  });
  const legal = sections.legal;
  const paymentItems = (sections.payment?.items || []).filter((p) => p?.image);
  const aiThinksTitle = sections.aiThinks?.title || 'What AI really thinks about us';
  const aiBadges = (sections.aiThinks?.items || []).filter((b) => b?.image);
  const seoHtml = typeof sections.seoText?.body === 'string' ? sections.seoText.body : '';

  // Contact column — built from live tenant data.
  const contactLinks = [
    contact.phone ? { label: contact.phone, href: `tel:${contact.phone.replace(/[^\d+]/g, '')}` } : null,
    // { label: 'Hotline: 09647001199', href: 'tel:09647001199' },
    contact.email ? { label: contact.email, href: `mailto:${contact.email}` } : null,
    contact.address ? { label: contact.address } : null,
  ].filter(Boolean) as FooterSection['links'];

  const navSections: FooterSection[] = [
    { title: 'Shop', links: SHOP_LINKS },
    { title: 'Company', links: COMPANY_LINKS },
    { title: 'Explore', links: EXPLORE_LINKS },
    { title: 'Resources', links: RESOURCES_LINKS },
    { title: 'Legal', links: LEGAL_LINKS },
    { title: 'Contact', links: contactLinks },
  ];

  return (
    <>
      {/* SEO text block — shown above the footer on every page. Muted,
          small type with inline links, like the reference layout. */}
      {seoHtml.trim() && (
        <section className="mt-24 border-t border-ink-100 bg-white">
          <div
            className="bb-seo-text mx-auto max-w-7xl px-6 py-10 text-sm leading-relaxed text-ink-500 [&_a]:text-brand-primary [&_a]:underline [&_a:hover]:text-ink-900 [&_p]:mb-4 [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-semibold [&_h2]:text-ink-700 [&_h3]:mb-2 [&_h3]:mt-3 [&_h3]:font-semibold [&_h3]:text-ink-700 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mb-1 md:px-12 lg:px-20"
            dangerouslySetInnerHTML={{ __html: seoHtml }}
          />
        </section>
      )}

      <footer className={`${seoHtml.trim() ? '' : 'mt-24'} border-t border-ink-200 bg-white`}>
        {/* Outer padding layer — aligns footer content with the SEO text
            above it at every breakpoint. */}
        <div className="px-6 md:px-12 lg:px-20">
          <div className="mx-auto max-w-7xl">
            {/* Breadcrumb path track */}
            <SiteFooterBreadcrumb />

            {/* Link groups — six full-width columns on desktop, accordions on
                mobile. */}
            <nav aria-label="Footer" className="pt-2 pb-5 lg:pt-3 lg:pb-6">
              <SiteFooterNav sections={navSections} />
            </nav>

            {/* Brand strip — LEFT: tagline, then the merchant's "What AI
                thinks about us" heading + AI icons (configured in the portal).
                RIGHT: social icons, aligned to the BOTTOM so they sit on the
                same row as the AI icons. */}
            <div className="flex flex-col gap-4 pb-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-md">
                <p className="text-sm leading-relaxed text-ink-600">
                  {tenant.tagline?.trim() ||
                    `${tenant.name} — eco-friendly, screen-free toys and books that spark curiosity, creativity, and growth in every child.`}
                </p>

                {aiBadges.length > 0 && (
                  <>
                    {/* h2, not h4: the footer renders under pages whose
                        deepest heading is h1 or h2, so an h4 here skips a
                        level (an accessibility failure — screen-reader
                        users navigate by heading level). Styling is
                        unchanged; only the level is. */}
                    <h2 className="mt-3 text-sm font-semibold text-ink-800">
                      {aiThinksTitle}
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-2.5">
                      {aiBadges.map((b, i) => (
                        <AiBadge
                          key={i}
                          src={b.image as string}
                          href={b.href}
                          label={b.label}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* Social icons — right side, aligned to the same bottom row as
                  the AI icons on the left. */}
              <div className="flex shrink-0 items-center gap-2.5">
                {social.facebook && <SocialBubble href={social.facebook} kind="facebook" />}
                {social.instagram && <SocialBubble href={social.instagram} kind="instagram" />}
                {social.youtube && <SocialBubble href={social.youtube} kind="youtube" />}
                {social.linkedin && <SocialBubble href={social.linkedin} kind="linkedin" />}
                {social.tiktok && <SocialBubble href={social.tiktok} kind="tiktok" />}
                {social.whatsapp && <SocialBubble href={social.whatsapp} kind="whatsapp" />}
              </div>
            </div>

            {/* Bottom bar — ONE row: copyright (left), payment logos
                (middle), "Powered by … | Site Map" (right). Wraps gracefully
                on small screens. */}
            <div className="flex flex-col items-center gap-3 border-t border-ink-200 py-4 text-center text-xs text-ink-500 sm:flex-row sm:justify-between sm:text-left">
              {/* Left — copyright */}
              <p className="shrink-0 sm:order-1">
                {legal.copyright ||
                  `Copyright © ${year} ${tenant.name}. All rights reserved.`}
              </p>

              {/* Middle — merchant-uploaded payment method logos */}
              {paymentItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 sm:order-2">
                  {paymentItems.map((p, i) => (
                    <span
                      key={i}
                      className="relative flex h-7 w-12 items-center justify-center rounded-md bg-white ring-1 ring-ink-200"
                    >
                      <SmartImage
                        src={p.image as string}
                        alt={p.label || 'Payment method'}
                        sizes="48px"
                        fit="contain"
                        // Payment marks are flat logos at 48px — the
                        // default q65 smudges their lettering, and the
                        // extra bytes at this size are negligible.
                        quality={80}
                        className="p-1"
                      />
                    </span>
                  ))}
                </div>
              )}

              {/* Right — Powered by … | Site Map */}
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 sm:order-3 sm:justify-end">
                {legal.poweredByText?.trim() && (
                  <span className="flex items-center gap-1.5">
                    {legal.poweredByPrefix || 'Powered by'}{' '}
                    {legal.poweredByHref ? (
                      <a
                        href={legal.poweredByHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-ink-700 hover:text-ink-900 hover:underline"
                      >
                        {legal.poweredByText}
                      </a>
                    ) : (
                      <span className="font-semibold text-ink-700">{legal.poweredByText}</span>
                    )}
                  </span>
                )}
                {legal.poweredByText?.trim() && (
                  <span aria-hidden className="text-ink-300">
                    |
                  </span>
                )}
                {BOTTOM_LEGAL.map(({ label, href }) => (
                  <Link
                    key={label}
                    href={href}
                    className="transition-colors hover:text-ink-900 hover:underline hover:underline-offset-4"
                  >
                    {label}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      </footer>
    </>
  );
}

// A merchant-configured "What AI thinks about us" badge — an uploaded icon
// (set in the portal footer editor) inside a circular chip. The icon is
// GREYSCALE at rest and turns full colour on hover. Optionally wrapped in
// the link the merchant provided.
function AiBadge({
  src,
  href,
  label,
}: {
  src: string;
  href?: string;
  label?: string;
}) {
  const inner = (
    <span className="group relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-ink-200 transition hover:ring-ink-300">
      <SmartImage
        src={src}
        // When wrapped in a link, the <a>'s own aria-label below already
        // carries the accessible name — a non-empty alt here would make
        // screen readers announce the same thing twice. Unwrapped badges
        // still need SOME name, so they fall back to "AI mention" instead
        // of the bare (and, with several un-labelled badges in a row,
        // indistinguishable) "AI".
        alt={href ? '' : label || 'AI mention'}
        sizes="36px"
        fit="contain"
        quality={80}
        className="p-1 opacity-70 grayscale transition duration-300 group-hover:opacity-100 group-hover:grayscale-0"
      />
    </span>
  );
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label || 'AI mention'}
      title={label}
    >
      {inner}
    </a>
  ) : (
    inner
  );
}

function SocialBubble({ href, kind }: { href: string; kind: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={kind}
      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#1D7C93]/30 bg-white text-[#1D7C93] transition-colors hover:border-[#1D7C93] hover:bg-[#1D7C93] hover:text-white"
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden>
        {kind === 'facebook' && (
          <path d="M22 12a10 10 0 1 0-11.6 9.88V15h-2.5v-3h2.5V9.6c0-2.5 1.5-3.85 3.7-3.85 1.07 0 2.2.19 2.2.19v2.43h-1.24c-1.22 0-1.6.76-1.6 1.54V12h2.73l-.44 3H13.4v6.88A10 10 0 0 0 22 12Z" />
        )}
        {kind === 'instagram' && (
          <path d="M12 2.2c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.42.56.22.95.48 1.37.9.42.42.68.81.9 1.37.17.43.37 1.06.42 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.42 2.23-.22.56-.48.95-.9 1.37-.42.42-.81.68-1.37.9-.43.17-1.06.37-2.23.42-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.42a3.7 3.7 0 0 1-1.37-.9 3.7 3.7 0 0 1-.9-1.37c-.17-.43-.37-1.06-.42-2.23C2.21 15.58 2.2 15.2 2.2 12s.01-3.58.07-4.85c.05-1.17.25-1.8.42-2.23.22-.56.48-.95.9-1.37.42-.42.81-.68 1.37-.9.43-.17 1.06-.37 2.23-.42C8.42 2.21 8.8 2.2 12 2.2Zm0 5.8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 1.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Zm5.4-2.6a.94.94 0 1 0 0 1.88.94.94 0 0 0 0-1.88Z" />
        )}
        {kind === 'youtube' && (
          <path d="M23.5 6.2a3 3 0 0 0-2.1-2.13C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.57A3 3 0 0 0 .5 6.2 31.2 31.2 0 0 0 0 12a31.2 31.2 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.13c1.9.57 9.4.57 9.4.57s7.5 0 9.4-.57a3 3 0 0 0 2.1-2.13A31.2 31.2 0 0 0 24 12a31.2 31.2 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.4 3.6-6.4 3.6Z" />
        )}
        {kind === 'tiktok' && (
          <path d="M16 3v2.5a4 4 0 0 0 4 4v3a7 7 0 0 1-4-1.3V16a6 6 0 1 1-6-6h1v3h-1a3 3 0 1 0 3 3V3h3Z" />
        )}
        {kind === 'linkedin' && (
          <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9h4v12H3V9Zm6 0h3.8v1.7h.05c.53-1 1.83-2.05 3.77-2.05C20.4 8.65 22 10.5 22 14v7h-4v-6.2c0-1.48-.03-3.38-2.06-3.38-2.06 0-2.38 1.6-2.38 3.27V21H9V9Z" />
        )}
        {kind === 'whatsapp' && (
          <path d="M20.5 3.5A11 11 0 0 0 3.4 17.4L2 22l4.7-1.4a11 11 0 0 0 5.3 1.4 11 11 0 0 0 8.5-18.5ZM12 20a9 9 0 0 1-4.6-1.3l-.3-.2-3 .9.9-2.9-.2-.3a9 9 0 1 1 7.2 3.8Zm5-6.7c-.3-.2-1.7-.8-2-.9-.3-.1-.5-.2-.7.1-.2.3-.8 1-1 1.2-.2.2-.4.2-.7 0-.3-.1-1.2-.5-2.3-1.4-.9-.8-1.5-1.8-1.6-2.1-.2-.3 0-.5.1-.6.1-.1.3-.4.4-.5l.3-.4.1-.2c0-.1 0-.3-.1-.4-.1-.2-.7-1.7-1-2.3-.3-.5-.5-.4-.7-.4l-.6-.1c-.2 0-.5.1-.8.4-.3.3-1 .9-1 2.3 0 1.3.9 2.6 1 2.8.1.2 1.7 2.6 4.2 3.6.6.2 1 .4 1.4.5.6.2 1.2.2 1.6.1.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4Z" />
        )}
      </svg>
    </a>
  );
}

