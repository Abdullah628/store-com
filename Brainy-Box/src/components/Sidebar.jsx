import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  ShoppingCart,
  Truck,
  Receipt,
  Wallet,
  Boxes,
  Building2,
  ClipboardList,
  Landmark,
  Users as UsersIcon,
  Mail,
  MessageSquare,
  UserSquare2,
  Baby,
  Zap,
  Calendar as CalendarIcon,
  Activity as ActivityIcon,
  Store,
  Newspaper,
  Sparkles,
  Percent,
} from 'lucide-react';
import clsx from 'clsx';
import BrandLogo from './BrandLogo.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import { buildNavSections } from '../lib/nav.js';
import { resolveAssetUrl } from '../api/client.js';

// Master/software icon for the collapsed sidebar (no tenant active).
const MASTER_COLLAPSED_ICON = '/storixicon.png';

// Roles allowed to see each item. Empty/undefined = visible to everyone with
// an active company. Master always sees everything.
//
// Nav is organised into segments so related features cluster together:
//   · Overview — the home/dashboard (no header — always visible first)
//   · Sales — anything customer-order related
//   · Inventory — products + supply chain
//   · Finance — money in/out
//   · Engage — outbound comms + workflows
//   · Admin — user / company management
//
// Section headers are rendered when expanded; hidden (replaced by a
// subtle divider) when the sidebar is collapsed so the icon column
// stays clean.
const TENANT_NAV = [
  {
    label: null,
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ],
  },
  {
    label: 'Sales',
    items: [
      { to: '/orders', label: 'Orders', icon: ShoppingBag },
      { to: '/customers', label: 'Customers', icon: UserSquare2 },
      { to: '/children', label: 'Children', icon: Baby },
      { to: '/deliveries', label: 'Deliveries', icon: Truck },
      // Public Next.js storefront on <slug>.<base-domain>. This page
      // edits the storefront's brand/copy/SEO; the actual storefront
      // is a separate app behind Nginx.
      { to: '/storefront-settings', label: 'Storefront', icon: Store, roles: ['owner', 'manager'] },
      { to: '/blog', label: 'Blog', icon: Newspaper, roles: ['owner', 'manager'] },
      { to: '/ai-analysis', label: 'AI Analysis', icon: Sparkles, roles: ['owner', 'manager'] },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { to: '/products', label: 'Products', icon: Package },
      // "Cost Lots" → "Stock Lots" reads more naturally; the page tracks
      // per-batch stock receipts with their cost.
      { to: '/lots', label: 'Manage Stocks', icon: Boxes },
      // "Purchases" was ambiguous (any purchase?); these are formal POs
      // with an approval workflow → "Purchase Orders".
      { to: '/purchases', label: 'Purchase Orders', icon: ClipboardList, roles: ['owner', 'manager'] },
    ],
  },
  {
    label: 'Finance',
    items: [
      // The page is the capital ledger (paid-up, investments, purchases,
      // refunds, adjustments). "Capital" reads more precisely than the
      // catch-all "Finance" — and frees the segment header from a
      // duplicate label.
      { to: '/finance', label: 'Capital', icon: Landmark, roles: ['owner', 'manager'] },
      { to: '/expenses', label: 'Expenses', icon: Wallet },
      // Pathao-courier invoices live here under Finance — money in /
      // out tracking for the courier billing cycles. Used to sit under
      // Sales but it's really about cash, not order management.
      { to: '/invoices', label: 'Pathao Invoices', icon: Receipt },
    ],
  },
  {
    // "Engage" was marketing-jargon; "Communications" is plainer.
    label: 'Communications',
    items: [
      { to: '/email', label: 'Email', icon: Mail, roles: ['owner', 'manager'] },
      { to: '/messaging', label: 'Messaging', icon: MessageSquare, roles: ['owner', 'manager'] },
      // Plural — usually there's more than one automation.
      { to: '/automations', label: 'Automations', icon: Zap, roles: ['owner', 'manager'] },
      // Calendar — visual overlay of holidays, automation fires, and
      // per-day business performance. Lives next to Automations
      // because most use is "see what's scheduled / add one here".
      { to: '/calendar', label: 'Calendar', icon: CalendarIcon, roles: ['owner', 'manager'] },
    ],
  },
  {
    label: 'Admin',
    items: [
      // "Team" reads more naturally than "Users" for portal operators.
      { to: '/users', label: 'Team', icon: UsersIcon, roles: ['owner', 'manager'] },
      // Activity log — audit trail of every mutation site-wide. Owners
      // see everyone's actions; managers see their own. Lives under
      // Admin because the use case is investigation, not daily work.
      { to: '/activity-log', label: 'Activity log', icon: ActivityIcon, roles: ['owner', 'manager'] },
    ],
  },
];

