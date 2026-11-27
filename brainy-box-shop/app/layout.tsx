import './globals.css';
import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Poppins, Patrick_Hand, Noto_Sans_Bengali } from 'next/font/google';
import { getTenantInfo } from '@/lib/api';
import { currentOrigin, isPublished } from '@/lib/tenant';
import { currentLang } from '@/lib/locale';
import { uiT } from '@/lib/ui-i18n';
import { organizationJsonLd, websiteJsonLd } from '@/lib/seo';
import { hexToRgbString } from '@/lib/format';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';
import { CartProvider } from '@/lib/cart';
import { WishlistProvider } from '@/lib/wishlist';
import CartDrawer from '@/components/cart/CartDrawer';
import StickyCartButton from '@/components/cart/StickyCartButton';
import FloatingContactButtons from '@/components/shared/FloatingContactButtons';
import PreviewScrollListener from '@/components/PreviewScrollListener';
import AttributionCapture from '@/components/AttributionCapture';
import CustomerSessionBootstrap from '@/components/CustomerSessionBootstrap';
import LeadCapturePopup from '@/components/cart/LeadCapturePopup';
import GtmPageView from '@/components/GtmPageView';
import GtmConfig from '@/components/GtmConfig';
import ConsentBanner from '@/components/ConsentBanner';

// Body / nav / button sans. Poppins matches the brainyboxbd.com
// production site so the visual identity carries across.
// Body font — the only font that's actually in the critical render path,
// so it's the only one we preload. Trim to the 3 weights real UI uses
// (400/600/700) to cut preloaded font bytes.
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
  preload: true,
});

// Decorative display face (hero/campaign headings only). Not needed for
// first paint, so don't preload it — it swaps in when ready.
const patrickHand = Patrick_Hand({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-patrick-hand',
  display: 'swap',
  preload: false,
});

// Bengali face — large (~250 KB) and only used on Bangla stores. NEVER
// preload it: that was blocking first paint by ~300 ms on English
// storefronts that never render a Bengali glyph. It still loads on
// demand (swap) wherever Bangla text actually appears.
const notoBangla = Noto_Sans_Bengali({
  subsets: ['bengali'],
  variable: '--font-noto-bangla',
  display: 'swap',
  preload: false,
});

// Google Search's favicon crawler (Googlebot-Image) wants a real
// `<link rel="icon">` with `type` + `sizes` set — Next.js's metadata
// `icons` object only emits those when we pass them explicitly (the
// bare-string form omits both, which Next's own docs say to avoid).
// https://developers.google.com/search/docs/appearance/favicon-in-search
function mimeTypeForUrl(url: string): string | undefined {
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.ico')) return 'image/x-icon';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.gif')) return 'image/gif';
  return undefined;
}

// apple-touch-icon has NEVER supported SVG (or ICO) — iOS Safari, and
// favicon validators like Google's Rich Results tool, expect a raster
// image there specifically. Serving an SVG under that rel fails
// validation even though the exact same file is perfectly valid as the
// regular `icon`/`shortcut icon`.
const RASTER_TYPES = new Set(['image/png', 'image/webp', 'image/jpeg', 'image/gif']);

