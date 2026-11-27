import { createContext, useContext, useEffect, useState } from 'react';
import {
  login as apiLogin,
  logout as apiLogout,
  fetchSelf,
  switchCompany as apiSwitchCompany,
  exitCompany as apiExitCompany,
  impersonateUser as apiImpersonate,
  stopImpersonating as apiStopImpersonate,
  TOKEN_KEY,
} from '../api/client.js';
import { queryClient } from '../api/queryClient.js';

// Wipe every cached query so no data from the previous tenant or user
// survives into the new context. Called at every identity-change
// boundary: login, logout, master tenant switch, impersonation
// start/stop. This is the single most important multi-tenant safety
// rule — without it, Company A's products would briefly appear when
// switching to Company B.
function purgeCache() {
  queryClient.removeQueries();
}

const IMPERSONATION_KEY = 'brainybox-impersonating';
// Tiny snapshot of the most recent successful login so the login page can
// greet returning users with their last company's branding (or the master
// brand for master users). Persists across sessions; never holds secrets.
const LAST_LOGIN_KEY = 'brainybox-last-login';

function rememberLastLogin({ user, company }) {
  try {
    const ctx = {
      isMaster: user?.role === 'master',
      userEmail: user?.email || '',
      companyId: company?.id || company?._id || null,
      companyName: company?.name || '',
      companyLogoUrl: company?.logoUrl || '',
      companyFaviconUrl: company?.faviconUrl || '',
      at: Date.now(),
    };
    localStorage.setItem(LAST_LOGIN_KEY, JSON.stringify(ctx));
  } catch {
    /* localStorage quota / disabled — non-fatal */
  }
}

// Read the snapshot without throwing. Used by the login page before any
// network request — falls back to `null` on bad / missing data.
export function getLastLoginContext() {
  try {
    const raw = localStorage.getItem(LAST_LOGIN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [company, setCompany] = useState(null);
  const [booting, setBooting] = useState(true);
  const [impersonating, setImpersonating] = useState(() => {
    try {
      const raw = localStorage.getItem(IMPERSONATION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      setBooting(false);
      return;
    }
    fetchSelf()
      .then((r) => {
        setUser(r.user);
        setCompany(r.company || null);
        // Refresh the last-login snapshot so a returning visitor sees the
        // most up-to-date company logo / name on the login page after
        // they sign out.
        rememberLastLogin({ user: r.user, company: r.company });
      })
      .catch(() => localStorage.removeItem(TOKEN_KEY))
      .finally(() => setBooting(false));
  }, []);

  const signIn = async (email, password) => {
    const { token, user: u, company: c } = await apiLogin(email, password);
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.removeItem(IMPERSONATION_KEY);
    purgeCache();
    setImpersonating(null);
    setUser(u);
    setCompany(c || null);
    rememberLastLogin({ user: u, company: c });
    return { user: u, company: c };
  };

  const signOut = () => {
    // Fire the audit logout BEFORE we wipe the token — the endpoint
    // needs the bearer to know who's signing out. We don't block
    // the redirect on it; a failed write here just means the
    // session ends without an audit row, which is acceptable.
    apiLogout().catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(IMPERSONATION_KEY);
    purgeCache();
    setUser(null);
    setCompany(null);
    setImpersonating(null);
    window.location.href = '/login';
  };

  // Master-only: pick a company to act as.
  const switchToCompany = async (companyId) => {
    const { token, user: u, company: c } = await apiSwitchCompany(companyId);
    localStorage.setItem(TOKEN_KEY, token);
    purgeCache();
    setUser(u);
    setCompany(c || null);
    rememberLastLogin({ user: u, company: c });
    return c;
  };

  // Master-only: clear active company (return to "pick a company" state).
  const exitCompany = async () => {
    const { token, user: u } = await apiExitCompany();
    localStorage.setItem(TOKEN_KEY, token);
    purgeCache();
    setUser(u);
    setCompany(null);
  };

  // Master / owner: assume the identity of another user.
  const startImpersonation = async (userId) => {
    // Snapshot the *real* user before we overwrite state. We need name +
    // email + role for the banner; the token replacement is what actually
    // grants the impersonated session.
    const realSnapshot = user
      ? { id: user.id, name: user.name, email: user.email, role: user.role }
      : null;
    const { token, user: u, company: c } = await apiImpersonate(userId);
    localStorage.setItem(TOKEN_KEY, token);
    purgeCache();
    if (realSnapshot) {
      localStorage.setItem(
        IMPERSONATION_KEY,
        JSON.stringify({ realUser: realSnapshot }),
      );
      setImpersonating({ realUser: realSnapshot });
    }
    setUser(u);
    setCompany(c || null);
    return { user: u, company: c };
  };

  const stopImpersonation = async () => {
    const { token, user: u, company: c } = await apiStopImpersonate();
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.removeItem(IMPERSONATION_KEY);
    purgeCache();
    setImpersonating(null);
    setUser(u);
    setCompany(c || null);
    return u;
  };

  const isMaster = user?.role === 'master';

  // Called by the profile/settings modals after they save so the sidebar
  // logo, favicon swap, and CompanySwitcher pick up the new values without
  // a full page reload.
  const refreshCompany = (c) => setCompany(c || null);

  return (
    <AuthCtx.Provider
      value={{
        user,
        company,
        booting,
        isMaster,
        impersonating,
        signIn,
        signOut,
        switchToCompany,
        exitCompany,
        startImpersonation,
        stopImpersonation,
        refreshCompany,
      }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
}