export default function Sidebar({ collapsed, onToggle }) {
  const { isMaster, company, user } = useAuth();
  const role = user?.role;
  // Shared with the mobile More sheet — see lib/nav.js. The tenant nav
  // only applies inside a company; a master with none selected still
  // gets the Companies link.
  const sections = company
    ? buildNavSections({ role, isMaster })
    : buildNavSections({ role, isMaster }).filter((s) => s.label === 'Master');
  return (
    <aside
      className={clsx(
        // Border / radius / padding / shadow are all driven by the active
        // sidebar design CSS variables — don't add Tailwind utilities that
        // would override them (no `border-r`, no `p-*`, no `rounded-*`).
        'theme-sidebar shrink-0 transition-all duration-300 hidden lg:flex flex-col backdrop-blur-xl',
        collapsed ? 'w-20' : 'w-64',
      )}
    >
      <div className="flex items-center gap-3 px-5 py-5">
        {collapsed ? (
          // Collapsed mini-mark. Tenant view shows the company's favicon;
          // master / no-company view shows the Storix icon.
          <img
            src={
              company?.faviconUrl
                ? resolveAssetUrl(company.faviconUrl)
                : MASTER_COLLAPSED_ICON
            }
            alt={company?.name || 'Storix'}
            className="h-9 w-9 shrink-0 rounded-xl object-contain shadow-lg shadow-emerald-500/20"
          />
        ) : (
          <div className="leading-tight">
            <BrandLogo size="lg" />
            <div className="text-[10px] uppercase tracking-widest text-slate-400">
              {/* Admin Panel */}
            </div>
          </div>
        )}
      </div>

      {/* `min-h-0` lets this flex child shrink past its content height so
          `overflow-y-auto` can actually kick in. Without it, the nav
          expands the parent and the page-level scroll never engages.
          The `theme-sidebar-scroll` class keeps the scrollbar slim and
          themed in dark mode. */}
      <nav className="theme-sidebar-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-2">
        {sections.map((sec, secIdx) => (
          <div
            key={`sec-${secIdx}`}
            className={clsx(
              'space-y-1',
              // Gap above every section except the first. When collapsed
              // we use a thin divider instead of a header label.
              secIdx > 0 && (collapsed ? 'mt-2 border-t border-slate-200/40 pt-2 dark:border-slate-700/40' : 'mt-3'),
            )}
          >
            {!collapsed && sec.label && (
              <div className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {sec.label}
              </div>
            )}
            {sec.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    clsx(
                      // theme-sidebar-item supplies the radius from the
                      // design, so no Tailwind `rounded-*` here.
                      'theme-sidebar-item group relative flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition',
                      isActive
                        ? 'theme-sidebar-active'
                        : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]',
                      collapsed && 'justify-center px-0',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="theme-sidebar-active-rail absolute left-0 top-1/2 h-6 w-1 -translate-y-1/2 rounded-r-full" />
                      )}
                      <Icon size={18} className="shrink-0" />
                      {!collapsed && <span>{item.label}</span>}
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <button
        onClick={onToggle}
        className="m-3 rounded-xl border border-slate-200 bg-white/60 px-3 py-2 text-xs font-medium text-slate-500 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-900 dark:hover:text-white"
      >
        {collapsed ? '→' : '← Collapse'}
      </button>
    </aside>
  );
}
