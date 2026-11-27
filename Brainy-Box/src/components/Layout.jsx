import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';
import BottomNav from './BottomNav.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import ImpersonationBanner from './ImpersonationBanner.jsx';
import AppearanceCompanySync from './AppearanceCompanySync.jsx';
import { MobileChromeProvider } from '../hooks/useMobileChrome.jsx';

export default function Layout() {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  return (
    // Two-level layout: a vertical stack at the outer level so the
    // ImpersonationBanner can sit ABOVE the scroll container instead of
    // fighting the TopBar for the same `sticky top: 0` slot. The inner
    // flex-row holds the sidebar + scrollable main, just like before.
    //
    // On mobile (<lg) the sidebar hides itself and BottomNav takes over.
    // `pb-[var(--bottom-nav-h)]` reserves room so page content can scroll
    // fully past the floating nav. Padding shrinks on mobile (p-3) so we
    // get more usable screen real-estate — TopBar's negative margins are
    // tuned in lockstep below.
    <MobileChromeProvider>
      <div className="theme-page app-bg flex h-screen flex-col overflow-hidden">
        <AppearanceCompanySync />
        <ImpersonationBanner />
        <div className="flex min-h-0 flex-1">
          <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
          <main className="flex-1 overflow-y-auto">
            <div className="mobile-shell-pad">
              {/* Reset the boundary on every route change so a broken page doesn't
                  stay broken when the user navigates away. */}
              <ErrorBoundary key={location.pathname}>
                <Outlet />
              </ErrorBoundary>
            </div>
          </main>
        </div>
        <BottomNav />
      </div>
    </MobileChromeProvider>
  );
}
