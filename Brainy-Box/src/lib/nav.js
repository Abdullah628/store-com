import {
  LayoutDashboard,
  ShoppingBag,
  ShoppingCart,
  Percent,
  Sparkles,
  Megaphone,
  UserSquare2,
  Baby,
  Truck,
  Store,
  Newspaper,
  Package,
  Boxes,
  ClipboardList,
  Landmark,
  Wallet,
  Receipt,
  Mail,
  MessageSquare,
  Zap,
  Calendar as CalendarIcon,
  Users as UsersIcon,
  Activity as ActivityIcon,
  Building2,
  Settings as SettingsIcon,
  Palette,
  Lock,
  PenLine,
  CalendarClock,
  Code2,
  BrainCircuit,
} from 'lucide-react';

/**
 * The ONE navigation definition.
 *
 * Previously the desktop sidebar and the mobile "More" sheet each kept
 * their own copy, and they drifted: nine pages — Carts, Coupons, Popup
 * campaigns, Children, Storefront, Blog, AI Analysis, Calendar and
 * Activity log — existed on desktop but were unreachable on a phone.
 * Both now render from here, so adding a page once puts it everywhere.
 *
 * Sections group pages by the JOB they do, so a new page has an obvious
 * home and the list stays scannable. "Sales" had grown to hold half the
 * portal — orders sat next to the blog writer, ad spend and the children
 * list — so customers, marketing and the storefront now have their own
 * sections. Order runs roughly by how often a shop owner needs them.
 */
export const TENANT_NAV = [
  {
    label: null,
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      // The second dashboard, so it sits beside the first rather than
      // three sections down: ad spend against the portal's own order
      // data, deliberately separate from the Dashboard's Facebook panel,
      // which shows Meta's attributed numbers rather than real orders.
      {
        to: '/marketing',
        label: 'Marketing Dashboard',
        icon: Megaphone,
        roles: ['owner', 'manager'],
      },
    ],
  },
  {
    // Day-to-day order handling: what came in, what stalled in a cart,
    // what is on its way out.
    label: 'Sales',
    items: [
      { to: '/orders', label: 'Orders', icon: ShoppingBag },
      { to: '/carts', label: 'Carts', icon: ShoppingCart, roles: ['owner', 'manager'] },
      { to: '/deliveries', label: 'Deliveries', icon: Truck },
    ],
  },
  {
    // The people behind the orders, and the children they shop for.
    label: 'Customers',
    items: [
      { to: '/customers', label: 'Customers', icon: UserSquare2 },
      { to: '/children', label: 'Children', icon: Baby },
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
      // catch-all "Finance".
      { to: '/finance', label: 'Capital', icon: Landmark, roles: ['owner', 'manager'] },
      { to: '/expenses', label: 'Expenses', icon: Wallet },
      // Pathao-courier invoices live under Finance — money in/out for the
      // courier billing cycles, not order management.
      { to: '/invoices', label: 'Pathao Invoices', icon: Receipt },
    ],
  },
  {
    // Everything aimed at winning the next order: the offers themselves,
    // what the ads cost, and what the AI makes of it all.
    label: 'Marketing',
    items: [
      { to: '/coupons', label: 'Coupons', icon: Percent, roles: ['owner', 'manager'] },
      { to: '/popup-campaigns', label: 'Popup campaigns', icon: Sparkles, roles: ['owner', 'manager'] },
      // On-demand AI reads of sales, SEO, Google ranking and social.
      { to: '/ai-analysis', label: 'AI Analysis', icon: BrainCircuit, roles: ['owner', 'manager'] },
    ],
  },
  {
    // The public shop and everything published on it.
    label: 'Storefront',
    items: [
      // Public Next.js storefront on <slug>.<base-domain>. This page
      // edits the storefront's brand/copy/SEO; the actual storefront
      // is a separate app behind Nginx.
      { to: '/storefront-settings', label: 'Storefront', icon: Store, roles: ['owner', 'manager'] },
      { to: '/blog', label: 'Blog', icon: Newspaper, roles: ['owner', 'manager'] },
      // AI Blog Writer — the topic queue, and the daily schedules that
      // drain it. Posts land under Blog above; nothing here writes
      // without the backend's `blog:watch` process running.
      { to: '/ai-writer', label: 'AI Blog Writer', icon: PenLine, roles: ['owner', 'manager'] },
      { to: '/ai-schedule', label: 'Scheduled Blogs', icon: CalendarClock, roles: ['owner', 'manager'] },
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
      // per-day business performance. Sits next to Automations because
      // most use is "see what's scheduled / add one here".
      { to: '/calendar', label: 'Calendar', icon: CalendarIcon, roles: ['owner', 'manager'] },
    ],
  },
  {
    label: 'Admin',
    items: [
      // "Team" reads more naturally than "Users" for portal operators.
      { to: '/users', label: 'Team', icon: UsersIcon, roles: ['owner', 'manager'] },
      // Activity log — audit trail of every mutation site-wide. Owners
      // see everyone's actions; managers see their own. Under Admin
      // because the use case is investigation, not daily work.
      { to: '/activity-log', label: 'Activity log', icon: ActivityIcon, roles: ['owner', 'manager'] },
    ],
  },
];

export const MASTER_ITEMS = [
  { to: '/admin/companies', label: 'Companies', icon: Building2 },
];

/**
 * Account pages. On desktop these live in the user menu, so the sidebar
 * omits them — but a phone has no user menu, which is why the More sheet
 * appends them.
 */
export const ACCOUNT_ITEMS = [
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
  { to: '/appearance', label: 'Appearance', icon: Palette },
  {
    to: '/developers',
    label: 'Developers',
    icon: Code2,
    roles: ['master', 'owner', 'manager'],
  },
  { to: '/change-password', label: 'Change Password', icon: Lock },
];

/**
 * Role-filtered sections ready to render.
 *
 * `exclude` drops routes already reachable elsewhere in that surface —
 * the mobile sheet passes the bottom-nav tabs so they aren't listed
 * twice. `extraSections` are appended after the tenant nav.
 */
export function buildNavSections({
  role,
  isMaster = false,
  exclude = [],
  extraSections = [],
} = {}) {
  const skip = new Set(exclude);
  const visible = (item) => {
    if (skip.has(item.to)) return false;
    if (!item.roles) return true;
    if (isMaster) return true;
    return item.roles.includes(role);
  };

  const sections = TENANT_NAV.map((s) => ({
    ...s,
    items: s.items.filter(visible),
  })).filter((s) => s.items.length > 0);

  if (isMaster) {
    sections.push({ label: 'Master', items: MASTER_ITEMS.filter(visible) });
  }
  for (const extra of extraSections) {
    const items = extra.items.filter(visible);
    if (items.length) sections.push({ ...extra, items });
  }
  return sections;
}
