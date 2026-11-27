import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  LogIn,
  Lock,
  Mail,
  TrendingUp,
  Truck,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth, getLastLoginContext } from '../hooks/useAuth.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import Spinner from '../components/Spinner.jsx';
import { useToast } from '../components/Toast.jsx';
import { resolveAssetUrl } from '../api/client.js';

const FEATURES = [
  {
    icon: TrendingUp,
    title: 'Unified analytics',
    body: 'Live revenue, profit, and stock health from your WooCommerce store — all in one place.',
  },
  {
    icon: Truck,
    title: 'Pathao integration',
    body: 'Create shipments straight from the order screen. City, zone, and area lookups built in.',
  },
  {
    icon: Sparkles,
    title: 'Bidirectional sync',
    body: 'Edit products, stock, and prices here — changes hit WordPress instantly. Edits in WP flow back too.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure by default',
    body: 'JWT-protected APIs. Your store keys never leave the backend.',
  },
];

export default function Login() {
  const { user, signIn, booting } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const toast = useToast();

  // Greet returning users with their last company's branding. Falls back
  // to the Storix master brand for a first-time visitor or when the
  // previous session was a master without an active tenant.
  const lastLogin = getLastLoginContext();
  const showCompanyBrand = !!(lastLogin && !lastLogin.isMaster && lastLogin.companyLogoUrl);
  const brandLogoSrc = showCompanyBrand
    ? resolveAssetUrl(lastLogin.companyLogoUrl)
    : undefined; // undefined → BrandLogo falls back to its theme defaults
  const brandName =
    lastLogin && !lastLogin.isMaster && lastLogin.companyName
      ? lastLogin.companyName
      : 'Storix';

  if (booting) return null;
  if (user) return <Navigate to={location.state?.from || '/'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn(email.trim(), password);
      // Master users without an active company get sent to the companies
      // page to pick one. Everyone else lands on the dashboard.
      const fallback =
        result?.user?.role === 'master' && !result.company
          ? '/admin/companies'
          : '/dashboard';
      navigate(location.state?.from || fallback, { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* LEFT — branded showcase */}
      <div
        className="relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex lg:w-1/2 xl:w-3/5"
        style={{
          background:
            'linear-gradient(135deg, #04211f 0%, #063b38 30%, #0a5e58 60%, #126b4a 100%)',
        }}
      >
        {/* Decorative blobs */}
        <div
          aria-hidden
          className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full opacity-25 blur-3xl"
          style={{ background: '#f59e3b' }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full opacity-20 blur-3xl"
          style={{ background: '#1aa3a0' }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.05]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(255,255,255,0.6) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Top: logo — always uses the light-bg variant since it sits on
            a white card, regardless of site theme. Shows the last
            logged-in company's logo when there was one, otherwise the
            Storix master brand. */}
        <div className="relative z-10">
          <div className="inline-flex items-center gap-2 rounded-2xl bg-white px-6 py-4 shadow-lg">
            <BrandLogo size="xl" theme="light" src={brandLogoSrc} />
          </div>
          <p className="mt-3 text-xs font-semibold uppercase tracking-[0.3em] text-white/80">
            Admin Panel
          </p>
        </div>

        {/* Middle: hero + features */}
        <div className="relative z-10 max-w-xl space-y-8">
          <div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight xl:text-5xl">
              Run your store
              <br />
              <span className="text-amber-200">with confidence.</span>
            </h1>
            <p className="mt-4 text-base text-white/90">
              The all-in-one command center for {brandName} — sales, inventory,
              shipments, and profits, every metric live in real time.
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <li
                  key={f.title}
                  className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur-sm"
                >
                  <div className="mb-2 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-300/30">
                    <Icon size={16} />
                  </div>
                  <div className="text-sm font-semibold text-white">{f.title}</div>
                  <div className="mt-1 text-xs text-white/85">{f.body}</div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Bottom */}
        <div className="relative z-10 flex items-center justify-between text-xs text-white/70">
          <span>© {new Date().getFullYear()} {brandName}</span>
          <span className="hidden sm:inline">
            Sign in to continue where you left off.
          </span>
        </div>
      </div>

      {/* RIGHT — form */}
      <div className="relative flex w-full flex-col items-center justify-center px-6 py-12 lg:w-1/2 xl:w-2/5">
        <div className="w-full max-w-sm">
          {/* Mobile-only logo — same light-bg variant as the desktop hero. */}
          <div className="mb-8 flex flex-col items-center text-center lg:hidden">
            <BrandLogo size="xl" theme="light" src={brandLogoSrc} />
            <p className="mt-2 text-xs uppercase tracking-[0.3em] text-slate-400">
              Admin Panel
            </p>
          </div>

          <div className="mb-6">
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              Welcome back
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Sign in to access the {brandName} dashboard.
            </p>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-500">
                Email
              </label>
              <div className="relative">
                <Mail
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  placeholder="you@brainybox.bd"
                />
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Password
                </label>
                <a
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    toast.info(
                      'Ask another admin to reset it from the Mongo dashboard.',
                      { title: 'Password reset is admin-only for now' },
                    );
                  }}
                  className="text-[11px] font-semibold text-emerald-600 hover:underline"
                >
                  Forgot?
                </a>
              </div>
              <div className="relative">
                <Lock
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !email || !password}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-sm font-semibold text-white shadow-sm transition hover:from-emerald-600 hover:to-teal-700 hover:shadow-md disabled:opacity-50"
            >
              {busy ? (
                <Spinner size={15} />
              ) : (
                <LogIn size={15} />
              )}
              Sign in
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            Protected by JWT · Your session lasts 7 days.
          </p>
        </div>
      </div>
    </div>
  );
}
