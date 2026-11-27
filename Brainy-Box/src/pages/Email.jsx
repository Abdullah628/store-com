import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Mail,
  FileText,
  Send,
  Settings as SettingsIcon,
  Plus,
  Trash2,
  Pencil,
  X,
  Save,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Power,
  RefreshCw,
  Zap,
  ChevronDown,
  Check,
  Lock,
  Search,
  Upload,
  Download,
  FileJson,
  FileSpreadsheet,
  ExternalLink,
  Ban,
  ShieldCheck,
} from 'lucide-react';

// Kinds the backend's systemEmail dispatcher recognises. Mirrors
// backend/src/models/emailTemplate.model.js → SYSTEM_TRIGGER_KINDS.
// Used by the editor to enable/disable the "Auto-trigger" checkbox and
// by the list view to badge templates that are wired to a system event.
const SYSTEM_TRIGGER_KINDS = new Set([
  'order_placed',
  // Internal "new order received" alert (sent to the operator's staff
  // inbox, not the customer). Fires on the same event as order_placed
  // but with a different recipient + richer body.
  'internal_order_alert',
  'order_processing',
  'order_shipped',
  'order_delivered',
  'order_completed',
  'order_cancelled',
  'order_refunded',
  'user_invited',
  'password_reset',
]);
import clsx from 'clsx';
import {
  fetchEmailSettings,
  updateEmailSettings,
  verifyEmailSmtp,
  sendTestEmail,
  fetchTopProductsPreview,
  validateEmailMarkup,
  fetchEmailTemplates,
  generateDefaultEmailTemplates,
  createEmailTemplate,
  updateEmailTemplate,
  deleteEmailTemplate,
  sendEmailManual,
  fetchEmailLog,
  fetchEmailLogEntry,
  resendEmailLog,
  testSendEmailTemplate,
  fetchEmailTemplateKinds,
  fetchEmailLogCategories,
  createEmailTemplateKind,
  renameEmailTemplateKind,
  deleteEmailTemplateKind,
  importEmailTemplates,
  downloadEmailImportTemplate,
  fetchEmailSuppressions,
  addEmailSuppression,
  updateEmailSuppression,
  deleteEmailSuppression,
  fetchEmailSenders,
  createEmailSender,
  updateEmailSender,
  deleteEmailSender,
  verifyEmailSender,
  sendTestFromEmailSender,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import Pagination, { paginate } from '../components/Pagination.jsx';
import RichTextEditor from '../components/RichTextEditor.jsx';
import VariableReference from '../components/TemplateVariableReference.jsx';
import { resolveAssetUrl } from '../api/client.js';

const escapeHtml = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// Sample for the {{topProducts}} variable so the editor preview shows
// the real product-row UI (the live send fills in actual best-sellers).
const SAMPLE_TOP_PRODUCTS_HTML = (() => {
  const tile = (emoji, label, price) =>
    `<td valign="top" style="padding:6px;width:112px;">
      <a href="#" style="text-decoration:none;display:block;background:#ffffff;border:1px solid #ececec;border-radius:12px;padding:8px;width:104px;">
        <div style="width:88px;height:88px;border-radius:8px;background:#f4f4f4;margin:0 auto 6px;text-align:center;font-size:42px;line-height:88px;">${emoji}</div>
        <div style="font-family:'Noto Sans Bengali','Poppins',sans-serif;font-size:11px;font-weight:600;color:#232323;line-height:1.3;text-align:center;height:30px;overflow:hidden;">${label}</div>
        <div style="font-family:'Poppins',sans-serif;font-size:12px;font-weight:700;color:#0094B6;text-align:center;margin-top:4px;">${price}</div>
      </a>
    </td>`;
  const cells = [
    tile('🧸', 'Wooden Pyramid', '৳ 2,850'),
    tile('🎳', 'Bowling Set', '৳ 2,090'),
    tile('🧩', 'Busy Cube', '৳ 1,450'),
    tile('🚗', 'Car Racing Toy', '৳ 990'),
  ].join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;">
    <tr><td align="center" style="padding:0;">
      <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>${cells}</tr></table>
    </td></tr>
  </table>`;
})();

// Sample for the {{orderTimeline}} variable — the visual status tracker.
// Demoed at the "shipped" step (3 of 4 lit) so the preview shows it lit.
const SAMPLE_ORDER_TIMELINE = (() => {
  const steps = [
    { label: 'Placed', icon: '🛒' },
    { label: 'Packed', icon: '📦' },
    { label: 'On the Way', icon: '🚚' },
    { label: 'Delivered', icon: '🎉' },
  ];
  const current = 2; // shipped
  const cells = steps
    .map((s, i) => {
      const done = i <= current;
      const bg = done ? '#1f9d55' : '#e5e7eb';
      const label = done ? '#1f9d55' : '#9aa0a6';
      return `<td align="center" valign="top" style="width:25%;padding:0 2px;">
        <div style="width:38px;height:38px;line-height:38px;border-radius:50%;margin:0 auto 8px;background:${bg};text-align:center;font-size:18px;">${s.icon}</div>
        <div style="font-family:'Poppins',sans-serif;font-size:11px;font-weight:600;color:${label};">${s.label}</div>
      </td>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;"><tr>${cells}</tr></table>`;
})();

// Build merge vars for the preview so the operator sees a representative
// render — company logo / name / store URL from the active tenant, plus
// realistic dummy order data for the {{orderItems}} table.
function previewMergeVars(company, topProductsHtml) {
  const name = company?.name || 'Your company';
  const logoUrl = company?.logoUrl ? resolveAssetUrl(company.logoUrl) : '';
  const header = logoUrl
    ? `<img src="${logoUrl}" alt="${escapeHtml(name)}" style="max-height:56px;width:auto;display:inline-block" />`
    : `<div style="font-size:22px;font-weight:800;letter-spacing:.02em;color:#0f172a">${escapeHtml(name)}</div>`;
  const sampleItem = (label, qty, price) => `
    <tr>
      <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;width:64px">
        <div style="width:56px;height:56px;border-radius:8px;background:#e2e8f0;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:10px">img</div>
      </td>
      <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0">
        <div style="font-size:14px;font-weight:600;color:#0f172a">${label}</div>
        <div style="font-size:11px;color:#94a3b8;margin-top:2px">SKU-SAMPLE</div>
      </td>
      <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;color:#475569">×${qty}</td>
      <td style="padding:12px 8px;border-bottom:1px solid #e2e8f0;text-align:right;font-size:14px;font-weight:600;color:#0f172a">৳ ${price.toLocaleString('en-IN')}</td>
    </tr>`;
  const items = `<table cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:16px 0">
    <thead>
      <tr>
        <th colspan="2" style="padding:8px;text-align:left;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Item</th>
        <th style="padding:8px;text-align:center;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Qty</th>
        <th style="padding:8px;text-align:right;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#64748b;border-bottom:1px solid #e2e8f0">Price</th>
      </tr>
    </thead>
    <tbody>
      ${sampleItem('Sample Product A', 2, 750)}
      ${sampleItem('Sample Product B', 1, 1450)}
      <tr>
        <td colspan="3" style="padding:12px 8px;text-align:right;color:#475569;font-size:13px">Subtotal</td>
        <td style="padding:12px 8px;text-align:right;font-weight:600;color:#0f172a;font-size:13px">৳ 2,950</td>
      </tr>
      <tr>
        <td colspan="3" style="padding:6px 8px;text-align:right;color:#475569;font-size:13px">Shipping</td>
        <td style="padding:6px 8px;text-align:right;font-weight:600;color:#0f172a;font-size:13px">৳ 60</td>
      </tr>
      <tr>
        <td colspan="3" style="padding:12px 8px;text-align:right;color:#0f172a;font-size:15px;font-weight:700;border-top:2px solid #0f172a">Total</td>
        <td style="padding:12px 8px;text-align:right;font-weight:700;color:#0f172a;font-size:15px;border-top:2px solid #0f172a">৳ 3,010</td>
      </tr>
    </tbody>
  </table>`;
  return {
    companyName: name,
    companyLogo: logoUrl,
    companyHeader: header,
    companyStoreUrl: company?.wooUrl || '#',
    companyEmail: company?.emailFromAddress || '',
    companyFromName: company?.emailFromName || name,
    currentYear: new Date().getFullYear(),
    customerFirstName: 'Sample',
    customerLastName: 'Customer',
    customerName: 'Sample Customer',
    customerPhone: '01XXX-XXXXXX',
    customerEmail: 'customer@example.com',
    orderNumber: '12345',
    orderId: '12345',
    orderTotal: '৳ 3,010',
    orderTotalRaw: '3010',
    orderSubtotal: '৳ 2,950',
    orderShipping: '৳ 60',
    orderStatus: 'shipped',
    orderStatusSchema: 'https://schema.org/OrderStatus/OrderInTransit',
    orderDate: new Date().toLocaleDateString(),
    orderDateIso: new Date().toISOString().slice(0, 10),
    // Visual order-status tracker (demo: "shipped" = 3 of 4 lit).
    orderTimeline: SAMPLE_ORDER_TIMELINE,
    // Structured-data <script> blocks — invisible in the preview, read
    // by Gmail. Blanked here so the {{...}} placeholders don't show.
    orderSchema: '',
    promoSchema: '',
    orderItems: items,
    shippingName: 'Sample Customer',
    shippingAddress: 'House 1, Road 2, Dhaka 1212',
    trackingLink: 'https://your-store.example/track/DB123456SAMPLE',
    // Dynamic brand details (work for any tenant on a real send).
    storeName: name,
    storeUrl: company?.wooUrl || 'https://your-store.example',
    storePhone: company?.storefrontContactPhone || '+8801XXXXXXXXX',
    storeAddress:
      company?.storefrontContactAddress || 'House 1, Road 2, Dhaka 1212',
    storeEmail: company?.storefrontContactEmail || 'support@example.com',
    socialFacebook: company?.storefrontSocial?.facebook || '#',
    socialInstagram: company?.storefrontSocial?.instagram || '#',
    socialYoutube: company?.storefrontSocial?.youtube || '#',
    socialTiktok: company?.storefrontSocial?.tiktok || '#',
    socialLinkedin: company?.storefrontSocial?.linkedin || '#',
    whatsappUrl: company?.storefrontSocial?.whatsapp || '#',
    // Real best-sellers (with portal product images) when available;
    // falls back to the static sample row before they load.
    topProducts: topProductsHtml || SAMPLE_TOP_PRODUCTS_HTML,
    childName: 'Sample',
    childGender: '',
    childDob: '',
    eventName: 'Sample Event',
    eventDate: new Date().toISOString().slice(0, 10),
  };
}

function renderPreview(body, company, topProductsHtml) {
  const vars = previewMergeVars(company, topProductsHtml);
  return String(body || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (m, key) =>
    key in vars ? String(vars[key]) : m,
  );
}
import { useToast } from '../components/Toast.jsx';
import { useDialog } from '../components/Dialog.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

// Sent Log leads: "what went out just now" is what this page gets opened
// for day to day, templates are edited far less often.
const TABS = [
  { id: 'log', label: 'Sent Log', icon: Mail },
  { id: 'templates', label: 'Templates', icon: FileText },
  { id: 'compose', label: 'Compose', icon: Send },
  { id: 'blacklist', label: 'Blacklist', icon: Ban },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

export default function Email() {
  const { user } = useAuth();
  const isOwner = ['master', 'owner', 'manager'].includes(user?.role);
  // `?tab=settings` deep-links a tab (the automation builder links to the
  // sender emails from its "Send from" picker).
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() =>
    TABS.some((t) => t.id === searchParams.get('tab')) ? searchParams.get('tab') : 'log',
  );
  const [settings, setSettings] = useState(null);

  const reloadSettings = async () => {
    try {
      const s = await fetchEmailSettings();
      setSettings(s);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    reloadSettings();
  }, []);

  return (
    <>
      <TopBar
        title="Email"
        subtitle={
          settings?.emailEnabled
            ? `Email is ON · sending from ${settings.emailFromAddress || settings.smtpUser || '—'}`
            : 'Email is OFF — turn it on in Settings before sending'
        }
        right={
          settings && !settings.emailEnabled && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 ring-1 ring-amber-500/20 dark:text-amber-300">
              <Power size={12} /> Disabled
            </span>
          )
        }
      />

      <div className="mb-4 flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white/60 p-1 backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition',
                tab === t.id
                  ? 'bg-gradient-to-r from-emerald-500/15 to-teal-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60',
              )}
            >
              <Icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'templates' && <TemplatesTab />}
      {tab === 'compose' && <ComposeTab settings={settings} />}
      {tab === 'log' && <LogTab />}
      {tab === 'blacklist' && <BlacklistTab canEdit={isOwner} />}
      {tab === 'settings' && (
        <SettingsTab
          settings={settings}
          onChanged={reloadSettings}
          canEdit={isOwner}
        />
      )}
    </>
  );
}

