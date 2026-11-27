/* Storix service worker.
 *
 * Responsibilities (minimum viable PWA):
 *   1. Install/activate quickly without caching the SPA shell — we
 *      explicitly skip waiting + claim clients so updates roll out on
 *      the next page load without a hard refresh.
 *   2. Pass-through fetch handler. We don't aggressively cache the SPA
 *      bundle because version mismatches between cached JS and a fresh
 *      server response cause the worst class of "stale-but-still-loaded"
 *      bugs. If you want offline support later, build it on top of this
 *      with a route-scoped strategy (network-first for /api, cache-first
 *      for /assets/* with a versioned URL).
 *   3. `push` + `notificationclick` handlers ready for Web Push. The
 *      `push` body is expected to be JSON: { title, body, url, tag }.
 *      Until a backend with VAPID + a subscription store is wired up,
 *      these handlers stay quiet — but the SW is registered so we can
 *      flip on Web Push without redeploying clients.
 */

const VERSION = 'storix-sw-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Network-only — no caching. See header comment for rationale.
  // Letting the event pass through (no respondWith) is equivalent and
  // lets the browser handle the request normally.
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Storix', body: event.data?.text() || '' };
  }
  const title = payload.title || 'Storix';
  const options = {
    body: payload.body || '',
    icon: '/storixicon.png',
    badge: '/storixicon.png',
    tag: payload.tag || 'storix-default',
    data: { url: payload.url || '/' },
    renotify: !!payload.renotify,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || '/';
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((wins) => {
        // If we have an open Storix window, focus it and navigate it.
        for (const w of wins) {
          if ('focus' in w) {
            w.focus();
            if ('navigate' in w) w.navigate(url);
            return null;
          }
        }
        // Otherwise open a fresh one.
        return self.clients.openWindow(url);
      }),
  );
});

// Listen for explicit "show notification" messages from the page. This
// is what powers in-tab notifications without needing the Push API —
// the page detects a new order in its polling loop and asks the SW to
// surface a system notification.
//
// The page is multi-tenant: each company supplies its own name (in the
// title) and favicon URL (in `icon` / `badge`) so the system toast
// shows the right brand instead of a generic Storix icon.
self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.type !== 'show-notification') return;
  const { title, body, url, tag, renotify, icon, badge } = msg;
  self.registration.showNotification(title || 'Storix', {
    body: body || '',
    icon: icon || '/storixicon.png',
    badge: badge || icon || '/storixicon.png',
    tag: tag || 'storix-default',
    data: { url: url || '/' },
    renotify: !!renotify,
  });
});