// Builds the full icons metadata object for a tenant. Prefers the
// merchant's uploaded favicon; falls back to their logo (a real,
// existing image) rather than a hardcoded `/favicon.ico` path that
// doesn't exist in this app — a 404'd favicon is a well-documented
// reason Google shows a generic globe instead of the site's icon.
function buildIcons(
  faviconUrl: string,
  logoUrl: string,
  faviconIcoUrl?: string,
  appleTouchIconUrl?: string,
): Metadata['icons'] {
  const src = faviconUrl || logoUrl;
  if (!src) return undefined;
  const type = mimeTypeForUrl(src);
  // SVGs have no fixed raster size — Next's own file-based convention
  // uses sizes="any" for them; PNG/WebP/ICO get an explicit square size
  // since that's what's actually produced by the portal's favicon
  // upload/crop tool.
  const sizes = type === 'image/svg+xml' ? 'any' : '48x48';
  // List the primary favicon first, then the auto-generated .ico as a
  // second <link rel="icon"> — browsers/crawlers pick whichever they
  // understand best; .ico is the most universally recognized legacy
  // format (old browser tab restores hitting a bare /favicon.ico,
  // bookmark icons, etc), auto-generated on upload — see
  // backend/src/services/faviconIco.service.js.
  const icon = [
    { url: src, type, sizes },
    ...(faviconIcoUrl
      ? [{ url: faviconIcoUrl, type: 'image/x-icon', sizes: '16x16 32x32 48x48' }]
      : []),
  ];

  // apple-touch-icon must be raster (the rel has never supported SVG or
  // ICO). Preference order, and NEVER the logo:
  //   1. the 180x180 PNG the backend renders from the favicon
  //   2. the favicon itself, when it is already a raster format
  //   3. omit the tag
  //
  // It used to fall back to the company LOGO here. That is different
  // artwork, and Chrome treats apple-touch-icon as a high-resolution
  // site icon (home-screen adds, bookmark tiles, the New Tab shortcut
  // grid) — so an .ico or .svg favicon meant the logo was shown as the
  // site icon. Omitting is correct: every consumer degrades gracefully
  // to the regular favicon, which is the right image.
  const appleSrc =
    appleTouchIconUrl || (type && RASTER_TYPES.has(type) ? src : '');
  const appleType = appleTouchIconUrl ? 'image/png' : type;
  const apple =
    appleSrc && appleType && RASTER_TYPES.has(appleType)
      ? [{ url: appleSrc, type: appleType, sizes: '180x180' }]
      : undefined;

  return { icon, shortcut: [{ url: src, type }], apple };
}

/**
 * Per-tenant <head> metadata. Next generates this server-side on every
 * request (cached via the same tenant-info ISR window) so each
 * subdomain serves its own branded title, favicon, OG tags, and
 * verification tokens. The defaults from storefrontSeo apply unless a
 * specific page overrides them.
 */
export async function generateMetadata(): Promise<Metadata> {
  const origin = await currentOrigin();
  try {
    const tenant = await getTenantInfo();
    if (!isPublished(tenant)) {
      return {
        title: `${tenant.name} — coming soon`,
        icons: buildIcons(
          tenant.faviconUrl,
          tenant.logoUrl,
          tenant.faviconIcoUrl,
          tenant.appleTouchIconUrl,
        ),
        robots: { index: false, follow: false },
      };
    }
    const title = tenant.seo?.title || tenant.name;
    const description =
      tenant.seo?.description || tenant.tagline || `Shop at ${tenant.name}`;
    const ogImage = tenant.seo?.ogImageUrl || tenant.heroBannerUrl || tenant.logoUrl;
    // Geo meta tags — older but still consumed by some local search
    // engines + cited by AI assistants. We emit Bangladesh-default when
    // the merchant hasn't picked, since the product market is BD.
    const geoRegion = tenant.seo?.geoRegion || 'BD';
    const geoPlacename = tenant.seo?.geoCity || tenant.contact?.address || 'Bangladesh';
    return {
      metadataBase: new URL(origin),
      title: {
        default: title,
        template: `%s | ${tenant.name}`,
      },
      description,
      keywords: tenant.seo?.keywords || undefined,
      icons: buildIcons(
          tenant.faviconUrl,
          tenant.logoUrl,
          tenant.faviconIcoUrl,
          tenant.appleTouchIconUrl,
        ),
      verification: {
        google: tenant.seo?.googleVerification || undefined,
        other: tenant.seo?.bingVerification
          ? { 'msvalidate.01': tenant.seo.bingVerification }
          : undefined,
      },
      // Tell Google to give us the widest image preview and longest
      // snippet on rich results. Default Google behaviour caps
      // snippets at ~160 chars and uses small images.
      robots: {
        index: true,
        follow: true,
        googleBot: {
          index: true,
          follow: true,
          'max-image-preview': 'large',
          'max-snippet': -1,
          'max-video-preview': -1,
        },
      },
      openGraph: {
        type: 'website',
        siteName: tenant.name,
        title,
        description,
        url: origin,
        images: ogImage ? [{ url: ogImage, width: 1200, height: 630 }] : undefined,
        locale: tenant.defaultLocale === 'en' ? 'en_US' : 'bn_BD',
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: ogImage ? [ogImage] : undefined,
      },
      // NO `alternates.canonical` here. Metadata is inherited, so a
      // canonical set at the layout level silently tells Google that every
      // page without its own is a duplicate of the HOME page — which is
      // what kept /shop-by-age/* and /categories out of the results.
      // Each indexable page sets its own; the rest are already noindex.
      other: {
        'geo.region': geoRegion,
        'geo.placename': geoPlacename,
        // Lets client-side beacons (comment / view / react) tell the
        // backend which tenant they belong to — the storefront host's
        // subdomain isn't always the company slug.
        'x-tenant-slug': tenant.slug,
      },
    };
  } catch {
    // If the API is down at metadata time, fall through to a generic
    // title so the page still renders (with whatever content it can).
    return { title: 'Storefront' };
  }
}