// ─── Templates ─────────────────────────────────────────────────────────────
function TemplatesTab() {
  const toast = useToast();
  const dialog = useDialog();
  const { company } = useAuth();
  const [items, setItems] = useState(null);
  const [kinds, setKinds] = useState([]);
  const [editing, setEditing] = useState(null); // null | 'new' | template
  const [seeding, setSeeding] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [testingTemplate, setTestingTemplate] = useState(null);
  // Read-only preview of a template's subject + body. Distinct from
  // `editing` (the full editor) — operators wanted a quick way to
  // peek at the rendered HTML without unlocking it for edits.
  const [previewing, setPreviewing] = useState(null);
  // Toolbar state — both client-side. The template list is small
  // enough (10-100 rows per tenant) that filtering in JS is faster
  // than a roundtrip per keystroke.
  const [kindFilter, setKindFilter] = useState('all');
  const [query, setQuery] = useState('');

  const reload = async () => {
    try {
      // This page is the Email Templates page — only email-channel
      // templates show here. WhatsApp / Facebook templates are managed
      // from the visual automation builder's action drawer.
      const r = await fetchEmailTemplates({ channel: 'email' });
      setItems(r.items || []);
      setKinds(r.kinds || []);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onGenerateDefaults = async () => {
    setSeeding(true);
    try {
      const r = await generateDefaultEmailTemplates();
      toast.success(
        r.created > 0
          ? `Created ${r.created} template${r.created === 1 ? '' : 's'} · skipped ${r.skipped} already present`
          : `Already up to date · ${r.skipped} templates exist`,
      );
      await reload();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDelete = async (t) => {
    const ok = await dialog.confirm({
      title: `Delete "${t.name}"?`,
      message: 'This permanently removes the template.',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await deleteEmailTemplate(t.id);
      toast.success('Deleted');
      reload();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const toggleSelect = (id) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // "Select all" on the header toggles the entire visible page only. Avoids
  // surprising the operator with selections they can't see.
  const toggleSelectAllVisible = (pageRows) => {
    setSelected((s) => {
      const next = new Set(s);
      const allSelected = pageRows.every((r) => next.has(r.id));
      if (allSelected) pageRows.forEach((r) => next.delete(r.id));
      else pageRows.forEach((r) => next.add(r.id));
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  const bulkSetActive = async (active) => {
    if (selected.size === 0) return;
    setBulkBusy(true);
    const ids = Array.from(selected);
    try {
      // Optimistic update first so the table reflects the change immediately.
      setItems((prev) =>
        prev.map((x) => (selected.has(x.id) ? { ...x, isActive: active } : x)),
      );
      await Promise.all(
        ids.map((id) => updateEmailTemplate(id, { isActive: active })),
      );
      toast.success(
        active
          ? `Enabled ${ids.length} template${ids.length === 1 ? '' : 's'}`
          : `Disabled ${ids.length} template${ids.length === 1 ? '' : 's'} — they won't be sent`,
      );
      clearSelection();
      reload();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
      reload();
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkDelete = async () => {
    if (selected.size === 0) return;
    const ok = await dialog.confirm({
      title: `Delete ${selected.size} template${selected.size === 1 ? '' : 's'}?`,
      message: 'This permanently removes the selected templates. Cannot be undone.',
      variant: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    setBulkBusy(true);
    const ids = Array.from(selected);
    try {
      await Promise.all(ids.map((id) => deleteEmailTemplate(id)));
      toast.success(`Deleted ${ids.length} template${ids.length === 1 ? '' : 's'}`);
      clearSelection();
      reload();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
      reload();
    } finally {
      setBulkBusy(false);
    }
  };

  const onToggleActive = async (t) => {
    // Flip isActive in place — optimistic update for snappy UI, then reload
    // to pick up server-side normalisations (timestamp, etc.).
    setItems((prev) =>
      prev.map((x) => (x.id === t.id ? { ...x, isActive: !x.isActive } : x)),
    );
    try {
      await updateEmailTemplate(t.id, { isActive: !t.isActive });
      toast.success(
        !t.isActive
          ? 'Template enabled — it can now be sent'
          : 'Template disabled — it will not be sent anywhere',
      );
      reload();
    } catch (e) {
      // Roll back if the request failed.
      setItems((prev) =>
        prev.map((x) => (x.id === t.id ? { ...x, isActive: t.isActive } : x)),
      );
      toast.error(e.response?.data?.error || e.message);
    }
  };

  const onToggleAutoTrigger = async (t) => {
    // Same optimistic-update pattern as onToggleActive. Only meaningful for
    // system-trigger kinds; non-system kinds expose no row toggle so the
    // backend would still accept the write — guarding here is belt-and-braces.
    if (!SYSTEM_TRIGGER_KINDS.has(t.kind)) return;
    const next = !t.autoTrigger;
    setItems((prev) =>
      prev.map((x) => (x.id === t.id ? { ...x, autoTrigger: next } : x)),
    );
    try {
      await updateEmailTemplate(t.id, { autoTrigger: next });
      toast.success(
        next
          ? `Auto-trigger ON — sends on every ${t.kind} event`
          : 'Auto-trigger OFF — system event will skip this template',
      );
      reload();
    } catch (e) {
      setItems((prev) =>
        prev.map((x) =>
          x.id === t.id ? { ...x, autoTrigger: t.autoTrigger } : x,
        ),
      );
      toast.error(e.response?.data?.error || e.message);
    }
  };

  // Apply filters BEFORE pagination so the page count matches the
  // filtered view (operator pagination doesn't jump over hidden rows).
  // Search is case-insensitive and spans name, subject, kind, and a
  // slice of body so a search like "shipped" matches a template whose
  // body mentions delivery even if the name is generic.
  // Computed before the loading early-return so the useEffect below
  // sees the same hooks count on every render (React's hooks order
  // contract — moving the effect past the conditional return would
  // break that on the first load when items is still null).
  const q = query.trim().toLowerCase();
  const filteredItems = (items || []).filter((t) => {
    if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
    if (q) {
      const hay = `${t.name || ''} ${t.subject || ''} ${t.kind || ''} ${t.body || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  // Reset page to 1 when a filter narrows so we don't strand the
  // operator on an empty later page. Guarded so it doesn't loop when
  // the count happens to land back on `page`.
  useEffect(() => {
    if (page > 1 && filteredItems.length <= (page - 1) * 20) setPage(1);
  }, [filteredItems.length, page]);

  if (!items) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} height="h-14" />
        ))}
      </div>
    );
  }

  // Client-side pagination via the shared Pagination helper (20/page).
  const { pageRows: pagedItems, totalPages } = paginate(filteredItems, page);
  // Lookup map for showing the friendly kind label on each row.
  const kindLabelOf = (slug) =>
    kinds.find((k) => k.slug === slug)?.label || slug;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* Search input — matches against name, subject, kind, and a
            slice of the body. The relative wrapper lets us drop the
            magnifier icon inside without bumping the input height. */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, subject, body…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        {/* Kind filter dropdown — reads from the per-tenant kinds
            catalog so renamed labels show here too. "All" is the
            unfiltered default. */}
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="all">All kinds</option>
          {kinds.map((k) => (
            <option key={k.id || k.slug} value={k.slug}>
              {k.label}
            </option>
          ))}
        </select>
        {(kindFilter !== 'all' || query) && (
          <button
            onClick={() => {
              setKindFilter('all');
              setQuery('');
            }}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <X size={12} /> Clear
          </button>
        )}
        <span className="ml-auto text-[11px] text-slate-500">
          {filteredItems.length} of {items.length}
        </span>
        <button
          onClick={() => setImportOpen(true)}
          title="Import templates from a CSV or JSON file — one or many at a time"
          className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:border-violet-700/60 dark:bg-violet-950/30 dark:text-violet-300 dark:hover:bg-violet-950/50"
        >
          <Upload size={13} />
          Import
        </button>
        <button
          onClick={onGenerateDefaults}
          disabled={seeding}
          title="Create one starter template per kind / channel that you don't already have"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <FileText size={13} />
          {seeding ? 'Generating…' : 'Generate default templates'}
        </button>
        <button
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-3 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/30"
        >
          <Plus size={13} />
          New template
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <FileText size={28} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No templates yet
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Create one to use in compose, campaigns, or the auto-trigger flows.
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-8 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <Search size={24} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No templates match the current filters
          </div>
          <button
            onClick={() => {
              setKindFilter('all');
              setQuery('');
            }}
            className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <X size={12} /> Clear filters
          </button>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          {/* Bulk action bar — appears whenever 1+ rows are selected */}
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 bg-emerald-50/50 px-4 py-2.5 text-xs dark:border-slate-800/70 dark:bg-emerald-950/20">
              <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                {selected.size} selected
                <button
                  onClick={clearSelection}
                  className="ml-2 text-[11px] font-normal text-slate-500 underline-offset-2 hover:underline"
                >
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => bulkSetActive(true)}
                  disabled={bulkBusy}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-700/50 dark:bg-slate-900 dark:text-emerald-300"
                >
                  <Power size={12} /> Enable
                </button>
                <button
                  onClick={() => bulkSetActive(false)}
                  disabled={bulkBusy}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Power size={12} /> Disable
                </button>
                <button
                  onClick={bulkDelete}
                  disabled={bulkBusy}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
                >
                  <Trash2 size={12} /> Delete
                </button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={
                        pagedItems.length > 0 &&
                        pagedItems.every((r) => selected.has(r.id))
                      }
                      onChange={() => toggleSelectAllVisible(pagedItems)}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-500"
                    />
                  </th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Kind</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Status</th>
                  <th
                    className="px-4 py-3 text-center"
                    title="Auto-trigger — when on, system events automatically send this template"
                  >
                    Auto
                  </th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedItems.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setEditing(t)}
                    className={clsx(
                      'cursor-pointer border-b border-slate-100/60 transition last:border-0 dark:border-slate-800/40',
                      selected.has(t.id)
                        ? 'bg-emerald-50/40 hover:bg-emerald-50/60 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/30'
                        : 'hover:bg-slate-50/40 dark:hover:bg-slate-800/30',
                    )}
                  >
                    <td
                      className="px-4 py-3"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${t.name}`}
                        checked={selected.has(t.id)}
                        onChange={() => toggleSelect(t.id)}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-500"
                      />
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {t.name}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-block rounded-md bg-slate-500/10 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-300">
                          {t.kind}
                        </span>
                        {t.autoTrigger && SYSTEM_TRIGGER_KINDS.has(t.kind) && (
                          <span
                            title={`Auto-fires on every ${t.kind} event. Active = ${t.isActive ? 'yes' : 'no'}.`}
                            className={clsx(
                              'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1',
                              t.isActive
                                ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300',
                            )}
                          >
                            <Zap size={9} className={t.isActive ? '' : 'opacity-60'} />
                            Auto
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      <div className="max-w-[260px] truncate">{t.subject}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={clsx(
                          'inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                          t.isActive
                            ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                            : 'bg-slate-500/15 text-slate-600 ring-slate-500/30 dark:text-slate-400',
                        )}
                      >
                        {t.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td
                      className="px-4 py-3 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <AutoTriggerToggle
                        template={t}
                        onToggle={() => onToggleAutoTrigger(t)}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(t.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => onToggleActive(t)}
                          title={
                            t.isActive
                              ? 'Disable — this template will not be sent anywhere'
                              : 'Enable — allow this template to be sent'
                          }
                          className={clsx(
                            'inline-flex h-8 w-8 items-center justify-center rounded-lg',
                            t.isActive
                              ? 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                              : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800',
                          )}
                        >
                          <Power size={13} />
                        </button>
                        <button
                          onClick={() => setTestingTemplate(t)}
                          title="Send a test email of this template"
                          disabled={!t.isActive}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-sky-600 hover:bg-sky-50 disabled:opacity-30 dark:hover:bg-sky-950/30"
                        >
                          <Send size={13} />
                        </button>
                        <button
                          onClick={() => setPreviewing(t)}
                          title="Preview rendered template"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950/30"
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          onClick={() => setEditing(t)}
                          title="Edit"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => onDelete(t)}
                          title="Delete"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={Math.min(page, totalPages)}
            totalPages={totalPages}
            totalCount={items.length}
            label="templates"
            onChange={setPage}
            className="px-4 pb-3"
          />
        </div>
      )}

      {editing && (
        <TemplateEditor
          template={editing === 'new' ? null : editing}
          kinds={kinds}
          onClose={() => setEditing(null)}
          onKindsChanged={async () => {
            try {
              const r = await fetchEmailTemplateKinds();
              setKinds(r.items || []);
            } catch (e) {
              toast.error(e.response?.data?.error || e.message);
            }
          }}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
          onTestSend={(t) => setTestingTemplate(t)}
        />
      )}

      {testingTemplate && (
        <TestSendModal
          template={testingTemplate}
          onClose={() => setTestingTemplate(null)}
        />
      )}

      {previewing && (
        <TemplatePreviewModal
          template={previewing}
          company={company}
          onClose={() => setPreviewing(null)}
          onEdit={() => {
            setEditing(previewing);
            setPreviewing(null);
          }}
        />
      )}

      {importOpen && (
        <ImportTemplatesModal
          onClose={() => setImportOpen(false)}
          onImported={async () => {
            setImportOpen(false);
            await reload();
          }}
        />
      )}
    </>
  );
}

// Bulk import — operator drops a CSV or JSON file and we POST it to
// the backend, which parses + validates row-by-row and returns a
// summary { createdCount, errorCount, errors[] }. The modal stays
// open after import so the operator can review the per-row errors
// and fix the source file before retrying.
function ImportTemplatesModal({ onClose, onImported }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // server response

  const pick = (f) => {
    if (!f) return;
    const name = (f.name || '').toLowerCase();
    if (!name.endsWith('.csv') && !name.endsWith('.json')) {
      toast.error('Only .csv or .json files are supported');
      return;
    }
    setFile(f);
    setResult(null);
  };

  const downloadSample = async (format) => {
    try {
      const blob = await downloadEmailImportTemplate(format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `email-templates-example.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const out = await importEmailTemplates(file);
      setResult(out);
      if (out.createdCount > 0) {
        toast.success(
          out.errorCount > 0
            ? `Imported ${out.createdCount} · ${out.errorCount} failed — see details below`
            : `Imported ${out.createdCount} template${out.createdCount === 1 ? '' : 's'}`,
        );
      } else {
        toast.error(`Import failed — ${out.errorCount} row error${out.errorCount === 1 ? '' : 's'}`);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="rounded-full bg-violet-500/10 p-2 text-violet-500">
              <Upload size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Import email templates
              </h3>
              <p className="text-xs text-slate-500">
                Upload a CSV or JSON file to add one or many templates at once.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          {/* Sample download — both formats accept the same columns */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 dark:border-slate-700 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <strong>New here?</strong> Grab a starter file with the exact
                columns we expect — edit it, then upload below.
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={() => downloadSample('csv')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileSpreadsheet size={11} className="text-emerald-500" />
                  CSV
                </button>
                <button
                  onClick={() => downloadSample('json')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <FileJson size={11} className="text-amber-500" />
                  JSON
                </button>
              </div>
            </div>
          </div>

          {/* Drop zone */}
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setDragOver(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pick(e.dataTransfer?.files?.[0]);
            }}
            className={clsx(
              'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition',
              dragOver
                ? 'border-violet-400 bg-violet-50/60 dark:border-violet-500/60 dark:bg-violet-950/30'
                : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900/40',
            )}
          >
            <Upload
              size={22}
              className={
                dragOver
                  ? 'text-violet-500'
                  : 'text-slate-400'
              }
            />
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Drop a CSV or JSON file here, or{' '}
              <label className="cursor-pointer font-semibold text-violet-600 hover:underline dark:text-violet-400">
                browse
                <input
                  type="file"
                  accept=".csv,.json,application/json,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    pick(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </p>
            {file && (
              <p className="mt-1 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                Selected: {file.name}
              </p>
            )}
          </div>

          {/* Per-row results */}
          {result && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-500/30 dark:text-emerald-300">
                  Imported: {result.createdCount}
                </span>
                {result.errorCount > 0 && (
                  <span className="rounded-md bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300">
                    Failed: {result.errorCount}
                  </span>
                )}
                <span className="text-slate-500">
                  Total rows: {result.total}
                </span>
              </div>
              {result.errors?.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-md border border-rose-200 bg-rose-50/40 p-2 text-[11px] dark:border-rose-700/60 dark:bg-rose-950/20">
                  <table className="w-full">
                    <thead>
                      <tr className="text-left font-semibold text-rose-700 dark:text-rose-300">
                        <th className="px-1">Row</th>
                        <th className="px-1">Name</th>
                        <th className="px-1">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.errors.map((e, i) => (
                        <tr
                          key={i}
                          className="border-t border-rose-200/60 dark:border-rose-700/40"
                        >
                          <td className="px-1 py-0.5 tabular-nums text-slate-500">
                            {e.row}
                          </td>
                          <td className="px-1 py-0.5 text-slate-700 dark:text-slate-200">
                            {e.name || '—'}
                          </td>
                          <td className="px-1 py-0.5 text-rose-700 dark:text-rose-300">
                            {e.error}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Column legend — easier than making the operator open the
              sample file just to see the field names. */}
          <details className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
            <summary className="cursor-pointer select-none font-semibold text-slate-700 dark:text-slate-200">
              Column reference
            </summary>
            <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><strong>name</strong> — display name (required)</li>
              <li><strong>kind</strong> — kind slug (e.g. <code>custom</code>, <code>order_placed</code>). Defaults to <code>custom</code>.</li>
              <li><strong>channel</strong> — <code>email</code>, <code>whatsapp</code>, or <code>facebook</code>. Defaults to <code>email</code>.</li>
              <li><strong>subject</strong> — required for email channel</li>
              <li><strong>body</strong> — HTML for email, plain text for others (required)</li>
              <li><strong>isActive</strong> — <code>true</code> / <code>false</code>. Defaults to <code>true</code>.</li>
              <li><strong>autoTrigger</strong> — <code>true</code> / <code>false</code>. Defaults to <code>false</code>.</li>
            </ul>
          </details>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          {result && result.createdCount > 0 ? (
            <button
              type="button"
              onClick={onImported}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
            >
              Done — refresh list
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={!file || busy}
                className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-violet-500 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
              >
                {busy ? <Spinner size={12} /> : <Upload size={12} />}
                {busy ? 'Importing…' : 'Import'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Read-only preview of a template — shows the subject and the
// rendered HTML body in an isolated iframe so the template's own
// styles don't bleed into the app shell (and vice versa).
function TemplatePreviewModal({ template, company, onClose, onEdit }) {
  // Match the editor's side preview exactly: substitute merge variables
  // (company branding, sample order, live top-sellers) and render the
  // resulting full HTML in an isolated iframe.
  const [topProductsHtml, setTopProductsHtml] = useState('');
  useEffect(() => {
    let alive = true;
    fetchTopProductsPreview()
      .then((d) => alive && setTopProductsHtml(d?.html || ''))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const previewHtml = useMemo(
    () => renderPreview(template.body, company, topProductsHtml),
    [template.body, company, topProductsHtml],
  );
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-violet-500/30 dark:text-violet-300">
                <Eye size={11} /> Preview
              </span>
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {template.name}
              </h3>
            </div>
            <p className="mt-1 truncate text-xs text-slate-500">
              <span className="font-semibold">Subject:</span> {template.subject || '—'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close preview"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-[300px] flex-1 overflow-hidden bg-slate-50 p-3 dark:bg-slate-950">
          <iframe
            title={`Preview: ${template.name}`}
            srcDoc={previewHtml || '<p style="color:#94a3b8;font-family:sans-serif;padding:16px">(empty body)</p>'}
            sandbox="allow-same-origin"
            className="h-[60vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
          />
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
            >
              <Pencil size={12} /> Edit
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Small modal that asks for a recipient email then fires the test send.
function TestSendModal({ template, onClose }) {
  const toast = useToast();
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [markup, setMarkup] = useState(null);
  const send = async (e) => {
    e.preventDefault();
    if (!/.+@.+\..+/.test(to.trim())) {
      toast.error('Please enter a valid email address');
      return;
    }
    setBusy(true);
    try {
      await testSendEmailTemplate(template.id, to.trim());
      toast.success(`Test email sent to ${to.trim()}`);
      onClose();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(false);
    }
  };

  // Validate the email's Gmail structured data right here in the portal.
  const checkMarkup = async () => {
    setChecking(true);
    setMarkup(null);
    try {
      const res = await validateEmailMarkup(template.body, template.subject);
      setMarkup(res);
    } catch (e) {
      toast.error(e.response?.data?.error || 'Validation failed.');
    } finally {
      setChecking(false);
    }
  };

  // Fallback: copy the rendered HTML + open Google's Rich Results test
  // (it has no URL param to prefill, so we copy and let the user paste).
  const openGoogleValidator = async () => {
    try {
      if (markup?.html) await navigator.clipboard.writeText(markup.html);
      toast.success('Rendered HTML copied — paste it into the “Code” tab.');
    } catch {
      /* clipboard may be blocked — still open the tool */
    }
    window.open('https://search.google.com/test/rich-results', '_blank', 'noopener');
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <form
        onSubmit={send}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Send test email
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        </div>
        <p className="mb-3 text-xs text-slate-500">
          Sends a rendered copy of <strong>{template.name}</strong> to the
          address below. Sample customer / order data is merged in so the
          email looks like a real send.
        </p>
        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Recipient
        </label>
        <input
          type="email"
          required
          autoFocus
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="you@example.com"
          className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
        />

        {/* Gmail structured-data check */}
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Gmail rich cards (order / promo)
            </span>
            <button
              type="button"
              onClick={checkMarkup}
              disabled={checking}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
            >
              {checking ? <Spinner size={11} /> : null} Check markup
            </button>
          </div>

          {markup && (
            <div className="mt-3 space-y-2">
              {markup.found === 0 ? (
                <p className="text-[11px] text-amber-600">
                  No structured data found. Add{' '}
                  <code className="rounded bg-amber-100 px-1 dark:bg-amber-950/40">
                    {'{{orderSchema}}'}
                  </code>{' '}
                  (and/or{' '}
                  <code className="rounded bg-amber-100 px-1 dark:bg-amber-950/40">
                    {'{{promoSchema}}'}
                  </code>
                  ) inside <code>&lt;head&gt;</code> to enable Gmail&apos;s cards.
                </p>
              ) : (
                <>
                  <p
                    className={`text-[11px] font-semibold ${
                      markup.ok ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {markup.ok
                      ? `✓ ${markup.found} markup block(s) valid`
                      : 'Some markup needs attention:'}
                  </p>
                  <ul className="space-y-1">
                    {markup.blocks.map((b, i) => (
                      <li key={i} className="text-[11px]">
                        <span
                          className={
                            b.valid ? 'text-emerald-600' : 'text-rose-600'
                          }
                        >
                          {b.valid ? '✓' : '✗'}
                        </span>{' '}
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {b.types.join(', ')}
                        </span>
                        {b.issues.length > 0 && (
                          <span className="text-rose-500">
                            {' '}
                            — {b.issues.join('; ')}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <button
                type="button"
                onClick={openGoogleValidator}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 hover:underline"
              >
                <ExternalLink size={11} /> Open Google&apos;s validator (copies HTML)
              </button>
            </div>
          )}
          {!markup && !checking && (
            <p className="mt-2 text-[10px] text-slate-400">
              Renders this template with sample data and checks the embedded
              schema.org JSON-LD that powers Gmail&apos;s order / promo cards.
            </p>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
          >
            {busy ? <Spinner size={12} /> : <Send size={12} />}
            {busy ? 'Sending…' : 'Send test'}
          </button>
        </div>
      </form>
    </div>
  );
}

function TemplateEditor({
  template,
  kinds,
  onClose,
  onSaved,
  onTestSend,
  onKindsChanged,
}) {
  const editing = !!template?.id;
  const toast = useToast();
  const { company } = useAuth();
  const [form, setForm] = useState({
    name: template?.name || '',
    kind: template?.kind || 'custom',
    subject: template?.subject || '',
    body: template?.body || '',
    isActive: template?.isActive !== false,
    autoTrigger: template?.autoTrigger === true,
  });
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  // Live {{topProducts}} HTML (real best-sellers w/ portal images) for
  // the preview. Empty until fetched → preview falls back to the sample.
  const [topProductsHtml, setTopProductsHtml] = useState('');
  useEffect(() => {
    let alive = true;
    fetchTopProductsPreview()
      .then((d) => alive && setTopProductsHtml(d?.html || ''))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const previewHtml = useMemo(
    () => renderPreview(form.body, company, topProductsHtml),
    [form.body, company, topProductsHtml],
  );

  const save = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.subject.trim() || !form.body.trim()) {
      toast.error('Name, subject, and body are required');
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await updateEmailTemplate(template.id, form);
        toast.success('Template updated');
      } else {
        await createEmailTemplate(form);
        toast.success('Template created');
      }
      onSaved?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={save}
        className="relative ml-auto flex h-full w-full max-w-3xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200/70 bg-white/80 px-5 py-4 backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80">
          <div>
            <div className="text-lg font-bold text-slate-900 dark:text-white">
              {editing ? `Edit "${template.name}"` : 'New email template'}
            </div>
            <div className="text-xs text-slate-500">
              Use <code className="rounded bg-slate-100 px-1 dark:bg-slate-800">{'{{customerName}}'}</code>,
              <code className="ml-1 rounded bg-slate-100 px-1 dark:bg-slate-800">{'{{orderNumber}}'}</code>,
              etc. — variables are substituted at send time.
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Template name" required>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Order Shipped Notification"
              />
            </Field>
            <Field label="Kind">
              <KindPicker
                value={form.kind}
                kinds={kinds}
                onChange={(slug) => setForm((f) => ({ ...f, kind: slug }))}
                onKindsChanged={onKindsChanged}
              />
            </Field>
          </div>

          <Field label="Subject" required>
            <Input
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
              placeholder="e.g. Your order #{{orderNumber}} is on the way!"
            />
          </Field>

          <VariableReference defaultOpen={!form.body?.trim()} />
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              HTML body <span className="text-rose-500">*</span>
            </label>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
            >
              {showPreview ? 'Hide preview' : 'Show preview'}
            </button>
          </div>
          <textarea
            value={form.body}
            onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            rows={14}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            placeholder="<p>Hi {{customerName}},</p><p>Your order is on its way…</p>"
          />
          {showPreview && (
            // Preview renders the body in an isolated iframe so full HTML
            // documents (with their own <html>/<head>/inline CSS) render
            // exactly as the recipient will see them. Merge vars are filled
            // with the active company's branding + dummy order data.
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 border-b border-slate-100">
                <span>Preview · merged with company branding</span>
                {!company?.logoUrl && (
                  <span className="font-normal normal-case text-amber-600">
                    Tip: upload a company logo to see it here
                  </span>
                )}
              </div>
              <iframe
                title="Template preview"
                srcDoc={previewHtml}
                sandbox="allow-same-origin"
                className="w-full border-0"
                style={{ minHeight: '520px', background: '#ffffff' }}
              />
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-900/40">
            <label className="flex items-start gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) =>
                  setForm((f) => ({ ...f, isActive: e.target.checked }))
                }
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span>
                <span className="block font-semibold text-slate-800 dark:text-slate-200">
                  Template is active
                </span>
                <span className="block text-[11px] font-normal text-slate-500">
                  Inactive templates are skipped by both Automations and the
                  system-email dispatcher.
                </span>
              </span>
            </label>

            <label
              className={clsx(
                'flex items-start gap-2 text-xs font-medium',
                SYSTEM_TRIGGER_KINDS.has(form.kind)
                  ? 'text-slate-600 dark:text-slate-300'
                  : 'text-slate-400',
              )}
            >
              <input
                type="checkbox"
                checked={form.autoTrigger}
                disabled={!SYSTEM_TRIGGER_KINDS.has(form.kind)}
                onChange={(e) =>
                  setForm((f) => ({ ...f, autoTrigger: e.target.checked }))
                }
                className="mt-0.5 h-4 w-4 accent-emerald-500 disabled:opacity-50"
              />
              <span>
                <span className="block font-semibold text-slate-800 dark:text-slate-200">
                  Auto-trigger this template
                </span>
                <span className="block text-[11px] font-normal text-slate-500">
                  {SYSTEM_TRIGGER_KINDS.has(form.kind) ? (
                    <>
                      Sends automatically when the{' '}
                      <code className="rounded bg-slate-200/60 px-1 font-mono text-[10px] text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                        {form.kind}
                      </code>{' '}
                      event fires — no Automation rule needed. Separate from
                      the Automations engine; both can fire independently.
                    </>
                  ) : (
                    <>
                      Only kinds tied to a system event (order_placed,
                      order_completed, user_invited, etc.) support
                      auto-triggering. Change the kind above to enable.
                    </>
                  )}
                </span>
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/70 px-5 py-3 dark:border-slate-800/70">
          {editing && (
            <button
              type="button"
              onClick={() => onTestSend?.(template)}
              className="mr-auto inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-700 hover:bg-sky-100 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300"
              title="Send a test of this template to a chosen address"
            >
              <Send size={14} /> Send test email
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy ? <Spinner size={14} /> : <Save size={14} />}
            {editing ? 'Save changes' : 'Create template'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Compose ───────────────────────────────────────────────────────────────
function ComposeTab({ settings }) {
  const toast = useToast();
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState({
    to: '',
    cc: '',
    bcc: '',
    templateId: '',
    subject: '',
    body: '',
  });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Compose tab is for email sending — only show email templates.
    fetchEmailTemplates({ channel: 'email' })
      .then((r) => setTemplates((r.items || []).filter((t) => t.isActive)))
      .catch(() => {});
  }, []);

  const onTemplate = (id) => {
    const t = templates.find((x) => x.id === id);
    if (!t) {
      setForm((f) => ({ ...f, templateId: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      templateId: id,
      subject: t.subject,
      body: t.body,
    }));
  };

  const send = async (e) => {
    e.preventDefault();
    const recipients = form.to
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (recipients.length === 0) {
      toast.error('Add at least one recipient');
      return;
    }
    if (!form.subject.trim() || !form.body.trim()) {
      toast.error('Subject and body are required');
      return;
    }
    setBusy(true);
    try {
      await sendEmailManual({
        to: recipients,
        cc: form.cc.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean),
        bcc: form.bcc.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean),
        subject: form.subject,
        body: form.body,
        templateId: form.templateId || undefined,
      });
      toast.success(`Sent to ${recipients.length} recipient(s)`);
      setForm((f) => ({ ...f, to: '', cc: '', bcc: '' }));
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!settings?.emailEnabled) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 dark:border-amber-800 dark:bg-amber-950/40">
        <div className="flex items-start gap-3">
          <AlertTriangle size={18} className="mt-0.5 text-amber-600 dark:text-amber-400" />
          <div>
            <div className="font-semibold text-amber-800 dark:text-amber-200">
              Email is currently disabled
            </div>
            <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
              Open the <strong>Settings</strong> tab to configure SMTP and turn email on.
              Once enabled, you can compose and send messages from here.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={send} className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Use template (optional)">
          <select
            value={form.templateId}
            onChange={(e) => onTemplate(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="">— blank —</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.kind})
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="space-y-3">
        <Field label="To" required hint="Separate multiple addresses with commas, semicolons or newlines">
          <textarea
            rows={2}
            value={form.to}
            onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            placeholder="customer@example.com, another@example.com"
          />
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Cc">
            <Input value={form.cc} onChange={(e) => setForm((f) => ({ ...f, cc: e.target.value }))} />
          </Field>
          <Field label="Bcc">
            <Input value={form.bcc} onChange={(e) => setForm((f) => ({ ...f, bcc: e.target.value }))} />
          </Field>
        </div>

        <Field label="Subject" required>
          <Input value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))} />
        </Field>

        <VariableReference />
        <Field
          label="Message"
          required
          hint="Use the toolbar for formatting — the email sends as proper HTML so line breaks, bold, lists and links render correctly in the recipient's inbox."
        >
          <RichTextEditor
            value={form.body}
            onChange={(html) => setForm((f) => ({ ...f, body: html }))}
            placeholder="Write your email…"
            minHeight={280}
          />
        </Field>
      </div>

      <div className="mt-4 flex items-center justify-end">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
        >
          {busy ? <Spinner size={14} /> : <Send size={14} />}
          Send now
        </button>
      </div>
    </form>
  );
}

// ─── Blacklist / Whitelist ──────────────────────────────────────────────────
function BlacklistTab({ canEdit }) {
  const toast = useToast();
  const dialog = useDialog();
  const [items, setItems] = useState(null);
  const [counts, setCounts] = useState({ blacklist: 0, whitelist: 0 });
  const [listFilter, setListFilter] = useState('blacklist'); // blacklist|whitelist|all
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [busy, setBusy] = useState(false);
  // Add form
  const [newEmail, setNewEmail] = useState('');
  const [newList, setNewList] = useState('blacklist');
  const [newReason, setNewReason] = useState('');

  const PAGE_SIZE = 50;

  const load = async () => {
    try {
      const r = await fetchEmailSuppressions({
        list: listFilter,
        search: search.trim() || undefined,
        page,
        limit: PAGE_SIZE,
      });
      setItems(r.items || []);
      setTotal(r.total || 0);
      setTotalPages(r.totalPages || 1);
      setCounts(r.counts || { blacklist: 0, whitelist: 0 });
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);
  useEffect(() => {
    if (page !== 1) setPage(1);
    else load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listFilter]);

  const onAdd = async (e) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim())) {
      toast.error('Enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      await addEmailSuppression({
        email: newEmail.trim(),
        list: newList,
        reason: newReason.trim(),
      });
      toast.success(
        `${newEmail.trim()} added to ${newList === 'whitelist' ? 'whitelist' : 'blacklist'}`,
      );
      setNewEmail('');
      setNewReason('');
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  const onMove = async (row) => {
    const to = row.list === 'blacklist' ? 'whitelist' : 'blacklist';
    try {
      await updateEmailSuppression(row.id, { list: to });
      toast.success(`Moved ${row.email} to ${to}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  const onDelete = async (row) => {
    const ok = await dialog.confirm({
      title: 'Remove from list?',
      message: `${row.email} will be removed. It can receive email again (and may be auto-blacklisted later if it hard-bounces).`,
      confirmLabel: 'Remove',
    });
    if (!ok) return;
    try {
      await deleteEmailSuppression(row.id);
      toast.success(`Removed ${row.email}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    }
  };

  return (
    <>
      <p className="mb-3 text-xs text-slate-500">
        Addresses on the <strong>blacklist</strong> never receive email (from
        automation, manual sends, tests, or resends). The{' '}
        <strong>whitelist</strong> always allows an address even if it would be
        blacklisted. Addresses are <strong>auto-blacklisted</strong> when a send
        hard-bounces (bad / rejected mailbox) — never for our-side issues like
        SMTP or connection errors.
      </p>

      {/* Add form */}
      {canEdit && (
        <form
          onSubmit={onAdd}
          className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white/60 p-3 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <div className="flex-1 min-w-[200px]">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Email
            </label>
            <input
              type="text"
              inputMode="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="someone@example.com"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              List
            </label>
            <select
              value={newList}
              onChange={(e) => setNewList(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="blacklist">Blacklist (block)</option>
              <option value="whitelist">Whitelist (always allow)</option>
            </select>
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Reason (optional)
            </label>
            <input
              type="text"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              placeholder="e.g. customer requested no email"
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
          >
            {busy ? <Spinner size={12} /> : <Plus size={13} />} Add
          </button>
        </form>
      )}

      {/* Filters */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[
          { id: 'blacklist', label: `Blacklist (${counts.blacklist})`, icon: Ban },
          { id: 'whitelist', label: `Whitelist (${counts.whitelist})`, icon: ShieldCheck },
          { id: 'all', label: 'All' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setListFilter(t.id)}
            className={clsx(
              'inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
              listFilter === t.id
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-white/50 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400',
            )}
          >
            {t.icon && <t.icon size={12} />}
            {t.label}
          </button>
        ))}
        <div className="relative ml-auto min-w-[180px] max-w-xs flex-1">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (page !== 1) setPage(1);
                else load();
              }
            }}
            placeholder="Search email… (Enter)"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {!items ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} height="h-12" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <Ban size={26} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Nothing here yet
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Hard-bounced addresses are added automatically; admins can add any
            address above.
          </div>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">List</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Reason / last error</th>
                  <th className="px-4 py-3">Added</th>
                  {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-slate-100/60 dark:border-slate-800/40"
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {row.email}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                          row.list === 'blacklist'
                            ? 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
                        )}
                      >
                        {row.list === 'blacklist' ? (
                          <Ban size={10} />
                        ) : (
                          <ShieldCheck size={10} />
                        )}
                        {row.list}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      <span className="inline-block rounded bg-slate-500/10 px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-slate-500/20">
                        {row.source}
                      </span>
                      {row.failCount > 0 && (
                        <span className="ml-1 text-[10px] text-slate-400">
                          ×{row.failCount}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      <div className="max-w-[280px] truncate" title={row.reason}>
                        {row.reason || '—'}
                      </div>
                      {row.lastError && (
                        <div
                          className="mt-0.5 max-w-[280px] truncate text-[10px] text-rose-500"
                          title={row.lastError}
                        >
                          {row.lastError}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(row.updatedAt || row.createdAt).toLocaleDateString()}
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => onMove(row)}
                            title={
                              row.list === 'blacklist'
                                ? 'Move to whitelist (always allow)'
                                : 'Move to blacklist (block)'
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            {row.list === 'blacklist' ? (
                              <>
                                <ShieldCheck size={12} /> Allow
                              </>
                            ) : (
                              <>
                                <Ban size={12} /> Block
                              </>
                            )}
                          </button>
                          <button
                            onClick={() => onDelete(row)}
                            title="Remove from list"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        totalCount={total}
        label="addresses"
        onChange={setPage}
      />
    </>
  );
}

// ─── Sent Log ──────────────────────────────────────────────────────────────
// What sent an email, as one glanceable badge — the raw trigger string
// (order_shipped, resend:manual, calendar_event:Eid …) sits under it for
// when the group isn't specific enough. Categories come from the backend
// (emailLogCategory.service.js); an unknown one still renders, in grey.
const SOURCE_STYLES = {
  automation: 'bg-indigo-500/10 text-indigo-700 ring-indigo-500/30 dark:text-indigo-300',
  cart: 'bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-300',
  order: 'bg-sky-500/10 text-sky-700 ring-sky-500/30 dark:text-sky-300',
  popup: 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300',
  scheduled: 'bg-teal-500/10 text-teal-700 ring-teal-500/30 dark:text-teal-300',
  resend: 'bg-fuchsia-500/10 text-fuchsia-700 ring-fuchsia-500/30 dark:text-fuchsia-300',
  manual: 'bg-slate-500/10 text-slate-700 ring-slate-500/20 dark:text-slate-300',
  test: 'bg-slate-500/10 text-slate-500 ring-slate-500/20 dark:text-slate-400',
};

function SourceBadge({ category, label }) {
  if (!label) return <span className="text-[10px] text-slate-400">—</span>;
  return (
    <span
      className={clsx(
        'inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1',
        SOURCE_STYLES[category] || 'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
      )}
    >
      {label}
    </span>
  );
}

function LogTab() {
  const toast = useToast();
  const dialog = useDialog();
  const { company } = useAuth();
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState('all');
  const [refreshing, setRefreshing] = useState(false);
  const [viewing, setViewing] = useState(null); // full log entry to preview
  const [viewLoading, setViewLoading] = useState(false);
  const [resendingId, setResendingId] = useState(null);
  // Kind filter on the server (templateKind column on the log row).
  // Search is client-side because the backend already caps the result
  // set at 200 and search needs to match across to/subject/body which
  // would otherwise require N indexes.
  const [kindFilter, setKindFilter] = useState('all');
  // What sent it — automation / cart / order / … Server-side for the same
  // reason as `kind`: the list is paginated, so filtering here would only
  // ever filter the page you happen to be on.
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [kinds, setKinds] = useState([]);
  const [categories, setCategories] = useState([]);
  // Server-side pagination — 50 rows per page. `page` drives the request;
  // `total`/`totalPages` come back from the backend for the pager.
  const PAGE_SIZE = 50;
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Fetch the kinds catalog once on mount so the kind filter dropdown
  // shows the friendly labels (renamed kinds reflect here too).
  useEffect(() => {
    fetchEmailTemplateKinds()
      .then((r) => setKinds(r.items || []))
      .catch(() => {});
    fetchEmailLogCategories()
      .then((r) => setCategories(r.items || []))
      .catch(() => {});
  }, []);

  const load = async () => {
    setRefreshing(true);
    try {
      const r = await fetchEmailLog({
        status: filter !== 'all' ? filter : undefined,
        kind: kindFilter !== 'all' ? kindFilter : undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        page,
        limit: PAGE_SIZE,
      });
      setItems(r.items || []);
      setTotal(r.total || 0);
      setTotalPages(r.totalPages || 1);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setRefreshing(false);
    }
  };

  const openView = async (entry) => {
    setViewing({ ...entry, bodyHtml: '' }); // open modal immediately with skeleton
    setViewLoading(true);
    try {
      const full = await fetchEmailLogEntry(entry.id);
      setViewing(full);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
      setViewing(null);
    } finally {
      setViewLoading(false);
    }
  };

  const onResend = async (entry, overrides) => {
    // overrides is undefined for a vanilla resend (icon button on the row)
    // and an object {to, subject, html} for an edited resend from the modal.
    if (!overrides) {
      const ok = await dialog.confirm({
        title: 'Resend this email?',
        message: `It will be sent again to ${(entry.to || []).join(', ')}.`,
        confirmLabel: 'Resend',
      });
      if (!ok) return;
    }
    setResendingId(entry.id);
    try {
      await resendEmailLog(entry.id, overrides || {});
      toast.success(
        overrides
          ? 'Edited email sent — new log entry created'
          : 'Email resent — new log entry created',
      );
      load();
      return true;
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
      return false;
    } finally {
      setResendingId(null);
    }
  };

  // Reload when the page changes (and on mount). Filter changes reset to
  // page 1 via the effect below, which then triggers this one.
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  // Status / kind filters are applied server-side, so changing them must
  // refetch from page 1. Resetting page to 1 reruns the loader above; if
  // we're already on page 1, refetch directly.
  useEffect(() => {
    if (page !== 1) setPage(1);
    else load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, kindFilter, categoryFilter]);

  if (!items) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} height="h-14" />
        ))}
      </div>
    );
  }

  // Client-side search across to / subject / kind / triggeredBy.
  // Backend filtering by status + kind has already trimmed the result
  // set; this is the final sieve before render.
  const q = query.trim().toLowerCase();
  const filteredItems = (items || []).filter((e) => {
    if (!q) return true;
    const hay = `${(e.to || []).join(' ')} ${e.subject || ''} ${e.templateKind || ''} ${e.triggeredBy || ''} ${e.categoryLabel || ''} ${e.fromAddress || ''}`.toLowerCase();
    return hay.includes(q);
  });
  const kindLabelOf = (slug) =>
    kinds.find((k) => k.slug === slug)?.label || slug;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* Status pills (existing) */}
        {[
          { id: 'all', label: 'All' },
          { id: 'sent', label: 'Sent' },
          { id: 'failed', label: 'Failed' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setFilter(t.id)}
            className={clsx(
              'rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
              filter === t.id
                ? 'border-emerald-400 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 bg-white/50 text-slate-600 hover:bg-white dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-400',
            )}
          >
            {t.label}
          </button>
        ))}
        {/* Search input */}
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search this page…"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        {/* Kind filter — forwarded to backend as ?kind so paginated
            result sets stay accurate; otherwise client-only filtering
            could miss matches past the 200-row cap. */}
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="all">All kinds</option>
          {kinds.map((k) => (
            <option key={k.id || k.slug} value={k.slug}>
              {k.label}
            </option>
          ))}
        </select>
        {/* What sent it — Automation / Cart / Order / … Also server-side,
            so it filters the whole history and not just this page. */}
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        >
          <option value="all">All sources</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
          <option value="other">Other</option>
        </select>
        {(kindFilter !== 'all' || categoryFilter !== 'all' || query || filter !== 'all') && (
          <button
            onClick={() => {
              setFilter('all');
              setKindFilter('all');
              setCategoryFilter('all');
              setQuery('');
            }}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <X size={12} /> Clear
          </button>
        )}
        <span className="text-[11px] text-slate-500">
          {query
            ? `${filteredItems.length} match on this page`
            : `${total.toLocaleString()} total`}
        </span>
        <button
          onClick={load}
          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          {refreshing ? <Spinner size={12} /> : <RefreshCw size={12} />}
          Refresh
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <Mail size={28} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No emails sent yet
          </div>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/40 p-8 text-center dark:border-slate-700 dark:bg-slate-900/30">
          <Search size={24} className="mx-auto mb-2 text-slate-400" />
          <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No log entries match the current filters
          </div>
          <button
            onClick={() => {
              setFilter('all');
              setKindFilter('all');
              setCategoryFilter('all');
              setQuery('');
            }}
            className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <X size={12} /> Clear filters
          </button>
        </div>
      ) : (
        <div className="glass overflow-hidden rounded-2xl shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="border-b border-slate-200/70 text-left text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800/70 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">To</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Kind</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((e) => (
                  <tr key={e.id} className="border-b border-slate-100/60 dark:border-slate-800/40">
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                      {(e.to || []).slice(0, 2).join(', ')}
                      {e.to.length > 2 && (
                        <span className="text-slate-500"> +{e.to.length - 2}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="max-w-[280px] truncate text-slate-900 dark:text-white">
                        {e.subject}
                      </div>
                      {e.error && (
                        <div className="mt-0.5 max-w-[280px] truncate text-[10px] text-rose-600 dark:text-rose-400">
                          {e.error}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {e.templateKind ? (
                        <span
                          className="inline-block rounded bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-500/30 dark:text-violet-300"
                          title={`Kind slug: ${e.templateKind}`}
                        >
                          {kindLabelOf(e.templateKind)}
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      <SourceBadge category={e.category} label={e.categoryLabel} />
                      <div className="mt-0.5 max-w-[150px] truncate text-[10px] text-slate-400" title={e.triggeredBy}>
                        {e.triggeredBy}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={clsx(
                          'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ring-1',
                          e.status === 'sent'
                            ? 'bg-emerald-500/15 text-emerald-700 ring-emerald-500/30 dark:text-emerald-300'
                            : e.status === 'suppressed'
                              ? 'bg-amber-500/15 text-amber-700 ring-amber-500/30 dark:text-amber-300'
                              : 'bg-rose-500/15 text-rose-700 ring-rose-500/30 dark:text-rose-300',
                        )}
                        title={e.status === 'suppressed' ? e.error : undefined}
                      >
                        {e.status === 'sent' ? (
                          <CheckCircle2 size={10} />
                        ) : e.status === 'suppressed' ? (
                          <Ban size={10} />
                        ) : (
                          <XCircle size={10} />
                        )}
                        {e.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          onClick={() => openView(e)}
                          title="View the email that was sent"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          onClick={() => onResend(e)}
                          title="Resend this email"
                          disabled={
                            e.status === 'failed' && !e.bodyPreview
                              ? true
                              : resendingId === e.id
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-emerald-600 hover:bg-emerald-50 disabled:opacity-30 dark:hover:bg-emerald-950/30"
                        >
                          {resendingId === e.id ? (
                            <Spinner size={12} />
                          ) : (
                            <Send size={13} />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Server-side pager — 50 rows per page across the full history. */}
      <Pagination
        page={page}
        totalPages={totalPages}
        totalCount={total}
        label="emails"
        onChange={setPage}
      />

      {viewing && (
        <EmailLogPreview
          entry={viewing}
          loading={viewLoading}
          onClose={() => setViewing(null)}
          onResend={async (overrides) => {
            const ok = await onResend(viewing, overrides);
            if (ok) setViewing(null);
          }}
        />
      )}
    </>
  );
}

// Modal that renders the original email's HTML in an isolated iframe so the
// operator sees exactly what the recipient received (including inline styles).
// Toggle to "Edit & resend" to tweak the To, subject, and body with a rich
// text editor before sending a new copy.
function EmailLogPreview({ entry, loading, onClose, onResend }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    to: '',
    subject: '',
    html: '',
  });
  const [sending, setSending] = useState(false);

  // Seed the draft from the loaded entry. Re-runs once bodyHtml lands.
  useEffect(() => {
    setDraft({
      to: (entry.to || []).join(', '),
      subject: entry.subject || '',
      html: entry.bodyHtml || '',
    });
  }, [entry.id, entry.bodyHtml, entry.subject, entry.to]);

  const sendEdited = async () => {
    const toList = draft.to
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (toList.length === 0) return;
    setSending(true);
    try {
      await onResend({
        to: toList,
        subject: draft.subject,
        html: draft.html,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-700">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {editing
                ? 'Editing copy · will create a new log entry on send'
                : `Sent ${new Date(entry.createdAt).toLocaleString()}`}
            </div>
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {entry.subject || '(no subject)'}
            </div>
            {!editing && (
              <div className="truncate text-[11px] text-slate-500">
                To: {(entry.to || []).join(', ')}
                {entry.cc?.length ? ` · cc: ${entry.cc.join(', ')}` : ''}
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto bg-slate-100">
          {loading ? (
            <div className="flex h-full items-center justify-center p-10 text-sm text-slate-500">
              <Spinner /> <span className="ml-2">Loading…</span>
            </div>
          ) : editing && entry.bodyHtml ? (
            // Edit mode — recipient, subject + WYSIWYG body
            <div className="space-y-3 bg-white p-5 dark:bg-slate-900">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  To (comma-separated)
                </label>
                <input
                  value={draft.to}
                  onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Subject
                </label>
                <input
                  value={draft.subject}
                  onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Body
                </label>
                <RichTextEditor
                  value={draft.html}
                  onChange={(html) => setDraft((d) => ({ ...d, html }))}
                  minHeight={240}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  The editor shows the visible HTML; some inline styles from the
                  original template may not be editable here but will still send.
                </p>
              </div>
            </div>
          ) : entry.bodyHtml ? (
            // Read-only iframe preview
            <iframe
              title="Sent email preview"
              srcDoc={entry.bodyHtml}
              sandbox="allow-same-origin"
              className="h-full min-h-[480px] w-full border-0 bg-white"
            />
          ) : (
            <div className="p-6 text-sm text-slate-500">
              <div className="mb-2 font-semibold text-slate-700">
                No stored body for this entry
              </div>
              <p>
                Body preview: <span className="font-mono text-xs">{entry.bodyPreview || '(empty)'}</span>
              </p>
              <p className="mt-2 text-[11px]">
                Older log entries from before the full-body capture was added
                only have a preview snippet. New sends will have the full email.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-700">
          {editing ? (
            <>
              <button
                onClick={() => setEditing(false)}
                className="mr-auto h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel edit
              </button>
              <button
                onClick={sendEdited}
                disabled={sending}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow disabled:opacity-50"
              >
                {sending ? <Spinner size={12} /> : <Send size={12} />}
                {sending ? 'Sending…' : 'Send edited copy'}
              </button>
            </>
          ) : (
            <>
              <button
                onClick={onClose}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Close
              </button>
              {entry.bodyHtml && (
                <>
                  <button
                    onClick={() => setEditing(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-300"
                  >
                    <Pencil size={12} /> Edit & resend
                  </button>
                  <button
                    onClick={() => onResend()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 px-3 text-xs font-semibold text-white shadow"
                  >
                    <Send size={12} /> Resend
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Settings ──────────────────────────────────────────────────────────────
function SettingsTab({ settings, onChanged, canEdit }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(null); // 'save' | 'verify' | 'send'
  const [testTo, setTestTo] = useState('');

  useEffect(() => {
    if (!settings) return;
    setForm({
      emailEnabled: settings.emailEnabled || false,
      smtpHost: settings.smtpHost || '',
      smtpPort: settings.smtpPort || 587,
      smtpSecure: settings.smtpSecure || false,
      smtpUser: settings.smtpUser || '',
      smtpPassword: '',
      emailFromName: settings.emailFromName || '',
      emailFromAddress: settings.emailFromAddress || '',
      emailReplyTo: settings.emailReplyTo || '',
    });
  }, [settings]);

  if (!form) return <Spinner.Block label="Loading settings…" />;

  const save = async () => {
    setBusy('save');
    try {
      await updateEmailSettings(form);
      toast.success('Settings saved');
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setBusy('verify');
    try {
      await save();
      const r = await verifyEmailSmtp();
      if (r.ok) toast.success('SMTP connection verified');
      else toast.error(r.error || 'Verification failed');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async () => {
    if (!testTo.trim()) {
      toast.error('Enter a recipient address first');
      return;
    }
    setBusy('send');
    try {
      await sendTestEmail(testTo.trim());
      toast.success(`Test email sent to ${testTo}`);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {!canEdit && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Only the owner or master can change email settings. You can view the
          current configuration here.
        </div>
      )}

      <div className="glass rounded-2xl p-5 shadow-sm">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Master switch
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              When off, every send (manual or auto) is rejected with a clear
              error. Use this to pause campaigns without deleting templates.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              canEdit && setForm((f) => ({ ...f, emailEnabled: !f.emailEnabled }))
            }
            disabled={!canEdit}
            className={clsx(
              'inline-flex h-7 w-14 items-center rounded-full transition',
              form.emailEnabled
                ? 'bg-emerald-500'
                : 'bg-slate-300 dark:bg-slate-700',
              !canEdit && 'opacity-50',
            )}
          >
            <span
              className={clsx(
                'h-6 w-6 rounded-full bg-white shadow transition',
                form.emailEnabled ? 'translate-x-7' : 'translate-x-0.5',
              )}
            />
          </button>
        </div>
      </div>

      <div className="glass rounded-2xl p-5 shadow-sm">
        <div className="mb-3 text-sm font-bold text-slate-900 dark:text-white">SMTP server</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Host" required>
            <Input
              disabled={!canEdit}
              value={form.smtpHost}
              onChange={(e) => setForm((f) => ({ ...f, smtpHost: e.target.value }))}
              placeholder="smtp.gmail.com"
            />
          </Field>
          <Field label="Port" required>
            <Input
              disabled={!canEdit}
              type="number"
              value={form.smtpPort}
              onChange={(e) => setForm((f) => ({ ...f, smtpPort: Number(e.target.value) || 0 }))}
              placeholder="587"
            />
          </Field>
          <Field label="Username (login)" required>
            <Input
              disabled={!canEdit}
              value={form.smtpUser}
              onChange={(e) => setForm((f) => ({ ...f, smtpUser: e.target.value }))}
              placeholder="you@example.com"
            />
          </Field>
          <Field label="Password" hint={settings?.smtpPasswordSet ? 'Currently set — leave blank to keep' : 'Required on first save'}>
            <div className="relative">
              <Input
                disabled={!canEdit}
                type={showPwd ? 'text' : 'password'}
                value={form.smtpPassword}
                onChange={(e) => setForm((f) => ({ ...f, smtpPassword: e.target.value }))}
                placeholder={settings?.smtpPasswordSet ? '••••••••' : ''}
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400"
              >
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </Field>
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={form.smtpSecure}
            onChange={(e) => setForm((f) => ({ ...f, smtpSecure: e.target.checked }))}
            className="h-4 w-4 accent-emerald-500"
          />
          Use SSL/TLS (port 465). Leave unchecked for STARTTLS on port 587.
        </label>
      </div>

      <div className="glass rounded-2xl p-5 shadow-sm">
        <div className="text-sm font-bold text-slate-900 dark:text-white">Sender identity — main email</div>
        <p className="mb-3 mt-0.5 text-xs text-slate-500">
          The default “From” for every email, including any automation step
          that doesn’t pick one of the sender emails below.
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="From name">
            <Input
              disabled={!canEdit}
              value={form.emailFromName}
              onChange={(e) => setForm((f) => ({ ...f, emailFromName: e.target.value }))}
              placeholder="BrainyBox"
            />
          </Field>
          <Field label="From address" required>
            <Input
              disabled={!canEdit}
              value={form.emailFromAddress}
              onChange={(e) => setForm((f) => ({ ...f, emailFromAddress: e.target.value }))}
              placeholder="hello@brainyboxbd.com"
            />
          </Field>
          <Field label="Reply-To (optional)">
            <Input
              disabled={!canEdit}
              value={form.emailReplyTo}
              onChange={(e) => setForm((f) => ({ ...f, emailReplyTo: e.target.value }))}
            />
          </Field>
        </div>
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
          >
            {busy === 'save' ? <Spinner size={14} /> : <Save size={14} />}
            Save settings
          </button>
          <button
            type="button"
            onClick={verify}
            disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {busy === 'verify' ? <Spinner size={14} /> : <CheckCircle2 size={14} />}
            Verify SMTP connection
          </button>
        </div>
      )}

      {canEdit && (
        <div className="glass rounded-2xl p-5 shadow-sm">
          <div className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
            Send a test email
          </div>
          <p className="mb-3 text-xs text-slate-500">
            Sends a fixed test message using the saved settings to confirm
            end-to-end delivery.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Recipient">
              <Input
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <button
              type="button"
              onClick={sendTest}
              disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              {busy === 'send' ? <Spinner size={14} /> : <Send size={14} />}
              Send test
            </button>
          </div>
        </div>
      )}

      <SenderEmailsCard canEdit={canEdit} mainSettings={settings} />
    </div>
  );
}

// ─── Automation sender emails ──────────────────────────────────────────────
// Extra "From" addresses an automation's email step can pick. Managed and
// saved on their own — separate from the main settings form above.
const EMPTY_SENDER = {
  label: '',
  fromName: '',
  fromAddress: '',
  replyTo: '',
  smtpMode: 'own',
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUser: '',
  smtpPassword: '',
};

function SenderEmailsCard({ canEdit, mainSettings }) {
  const toast = useToast();
  const dialog = useDialog();
  const [data, setData] = useState(null); // { items, main }
  const [editing, setEditing] = useState(null); // null | 'new' | sender
  const [form, setForm] = useState(EMPTY_SENDER);
  const [busy, setBusy] = useState(null); // 'save' | 'verify:<id>' | 'test:<id>' | 'del:<id>'

  const load = async () => {
    try {
      setData(await fetchEmailSenders());
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
      setData({ items: [], main: null });
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const startNew = () => {
    setEditing('new');
    // Usually the same mail host as the main email — prefill it.
    setForm({
      ...EMPTY_SENDER,
      smtpHost: mainSettings?.smtpHost || '',
      smtpPort: mainSettings?.smtpPort || 587,
      smtpSecure: !!mainSettings?.smtpSecure,
    });
  };

  const startEdit = (s) => {
    setEditing(s);
    setForm({
      label: s.label || '',
      fromName: s.fromName || '',
      fromAddress: s.fromAddress || '',
      replyTo: s.replyTo || '',
      smtpMode: s.smtpMode || 'own',
      smtpHost: s.smtpHost || '',
      smtpPort: s.smtpPort || 587,
      smtpSecure: !!s.smtpSecure,
      smtpUser: s.smtpUser || '',
      smtpPassword: '',
    });
  };

  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(null);
    }
  };

  const save = () =>
    run('save', async () => {
      if (editing === 'new') await createEmailSender(form);
      else await updateEmailSender(editing.id, form);
      toast.success(editing === 'new' ? 'Sender email added' : 'Sender email saved');
      setEditing(null);
      await load();
    });

  const verify = (s) =>
    run(`verify:${s.id}`, async () => {
      await verifyEmailSender(s.id);
      toast.success(`Connection verified for ${s.fromAddress}`);
    });

  const sendTest = async (s) => {
    const to = await dialog.prompt({
      title: `Send a test from ${s.fromAddress}`,
      message: 'Which address should receive the test email?',
      placeholder: 'you@example.com',
      type: 'email',
      confirmLabel: 'Send test',
    });
    if (!to?.trim()) return;
    run(`test:${s.id}`, async () => {
      await sendTestFromEmailSender(s.id, to.trim());
      toast.success(`Test email sent to ${to.trim()}`);
    });
  };

  const remove = async (s) => {
    const ok = await dialog.confirm({
      title: `Delete ${s.fromAddress}?`,
      message:
        s.automationsUsing > 0
          ? `${s.automationsUsing} automation${s.automationsUsing === 1 ? '' : 's'} send from this email. They will send from your main email instead.`
          : 'No automation sends from this email yet.',
      confirmLabel: 'Delete sender',
      variant: 'danger',
    });
    if (!ok) return;
    run(`del:${s.id}`, async () => {
      await deleteEmailSender(s.id);
      if (editing?.id === s.id) setEditing(null);
      toast.success('Sender email deleted');
      await load();
    });
  };

  const mainAddress =
    data?.main?.fromAddress || mainSettings?.emailFromAddress || mainSettings?.smtpUser || '';
  const formProps = {
    form,
    set,
    isNew: editing === 'new',
    passwordSet: editing !== 'new' && !!editing?.smtpPasswordSet,
    saving: busy === 'save',
    onSave: save,
    onCancel: () => setEditing(null),
  };

  return (
    <div className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            Automation sender emails
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Extra “From” addresses an automation’s email step can send from —
            for example offers@ for cart recovery. Steps that don’t pick one
            send from your main email{mainAddress ? ` (${mainAddress})` : ''}.
          </p>
        </div>
        {canEdit && editing === null && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          >
            <Plus size={14} /> Add sender email
          </button>
        )}
      </div>

      {data === null ? (
        <Spinner.Block label="Loading sender emails…" />
      ) : (
        <div className="space-y-2">
          {data.items.length === 0 && editing !== 'new' && (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
              No sender emails yet — every automation sends from your main email.
            </div>
          )}

          {data.items.map((s) => (
            <div
              key={s.id}
              className="rounded-xl border border-slate-200 bg-white/70 p-3 dark:border-slate-700 dark:bg-slate-900/50"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {s.label || s.fromName || s.fromAddress}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {s.fromName ? `${s.fromName} <${s.fromAddress}>` : s.fromAddress}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {s.smtpMode === 'main' ? 'Uses main SMTP login' : `Own login · ${s.smtpUser || '—'}`}
                    </span>
                    <span
                      className={clsx(
                        'rounded px-1.5 py-0.5',
                        s.automationsUsing
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800',
                      )}
                    >
                      {s.automationsUsing
                        ? `Used by ${s.automationsUsing} automation${s.automationsUsing === 1 ? '' : 's'}`
                        : 'Not used yet'}
                    </span>
                  </div>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <SenderActionButton icon={CheckCircle2} busy={busy === `verify:${s.id}`} onClick={() => verify(s)}>
                      Verify
                    </SenderActionButton>
                    <SenderActionButton icon={Send} busy={busy === `test:${s.id}`} onClick={() => sendTest(s)}>
                      Send test
                    </SenderActionButton>
                    <SenderActionButton icon={Pencil} onClick={() => startEdit(s)}>
                      Edit
                    </SenderActionButton>
                    <SenderActionButton icon={Trash2} danger busy={busy === `del:${s.id}`} onClick={() => remove(s)}>
                      Delete
                    </SenderActionButton>
                  </div>
                )}
              </div>
              {editing?.id === s.id && <SenderForm {...formProps} />}
            </div>
          ))}

          {editing === 'new' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="text-xs font-bold text-slate-900 dark:text-white">New sender email</div>
              <SenderForm {...formProps} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SenderForm({ form, set, isNew, passwordSet, saving, onSave, onCancel }) {
  const [showPwd, setShowPwd] = useState(false);
  const own = form.smtpMode !== 'main';
  const modeButton = (mode, title, text) => (
    <button
      type="button"
      onClick={() => set({ smtpMode: mode })}
      className={clsx(
        'flex-1 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition',
        form.smtpMode === mode
          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800',
      )}
    >
      {title}
      <div className="mt-0.5 text-[10px] font-normal text-slate-500">{text}</div>
    </button>
  );

  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Label" hint="Only shown to you, e.g. “Offers”">
          <Input value={form.label} onChange={(e) => set({ label: e.target.value })} placeholder="Offers" />
        </Field>
        <Field label="From name">
          <Input value={form.fromName} onChange={(e) => set({ fromName: e.target.value })} placeholder="BrainyBox Offers" />
        </Field>
        <Field label="From address" required>
          <Input
            type="email"
            value={form.fromAddress}
            onChange={(e) => set({ fromAddress: e.target.value })}
            placeholder="offers@brainyboxbd.com"
          />
        </Field>
        <Field label="Reply-To (optional)" hint="Blank = the main email’s Reply-To">
          <Input type="email" value={form.replyTo} onChange={(e) => set({ replyTo: e.target.value })} />
        </Field>
      </div>

      <div>
        <div className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">Mail server login</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          {modeButton('own', 'Its own login', 'Sign in with this mailbox’s username and password. Works with every mail host.')}
          {modeButton('main', 'Main SMTP login', 'Only change the From address. Needs a host that allows it, e.g. Gmail “Send mail as”.')}
        </div>
      </div>

      {own && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Host" required>
              <Input value={form.smtpHost} onChange={(e) => set({ smtpHost: e.target.value })} placeholder="smtp.hostinger.com" />
            </Field>
            <Field label="Port" required>
              <Input
                type="number"
                value={form.smtpPort}
                onChange={(e) => set({ smtpPort: Number(e.target.value) || 0 })}
                placeholder="587"
              />
            </Field>
            <Field label="Username (login)" required>
              <Input value={form.smtpUser} onChange={(e) => set({ smtpUser: e.target.value })} placeholder="offers@brainyboxbd.com" />
            </Field>
            <Field
              label="Password"
              required={!passwordSet}
              hint={passwordSet ? 'Currently set — leave blank to keep' : undefined}
            >
              <div className="relative">
                <Input
                  type={showPwd ? 'text' : 'password'}
                  value={form.smtpPassword}
                  onChange={(e) => set({ smtpPassword: e.target.value })}
                  placeholder={passwordSet ? '••••••••' : ''}
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400"
                >
                  {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </Field>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.smtpSecure}
              onChange={(e) => set({ smtpSecure: e.target.checked })}
              className="h-4 w-4 accent-emerald-500"
            />
            Use SSL/TLS (port 465). Leave unchecked for STARTTLS on port 587.
          </label>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
        >
          {saving ? <Spinner size={14} /> : <Save size={14} />}
          {isNew ? 'Add sender' : 'Save sender'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
        {isNew && (
          <span className="text-[11px] text-slate-500">
            After adding, use Verify and Send test to check it works.
          </span>
        )}
      </div>
    </div>
  );
}

function SenderActionButton({ icon: Icon, busy, danger, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={clsx(
        'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-60',
        danger
          ? 'border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/40'
          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800',
      )}
    >
      {busy ? <Spinner size={12} /> : <Icon size={12} />}
      {children}
    </button>
  );
}

// ─── Shared atoms ──────────────────────────────────────────────────────────
function Field({ label, required, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
      <span>
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      {children}
      {hint && (
        <span className="text-[10px] font-normal text-slate-500">{hint}</span>
      )}
    </label>
  );
}

function Input({ type = 'text', ...rest }) {
  return (
    <input
      type={type}
      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/30 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      {...rest}
    />
  );
}

// Replaces the native <select> for picking a template kind. The
// dropdown items are clickable to select, with a pencil to rename
// (every kind) and a trash to delete (custom kinds only, when no
// templates still reference the slug). System kinds show a lock icon
// instead of the trash so the operator knows they can't be removed.
// "+ Add new kind" sits at the bottom of the panel.
function KindPicker({ value, kinds = [], onChange, onKindsChanged }) {
  const toast = useToast();
  const dialog = useDialog();
  const [open, setOpen] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState('');
  const [busy, setBusy] = useState(null);

  const current = kinds.find((k) => k.slug === value);

  const onPick = (slug) => {
    onChange?.(slug);
    setOpen(false);
  };

  const startRename = (k) => {
    setRenamingId(k.id);
    setRenameDraft(k.label);
  };

  const submitRename = async (k) => {
    const next = renameDraft.trim();
    if (!next || next === k.label) {
      setRenamingId(null);
      return;
    }
    setBusy(`rename:${k.id}`);
    try {
      await renameEmailTemplateKind(k.id, next);
      setRenamingId(null);
      await onKindsChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const submitAdd = async () => {
    const label = addDraft.trim();
    if (!label) {
      setAdding(false);
      return;
    }
    setBusy('add');
    try {
      const created = await createEmailTemplateKind(label);
      setAdding(false);
      setAddDraft('');
      await onKindsChanged?.();
      // Auto-select the freshly-created kind so the operator can pick
      // a slug and immediately use it.
      if (created?.slug) onChange?.(created.slug);
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async (k) => {
    const ok = await dialog.confirm({
      title: `Delete kind "${k.label}"?`,
      message: `This removes the "${k.slug}" slug from the catalog. ${
        k.inUse > 0
          ? `Blocked because ${k.inUse} template${k.inUse === 1 ? '' : 's'} still use it — re-kind or delete those first.`
          : 'No templates currently reference it, so this is safe.'
      }`,
      confirmLabel: 'Delete kind',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy(`del:${k.id}`);
    try {
      await deleteEmailTemplateKind(k.id);
      if (value === k.slug) onChange?.('custom');
      await onKindsChanged?.();
    } catch (e) {
      toast.error(e.response?.data?.error || e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <span className="flex items-center gap-1.5 truncate">
          {current?.label || value || '—'}
          {current?.isSystem && (
            <Lock
              size={10}
              className="text-slate-400 dark:text-slate-500"
              aria-label="System kind"
            />
          )}
        </span>
        <ChevronDown
          size={14}
          className={`text-slate-400 transition ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <>
          {/* Click-outside backdrop */}
          <div
            className="fixed inset-0 z-[60]"
            onClick={() => {
              setOpen(false);
              setRenamingId(null);
              setAdding(false);
            }}
          />
          <div className="absolute left-0 right-0 top-full z-[61] mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
            {kinds.length === 0 && (
              <div className="px-3 py-2 text-xs text-slate-500">
                No kinds yet — add one below.
              </div>
            )}
            {kinds.map((k) => {
              const selected = k.slug === value;
              const isRenaming = renamingId === k.id;
              return (
                <div
                  key={k.id || k.slug}
                  className={`flex items-center gap-1 border-b border-slate-100 px-2 py-1 last:border-b-0 dark:border-slate-800 ${
                    selected ? 'bg-emerald-50/60 dark:bg-emerald-950/30' : ''
                  }`}
                >
                  {isRenaming ? (
                    <input
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') submitRename(k);
                        if (e.key === 'Escape') setRenamingId(null);
                      }}
                      className="h-7 flex-1 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onPick(k.slug)}
                      className="flex flex-1 items-center gap-1.5 px-1 py-1 text-left text-xs text-slate-800 hover:text-emerald-700 dark:text-slate-200 dark:hover:text-emerald-300"
                    >
                      {selected && (
                        <Check
                          size={11}
                          className="text-emerald-600 dark:text-emerald-400"
                        />
                      )}
                      <span className="truncate">{k.label}</span>
                      {k.isSystem && (
                        <Lock
                          size={9}
                          className="text-slate-400"
                          aria-label="System kind — cannot be deleted"
                        />
                      )}
                      <span className="ml-auto font-mono text-[9px] text-slate-400">
                        {k.slug}
                      </span>
                    </button>
                  )}
                  {isRenaming ? (
                    <>
                      <button
                        type="button"
                        onClick={() => submitRename(k)}
                        disabled={busy === `rename:${k.id}`}
                        className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        <Check size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <X size={11} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => startRename(k)}
                        title="Rename label"
                        className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                      >
                        <Pencil size={10} />
                      </button>
                      <button
                        type="button"
                        onClick={() => doDelete(k)}
                        disabled={k.isSystem || busy === `del:${k.id}`}
                        title={
                          k.isSystem
                            ? 'System kinds cannot be deleted'
                            : k.inUse > 0
                              ? `${k.inUse} template${k.inUse === 1 ? '' : 's'} still use this — re-kind first`
                              : 'Delete this kind'
                        }
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 size={10} />
                      </button>
                    </>
                  )}
                </div>
              );
            })}

            {/* Add new */}
            <div className="border-t border-slate-200 bg-slate-50/60 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900/40">
              {adding ? (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={addDraft}
                    placeholder="New kind label…"
                    onChange={(e) => setAddDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitAdd();
                      if (e.key === 'Escape') setAdding(false);
                    }}
                    className="h-7 flex-1 rounded border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={submitAdd}
                    disabled={busy === 'add'}
                    className="rounded p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    <Check size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="flex w-full items-center gap-1.5 rounded px-1 py-1 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                >
                  <Plus size={11} /> Add new kind
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Inline auto-trigger toggle used on every template row. Renders as a
// pill-shaped switch — emerald when ON, slate when OFF, gray + locked
// when the template's `kind` isn't a system event (e.g. `custom`,
// `promotional`). Click handler is wired by the parent; this component
// is purely presentational so the optimistic-update logic stays beside
// the rest of the list state in TemplatesTab.
function AutoTriggerToggle({ template, onToggle }) {
  const isSystem = SYSTEM_TRIGGER_KINDS.has(template.kind);
  const on = !!template.autoTrigger && isSystem;
  const title = !isSystem
    ? `Auto-trigger isn't available for "${template.kind}" templates. Change the kind in the editor to wire it to a system event.`
    : on
      ? `Auto-trigger is ON — sends on every ${template.kind} event. Click to disable.`
      : `Auto-trigger is OFF — system events won't send this template. Click to enable.`;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={title}
      title={title}
      onClick={onToggle}
      disabled={!isSystem}
      className={clsx(
        'inline-flex h-6 w-11 shrink-0 items-center rounded-full transition',
        on
          ? 'bg-emerald-500'
          : isSystem
            ? 'bg-slate-300 dark:bg-slate-700'
            : 'bg-slate-200 dark:bg-slate-800',
        !isSystem && 'cursor-not-allowed opacity-50',
      )}
    >
      <span
        className={clsx(
          'flex h-5 w-5 items-center justify-center rounded-full bg-white shadow transition',
          on ? 'translate-x-5' : 'translate-x-0.5',
        )}
      >
        <Zap
          size={9}
          className={on ? 'text-emerald-600' : 'text-slate-400'}
        />
      </span>
    </button>
  );
}
