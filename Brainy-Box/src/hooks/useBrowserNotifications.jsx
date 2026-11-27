import { useCallback, useEffect, useState } from 'react';

// Wraps the browser Notification API plus an opt-in toggle persisted in
// localStorage so once the user enables alerts on a device, they stay
// enabled across sessions.
//
// Notification.requestPermission() must be invoked from a user gesture
// on most browsers (and silently denied otherwise) — call `enable()`
// from a click handler.
//
// `notify({ title, body, url, tag })` prefers the service worker
// registration so the toast survives even if the tab is in the
// background / minimized. Falls back to the in-page Notification
// constructor when no SW is registered.

const ENABLED_KEY = 'storix-notifications-enabled';

function readPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

export function useBrowserNotifications() {
  const [permission, setPermission] = useState(readPermission);
  const [enabled, setEnabled] = useState(
    () => localStorage.getItem(ENABLED_KEY) === '1',
  );

  // Browsers don't fire an event when the user changes permission via
  // site settings, so poll lightly. Cheap because it's a synchronous
  // read of a static value.
  useEffect(() => {
    const id = setInterval(() => {
      const next = readPermission();
      setPermission((cur) => (cur === next ? cur : next));
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // Persist the user's opt-in choice. Once they flip it off we stop
  // firing notifications even if the system permission is still granted.
  useEffect(() => {
    if (enabled) localStorage.setItem(ENABLED_KEY, '1');
    else localStorage.removeItem(ENABLED_KEY);
  }, [enabled]);

  const enable = useCallback(async () => {
    if (permission === 'unsupported') return 'unsupported';
    let p = permission;
    if (p === 'default') {
      p = await Notification.requestPermission();
      setPermission(p);
    }
    if (p === 'granted') {
      setEnabled(true);
      return 'granted';
    }
    return p; // 'denied'
  }, [permission]);

  const disable = useCallback(() => {
    setEnabled(false);
  }, []);

  const notify = useCallback(
    async ({
      title,
      body,
      url = '/',
      tag,
      renotify = false,
      icon,
      badge,
    } = {}) => {
      if (!enabled || permission !== 'granted') return false;
      // Skip notifications when the user is actively looking at the page —
      // a system toast on a focused tab is annoying spam.
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        return false;
      }
      // Default to the Storix icon if no company-specific one was passed.
      const finalIcon = icon || '/storixicon.png';
      const finalBadge = badge || finalIcon;
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.ready;
          if (reg?.active) {
            reg.active.postMessage({
              type: 'show-notification',
              title,
              body,
              url,
              tag,
              renotify,
              icon: finalIcon,
              badge: finalBadge,
            });
            return true;
          }
        }
      } catch {
        /* fall through to in-page fallback */
      }
      try {
        // In-page Notification — only works when the tab is alive but
        // backgrounded. Won't fire if the tab is fully closed.
        // eslint-disable-next-line no-new
        new Notification(title || 'Storix', {
          body: body || '',
          icon: finalIcon,
          badge: finalBadge,
          tag,
        });
        return true;
      } catch {
        return false;
      }
    },
    [enabled, permission],
  );

  return {
    supported: permission !== 'unsupported',
    permission,
    enabled: enabled && permission === 'granted',
    enable,
    disable,
    notify,
  };
}
