import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

// Shared idle-hide state for the mobile shell. Both <TopBar> and
// <BottomNav> consume `idle` so they slide off-screen together after the
// user stops interacting for ~2 seconds — same pattern as a phone's
// video player chrome.
//
// Activity sources that reset the timer:
//   · touchstart / mousedown  (the explicit "tap to show" gesture)
//   · keydown                 (someone using a hardware keyboard / a11y)
//
// Scroll deliberately does NOT reset the timer here: BottomNav already
// hides on scroll past 80px, and we don't want a long scroll session to
// keep the top/bottom bars pinned over the content. The user can still
// tap once to bring them back.
//
// `wake()` is exposed for components that want to force chrome on (e.g.
// the More sheet opening, the actions panel sliding down).
const MobileChromeCtx = createContext({
  idle: false,
  wake: () => {},
});

const IDLE_MS = 2000;

export function MobileChromeProvider({ children }) {
  const [idle, setIdle] = useState(false);
  const timerRef = useRef(null);

  const wake = useCallback(() => {
    setIdle(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setIdle(true), IDLE_MS);
  }, []);

  useEffect(() => {
    // Kick off the very first idle timer so chrome auto-hides on a fresh
    // page load if the user is just looking, not touching.
    wake();
    const onActivity = () => wake();
    window.addEventListener('touchstart', onActivity, { passive: true });
    window.addEventListener('mousedown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    // Pointer events cover stylus / pen input on Windows tablets.
    window.addEventListener('pointerdown', onActivity, { passive: true });
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      window.removeEventListener('touchstart', onActivity);
      window.removeEventListener('mousedown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('pointerdown', onActivity);
    };
  }, [wake]);

  return (
    <MobileChromeCtx.Provider value={{ idle, wake }}>
      {children}
    </MobileChromeCtx.Provider>
  );
}

export function useMobileChrome() {
  return useContext(MobileChromeCtx);
}