export const viewport: Viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const origin = await currentOrigin();
  let tenant: Awaited<ReturnType<typeof getTenantInfo>> | null = null;
  try {
    tenant = await getTenantInfo();
  } catch {
    // Render an empty shell — pages catch their own errors and decide
    // whether to show a friendly "tenant offline" page.
  }

  // Compute brand custom properties. Defaults are baked into globals.css
  // so a missing tenant or unset colours still produce a usable page.
  const primaryRgb = tenant && isPublished(tenant) ? hexToRgbString(tenant.theme.primaryColor) : null;
  const accentRgb = tenant && isPublished(tenant) ? hexToRgbString(tenant.theme.accentColor) : null;
  const themeStyle: React.CSSProperties = {};
  if (primaryRgb) (themeStyle as Record<string, string>)['--brand-primary-rgb'] = primaryRgb;
  if (accentRgb) (themeStyle as Record<string, string>)['--brand-accent-rgb'] = accentRgb;

  // Reflect the visitor's chosen language on <html lang>. MUST match
  // whatever currentLang() resolves to everywhere else (SiteHeader, nav,
  // UI strings) — falling back to the tenant's defaultLocale here instead
  // of 'en' used to let <html lang="bn"> ship on a page whose actual text
  // was rendered in English, which is a real screen-reader bug (WCAG
  // 3.1.1): the lang attribute must describe the rendered content, not a
  // separate "what the merchant prefers" setting.
  const activeLang = await currentLang();
  const lang = activeLang;

  // Per-tenant tracking config — GTM, Meta/TikTok Pixel IDs, per-event
  // toggles, Consent Mode defaults, Enhanced Conversions — all configured
  // on the portal's "Tracking & Analytics" tab (Company.storefrontTracking).
  // Never hardcoded: this is a multi-tenant app, so a static ID would send
  // every store's traffic into ONE merchant's ad account. Each ID being
  // blank independently disables just that platform's script.
  const tracking = tenant && isPublished(tenant) ? tenant.tracking : undefined;
  const gtmId = tracking?.googleTagManagerId || '';
  const metaPixelId = tracking?.metaPixelId || '';
  const tiktokPixelId = tracking?.tiktokPixelId || '';
  const anyTrackingConfigured = !!(gtmId || metaPixelId || tiktokPixelId);

  // PUBLIC origin of the API the browser talks to (favicon, uploads, the
  // client-side storefront calls). Taken from the tenant's own asset URLs
  // first — the backend returns those as absolute public URLs — because
  // BACKEND_URL is what the SERVER uses, and on the VPS that's the
  // internal backend address, not something a browser can connect to. The
  // first version read BACKEND_URL only, and the hint silently vanished in
  // production. Empty (no hint) when neither is a public https origin.
  const apiOrigin = (() => {
    const candidates = [
      tenant && isPublished(tenant) ? tenant.faviconUrl : '',
      tenant?.logoUrl || '',
      process.env.BACKEND_URL || '',
    ];
    for (const raw of candidates) {
      try {
        const url = new URL(raw);
        if (url.protocol === 'https:') return url.origin;
      } catch {
        // relative or empty — try the next one
      }
    }
    return '';
  })();

  // The backend already picked at most ONE popup campaign for this visitor
  // (see popupCampaign.service.js's selectCampaignForVisitor) — narrow the
  // enabled/disabled union here once so the JSX below can read fields
  // directly instead of repeating the discriminant check per prop.
  const leadPopup = tenant && isPublished(tenant) ? tenant.leadCapturePopup : undefined;
  const popupCampaign = leadPopup?.enabled ? leadPopup : undefined;
  const consentDefaults = {
    analytics: tracking?.consent?.defaultAnalyticsStorage || 'granted',
    ad: tracking?.consent?.defaultAdStorage || 'denied',
  } as const;
  const consentBannerOn = tracking?.consent?.bannerEnabled !== false;

  return (
    <html
      lang={lang}
      className={`${poppins.variable} ${patrickHand.variable} ${notoBangla.variable}`}
      style={themeStyle}
    >
      {/*
        NO manual <head> element here. React owns <head> in the App Router
        — hand-rolling one makes the server and client trees disagree at
        the <html> node, which is the hydration failure (React #418,
        "args[]=HTML") the live site logs on every page. React 19 hoists
        <link> into <head> by itself, and next/script places scripts, so
        rendering both as ordinary children is both correct and safer.

        Tag scripts load `afterInteractive`, so the browser only discovers
        these hosts once hydration runs — by then it pays DNS + TLS before
        a single byte of pixel arrives, and the pixel is what the
        merchant's ad attribution depends on. Warming the connections
        costs nothing, and we only emit hints for tags that ARE configured
        (Lighthouse warns past ~4 origins).

        The API host gets a full preconnect, not just dns-prefetch: the
        favicon, the apple-touch icon and the client-side calls (session,
        cart sync, reviews) all come from it, and Lighthouse measured
        ~415 ms of connection setup being paid on the first of them.
      */}
      {apiOrigin && (
        <>
          <link rel="preconnect" href={apiOrigin} crossOrigin="" />
          <link rel="dns-prefetch" href={apiOrigin} />
        </>
      )}
      {gtmId && (
        <>
          <link rel="preconnect" href="https://www.googletagmanager.com" crossOrigin="" />
          <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        </>
      )}
      {metaPixelId && (
        <>
          <link rel="preconnect" href="https://connect.facebook.net" crossOrigin="" />
          <link rel="dns-prefetch" href="https://connect.facebook.net" />
        </>
      )}
      {tiktokPixelId && <link rel="dns-prefetch" href="https://analytics.tiktok.com" />}
      {gtmId && (
        <>
          {/* Google Tag Manager */}
          <Script id="gtm-head" strategy="afterInteractive">
            {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${gtmId}');`}
          </Script>
          {/* End Google Tag Manager */}
        </>
      )}
      {/*
        suppressHydrationWarning on <body> silences the Grammarly /
        ColorZilla / similar extension noise. Those extensions inject
        attributes like `data-new-gr-c-s-check-loaded` after first paint,
        which React would otherwise flag as a server/client HTML
        mismatch. This is the canonical Next.js workaround — it only
        suppresses warnings about THIS node, not its children.
      */}
      <body suppressHydrationWarning className="font-sans antialiased text-ink-800 bg-white">
        {/* Sets Consent Mode defaults + primes the tracking modules'
            per-event toggles BEFORE any tag script below can fire. */}
        {anyTrackingConfigured && (
          <GtmConfig
            events={tracking?.events}
            hasMeta={!!metaPixelId}
            hasTiktok={!!tiktokPixelId}
            enhancedConversions={!!tracking?.enhancedConversions}
            consentDefaults={consentDefaults}
          />
        )}
        {gtmId && (
          <>
            {/* Google Tag Manager (noscript) */}
            <noscript>
              <iframe
                src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
                height="0"
                width="0"
                style={{ display: 'none', visibility: 'hidden' }}
              />
            </noscript>
            {/* End Google Tag Manager (noscript) */}
          </>
        )}
        {metaPixelId && (
          <Script id="meta-pixel" strategy="afterInteractive">
            {`!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${metaPixelId}');`}
          </Script>
        )}
        {metaPixelId && (
          <noscript>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              height="1"
              width="1"
              style={{ display: 'none' }}
              alt=""
              src={`https://www.facebook.com/tr?id=${metaPixelId}&ev=PageView&noscript=1`}
            />
          </noscript>
        )}
        {tiktokPixelId && (
          <Script id="tiktok-pixel" strategy="afterInteractive">
            {`!function (w, d, t) {
  w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<e.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var a=document.createElement("script");a.type="text/javascript",a.async=!0,a.src=i+"?sdkid="+e+"&lib="+t;var s=document.getElementsByTagName("script")[0];s.parentNode.insertBefore(a,s)};
  ttq.load('${tiktokPixelId}');
  ttq.page();
}(window, document, 'ttq');`}
          </Script>
        )}
        {tenant && (
          <>
            {organizationJsonLd(tenant, origin) && (
              <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                  __html: JSON.stringify(organizationJsonLd(tenant, origin)),
                }}
              />
            )}
            {websiteJsonLd(tenant, origin) && (
              <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                  __html: JSON.stringify(websiteJsonLd(tenant, origin)),
                }}
              />
            )}
          </>
        )}
        <CartProvider>
          <WishlistProvider>
            <PreviewScrollListener />
            <AttributionCapture />
            <CustomerSessionBootstrap />
            <LeadCapturePopup
              enabled={!!popupCampaign}
              campaignId={popupCampaign?.campaignId}
              copy={
                popupCampaign
                  ? {
                      headline: popupCampaign.headline,
                      subheadline: popupCampaign.subheadline,
                      buttonLabel: popupCampaign.buttonLabel,
                      successMessage: popupCampaign.successMessage,
                      successNote: popupCampaign.successNote,
                      continueLabel: popupCampaign.continueLabel,
                    }
                  : undefined
              }
              offer={popupCampaign?.offer}
              trigger={popupCampaign?.trigger}
            />
            {anyTrackingConfigured && (
              <Suspense fallback={null}>
                <GtmPageView />
              </Suspense>
            )}
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink-900 focus:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {uiT(lang)('skipToContent')}
            </a>
            {tenant ? <SiteHeader tenant={tenant} /> : null}
            <main id="main-content" className="min-h-screen">
              {children}
            </main>
            {tenant ? <SiteFooter tenant={tenant} /> : null}
            <CartDrawer />
            {/* Floating sticky cart — shows only when the cart has items. */}
            <StickyCartButton />
            {/* WhatsApp + Call, bottom-right of every page. On a product
                page WhatsApp carries that product's pre-filled message. */}
            {tenant && isPublished(tenant) && (
              <FloatingContactButtons
                whatsappNumber={tenant.social?.whatsapp || ''}
                callNumber={tenant.contact?.phone || tenant.storePhone || ''}
              />
            )}
            {anyTrackingConfigured && consentBannerOn && <ConsentBanner />}
          </WishlistProvider>
        </CartProvider>
      </body>
    </html>
  );
}
