import { useEffect } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { resolveAssetUrl } from '../api/client.js';

// Mounts once at the top of the tree. Swaps the browser tab's favicon,
// document title, AND the PWA manifest based on the active company. With
// no company active (login screen, master viewing the dashboard before
// picking a tenant), falls back to the Storix master brand.
//
// PWA dynamic manifest: we build a manifest JSON in-memory at runtime
// containing the company's name + logo + theme color, expose it as a
// blob: URL, and point `<link rel="manifest">` at that URL. The browser
// captures whatever manifest is current when the user accepts the
// install prompt — so a user signed into "Acme Co" who clicks Install
// gets an installed app named "Acme Co" with their logo. (Note: once
// installed, the manifest is baked in; switching companies after that
// requires re-installing to update name/icon.)
const DEFAULT_FAVICON = '/storixicon.png';
const DEFAULT_TITLE = 'Storix';
const DEFAULT_THEME_COLOR = '#10b981';

function buildManifest({ name, iconUrl, themeColor }) {
  return {
    name: name || DEFAULT_TITLE,
    short_name: (name || DEFAULT_TITLE).slice(0, 12),
    description: `${name || DEFAULT_TITLE} operations portal`,
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#020617',
    theme_color: themeColor || DEFAULT_THEME_COLOR,
    icons: [
      {
        src: iconUrl,
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: iconUrl,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any maskable',
      },
    ],
  };
}

export default function FaviconSwapper() {
  const { company } = useAuth();
  const targetIcon = company?.faviconUrl
    ? resolveAssetUrl(company.faviconUrl)
    : DEFAULT_FAVICON;
  const targetTitle = company?.name ? company.name : DEFAULT_TITLE;
  // Company's accent color (if set in Appearance) drives the PWA theme
  // color — the splash screen + status bar tint on Android.
  const targetTheme = company?.accentColor || DEFAULT_THEME_COLOR;

  // Favicon swap — keep the icon link tags in sync.
  useEffect(() => {
    document
      .querySelectorAll(
        'link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]',
      )
      .forEach((node) => node.parentNode?.removeChild(node));

    const link = document.createElement('link');
    link.rel = 'icon';
    link.href = targetIcon;
    document.head.appendChild(link);

    const apple = document.createElement('link');
    apple.rel = 'apple-touch-icon';
    apple.href = targetIcon;
    document.head.appendChild(apple);

    return () => {
      try {
        link.parentNode?.removeChild(link);
        apple.parentNode?.removeChild(apple);
      } catch {
        /* ignore */
      }
    };
  }, [targetIcon]);

  // Title swap — also restored to the default on unmount so a brief
  // navigation away (e.g. logout) doesn't strand a stale tenant name in
  // the tab.
  useEffect(() => {
    const previous = document.title;
    document.title = targetTitle;
    return () => {
      document.title = previous || DEFAULT_TITLE;
    };
  }, [targetTitle]);

  // Dynamic PWA manifest. Generated as a Blob URL each time the active
  // company changes; we revoke the previous URL to avoid leaking object
  // URLs over a long session of company switching.
  //
  // The icon needs to be a fully-qualified absolute URL (Blob URLs are
  // their own origin, so a relative `src` would resolve to `blob:...`).
  // resolveAssetUrl returns absolute URLs for server-hosted assets;
  // relative defaults like `/storixicon.png` get expanded against
  // window.location.origin.
  useEffect(() => {
    const absoluteIcon = /^https?:\/\//.test(targetIcon)
      ? targetIcon
      : new URL(targetIcon, window.location.origin).href;

    const manifest = buildManifest({
      name: targetTitle,
      iconUrl: absoluteIcon,
      themeColor: targetTheme,
    });
    const blob = new Blob([JSON.stringify(manifest)], {
      type: 'application/manifest+json',
    });
    const url = URL.createObjectURL(blob);

    // Remove any pre-existing manifest tags (the static one from
    // index.html plus any previous blob we injected).
    document
      .querySelectorAll('link[rel="manifest"]')
      .forEach((node) => node.parentNode?.removeChild(node));

    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = url;
    document.head.appendChild(link);

    // Theme-color meta — updates Android's status bar / splash tint.
    let themeMeta = document.querySelector('meta[name="theme-color"]');
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.name = 'theme-color';
      document.head.appendChild(themeMeta);
    }
    themeMeta.setAttribute('content', targetTheme);

    return () => {
      try {
        link.parentNode?.removeChild(link);
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(url);
    };
  }, [targetTitle, targetIcon, targetTheme]);

  return null;
}
