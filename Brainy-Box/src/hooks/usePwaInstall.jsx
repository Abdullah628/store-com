import { useEffect, useState } from 'react';

// Tracks PWA install eligibility and exposes a `promptInstall()` function
// that triggers the browser's native add-to-home-screen dialog.
//
// Returns:
//   canInstall      — true when the browser has fired the beforeinstall-
//                     prompt event and the user hasn't yet acted on it.
//   isInstalled     — true once the app launches in `display-mode: standalone`
//                     or the SW reports an installed PWA.
//   promptInstall() — call to show the system prompt; resolves to the
//                     user's choice ('accepted' | 'dismissed' | null).
//
// Behaviour:
//   · Chrome / Edge / Samsung: native `beforeinstallprompt` flow.
//   · iOS Safari: no API. `canInstall` stays false; UI should fall back
//     to an instructional copy ("Tap Share → Add to Home Screen").
export function usePwaInstall() {
  const [deferredEvent, setDeferredEvent] = useState(null);
  const [isInstalled, setIsInstalled] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia?.('(display-mode: standalone)')?.matches,
  );

  useEffect(() => {
    const onBeforeInstall = (e) => {
      // Stash the event so we can fire it later from a user gesture —
      // calling prompt() outside a click handler is silently ignored
      // by Chrome.
      e.preventDefault();
      setDeferredEvent(e);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = async () => {
    if (!deferredEvent) return null;
    deferredEvent.prompt();
    const { outcome } = await deferredEvent.userChoice;
    // The event is one-shot; null it out either way.
    setDeferredEvent(null);
    return outcome;
  };

  // iOS detection so callers can show "Add to Home Screen" instructions.
  const isIOS = typeof navigator !== 'undefined' &&
    /iPhone|iPad|iPod/.test(navigator.userAgent) &&
    !window.MSStream;

  return {
    canInstall: !!deferredEvent && !isInstalled,
    isInstalled,
    isIOS,
    promptInstall,
  };
}
