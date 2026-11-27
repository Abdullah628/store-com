import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  Truck,
  UserSquare2,
  MoreHorizontal,
} from 'lucide-react';
import clsx from 'clsx';
import MoreSheet from './MoreSheet.jsx';
import { useMobileChrome } from '../hooks/useMobileChrome.jsx';

// The five primary tabs on mobile. Everything else lives in the "More"
// bottom sheet (rendered by MoreSheet). The order here drives the visual
// order — first item left, last item right.
const PRIMARY = [
  { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
  { to: '/orders', label: 'Orders', icon: ShoppingBag },
  { to: '/deliveries', label: 'Delivery', icon: Truck },
  { to: '/customers', label: 'Customers', icon: UserSquare2 },
  // The More item isn't a NavLink — it opens the sheet instead.
  { to: '__more__', label: 'More', icon: MoreHorizontal },
];

// Routes that aren't primary tabs but should highlight the "More" item
// while the user is on them (e.g. /products → More is active).
const PRIMARY_PATHS = new Set([
  '/dashboard',
  '/orders',
  '/deliveries',
  '/customers',
]);

export default function BottomNav() {
  const location = useLocation();
  const { idle } = useMobileChrome();
  const trackRef = useRef(null);
  const itemRefs = useRef([]);
  const [pill, setPill] = useState({ left: 0, width: 0, visible: false });
  const [moreOpen, setMoreOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const effectiveHidden = (hidden || idle) && !moreOpen;

  // Figure out which primary item should be marked active based on the
  // current route. Anything outside the four primaries shows "More" lit.
  const activeIndex = (() => {
    if (moreOpen) return 4;
    const idx = PRIMARY.findIndex(
      (it) => it.to !== '__more__' && location.pathname.startsWith(it.to),
    );
    if (idx >= 0) return idx;
    return PRIMARY_PATHS.has(location.pathname) ? -1 : 4;
  })();

  // Position the sliding pill behind the active item.
  useLayoutEffect(() => {
    const el = itemRefs.current[activeIndex];
    const track = trackRef.current;
    if (!el || !track) {
      setPill((p) => ({ ...p, visible: false }));
      return;
    }
    const trackBox = track.getBoundingClientRect();
    const itemBox = el.getBoundingClientRect();
    const inset = 8;
    setPill({
      left: itemBox.left - trackBox.left + inset,
      width: itemBox.width - inset * 2,
      visible: true,
    });
  }, [activeIndex, location.pathname]);

  // Re-measure on resize / orientation change.
  useEffect(() => {
    const onResize = () => {
      const el = itemRefs.current[activeIndex];
      const track = trackRef.current;
      if (!el || !track) return;
      const trackBox = track.getBoundingClientRect();
      const itemBox = el.getBoundingClientRect();
      const inset = 8;
      setPill({
        left: itemBox.left - trackBox.left + inset,
        width: itemBox.width - inset * 2,
        visible: true,
      });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [activeIndex]);

  // Native-app behaviour: hide on any scroll past the top threshold,
  // come back via swipe-up from the bottom edge or when scrolled back
  // near the top of the page.
  useEffect(() => {
    const SHOW_AT_TOP = 80;
    const EDGE_STRIP = 60;
    const SWIPE_THRESHOLD = 16;
    let candidate = null;
    let scrollIdle = null;

    const handleScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (y < SHOW_AT_TOP) {
        setHidden(false);
        return;
      }
      setHidden(true);
      clearTimeout(scrollIdle);
      scrollIdle = setTimeout(() => {
        const y2 = window.scrollY || document.documentElement.scrollTop || 0;
        if (y2 < SHOW_AT_TOP) setHidden(false);
      }, 250);
    };
    const handleTouchStart = (e) => {
      const t = e.touches?.[0];
      if (!t) return;
      const fromEdge = window.innerHeight - t.clientY <= EDGE_STRIP;
      candidate = { startY: t.clientY, fromEdge };
    };
    const handleTouchMove = (e) => {
      if (!candidate || !candidate.fromEdge) return;
      const t = e.touches?.[0];
      if (!t) return;
      const dy = candidate.startY - t.clientY;
      if (dy >= SWIPE_THRESHOLD) {
        setHidden(false);
        candidate = null;
      }
    };
    const handleTouchEnd = () => { candidate = null; };

    window.addEventListener('scroll', handleScroll, { capture: true, passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    return () => {
      clearTimeout(scrollIdle);
      window.removeEventListener('scroll', handleScroll, { capture: true });
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, []);

  const onItemClick = (e, item) => {
    if (item.to === '__more__') {
      e.preventDefault();
      setMoreOpen((v) => !v);
    } else {
      setMoreOpen(false);
    }
  };

  return (
    <>
      <nav
        className={clsx(
          'bottom-nav-shell lg:hidden',
          effectiveHidden && 'bottom-nav-hidden',
        )}
        aria-label="Primary"
      >
        <div ref={trackRef} className="bottom-nav-track">
          {pill.visible && (
            <span
              className="bottom-nav-pill"
              style={{
                transform: `translateX(${pill.left}px)`,
                width: pill.width,
              }}
            />
          )}
          {PRIMARY.map((item, i) => {
            const Icon = item.icon;
            const isActive = i === activeIndex;
            if (item.to === '__more__') {
              return (
                <button
                  key={item.to}
                  type="button"
                  ref={(el) => (itemRefs.current[i] = el)}
                  onClick={(e) => onItemClick(e, item)}
                  className={clsx(
                    'bottom-nav-item',
                    isActive && 'is-active',
                  )}
                  aria-expanded={moreOpen}
                  aria-label="More"
                >
                  <Icon size={22} className="bottom-nav-icon" />
                  <span className="bottom-nav-label">{item.label}</span>
                </button>
              );
            }
            return (
              <NavLink
                key={item.to}
                to={item.to}
                ref={(el) => (itemRefs.current[i] = el)}
                onClick={(e) => onItemClick(e, item)}
                className={clsx(
                  'bottom-nav-item',
                  isActive && 'is-active',
                )}
              >
                <Icon size={22} className="bottom-nav-icon" />
                <span className="bottom-nav-label">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <MoreSheet open={moreOpen} onClose={() => setMoreOpen(false)} />
    </>
  );
}
