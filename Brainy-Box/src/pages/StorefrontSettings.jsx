import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Save,
  Store,
  ArrowLeft,
  Image as ImageIcon,
  Globe,
  Mail,
  Phone,
  MapPin,
  Facebook,
  Instagram,
  Youtube,
  Linkedin,
  MessageCircle,
  Search,
  Sparkles,
  CheckCircle2,
  Palette,
  Truck,
  Gift,
} from 'lucide-react';
import {
  fetchMyCompany,
  updateMyCompany,
  resolveAssetUrl,
  suggestStoreSeoDefaults,
} from '../api/client.js';
import TopBar from '../components/TopBar.jsx';
import Spinner from '../components/Spinner.jsx';
import Skeleton from '../components/Skeleton.jsx';
import StorefrontPagesGrid from '../components/StorefrontPagesGrid.jsx';
import SeoDashboard from '../components/SeoDashboard.jsx';
import TrackingSettings from '../components/TrackingSettings.jsx';
import OgImageInput from '../components/OgImageInput.jsx';
import { useToast } from '../components/Toast.jsx';
import { useAuth } from '../hooks/useAuth.jsx';
import MirrorSyncPanel from '../components/MirrorSyncPanel.jsx';
import CustomDomainsPanel from '../components/CustomDomainsPanel.jsx';

// Storefront-settings page. Edits every customer-facing field on the
// Company doc that powers the public Next.js storefront — tagline,
// hero banner, about content, social links, SEO defaults, theme
// colours, default locale, and the master enable switch.
//
// Wiring: PUT /api/company/me with a partial payload. The backend's
// pickUpdates whitelist includes every field touched here. Nested
// objects (storefrontSocial / storefrontSeo / storefrontTheme) are
// sent as-is and the Mongoose sub-schemas validate them.
export default function StorefrontSettings() {
  const navigate = useNavigate();
  const toast = useToast();
  const { user, company: ctxCompany, refreshCompany } = useAuth();
  const canEdit = ['master', 'owner', 'manager'].includes(user?.role);

  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  // 'settings' = brand / SEO / theme / contact / mirror.
  // 'pages'    = per-page content editor grid (incl. header & footer).
  // Initial tab can be deep-linked via ?tab=pages (e.g. the "All pages"
  // back button in the per-page editor lands here).
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(
    searchParams.get('tab') === 'pages' ? 'pages' : 'settings',
  );

  useEffect(() => {
    if (!ctxCompany) return;
    fetchMyCompany()
      .then((c) => {
        setForm({
          storefrontEnabled: c.storefrontEnabled === true,
          storefrontTagline: c.storefrontTagline || '',
          storefrontHeroBannerUrl: c.storefrontHeroBannerUrl || '',
          storefrontAboutContent: c.storefrontAboutContent || '',
          storefrontContactEmail: c.storefrontContactEmail || '',
          storefrontContactPhone: c.storefrontContactPhone || '',
          storefrontContactAddress: c.storefrontContactAddress || '',
          storefrontDefaultLocale: c.storefrontDefaultLocale || 'bn',
          shippingInsideDhaka:
            typeof c.shippingInsideDhaka === 'number' ? c.shippingInsideDhaka : 80,
          shippingOutsideDhaka:
            typeof c.shippingOutsideDhaka === 'number' ? c.shippingOutsideDhaka : 120,
          storefrontSocial: {
            facebook: c.storefrontSocial?.facebook || '',
            instagram: c.storefrontSocial?.instagram || '',
            youtube: c.storefrontSocial?.youtube || '',
            tiktok: c.storefrontSocial?.tiktok || '',
            linkedin: c.storefrontSocial?.linkedin || '',
            whatsapp: c.storefrontSocial?.whatsapp || '',
          },
          storefrontSeo: {
            title: c.storefrontSeo?.title || '',
            description: c.storefrontSeo?.description || '',
            ogImageUrl: c.storefrontSeo?.ogImageUrl || '',
            keywords: c.storefrontSeo?.keywords || '',
            brand: c.storefrontSeo?.brand || '',
            geoRegion: c.storefrontSeo?.geoRegion || '',
            geoCity: c.storefrontSeo?.geoCity || '',
            googleVerification: c.storefrontSeo?.googleVerification || '',
            bingVerification: c.storefrontSeo?.bingVerification || '',
          },
          storefrontTheme: {
            primaryColor: c.storefrontTheme?.primaryColor || '',
            accentColor: c.storefrontTheme?.accentColor || '',
          },
          leadCapturePopup: {
            enabled: !!c.leadCapturePopup?.enabled,
          },
          slug: c.slug || '',
        });
      })
      .catch((err) => toast.error(err.response?.data?.error || err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxCompany?.id]);

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setNested = (group, k, v) =>
    setForm((f) => ({ ...f, [group]: { ...f[group], [k]: v } }));

  const save = async (e) => {
    e?.preventDefault?.();
    if (!canEdit) return;
    setBusy(true);
    try {
      const updated = await updateMyCompany({
        storefrontEnabled: form.storefrontEnabled,
        storefrontTagline: form.storefrontTagline,
        storefrontHeroBannerUrl: form.storefrontHeroBannerUrl,
        storefrontAboutContent: form.storefrontAboutContent,
        storefrontContactEmail: form.storefrontContactEmail,
        storefrontContactPhone: form.storefrontContactPhone,
        storefrontContactAddress: form.storefrontContactAddress,
        storefrontDefaultLocale: form.storefrontDefaultLocale,
        shippingInsideDhaka: Number(form.shippingInsideDhaka) || 0,
        shippingOutsideDhaka: Number(form.shippingOutsideDhaka) || 0,
        storefrontSocial: form.storefrontSocial,
        storefrontSeo: form.storefrontSeo,
        storefrontTheme: form.storefrontTheme,
        leadCapturePopup: form.leadCapturePopup,
      });
      refreshCompany(updated);
      toast.success('Storefront settings saved');
    } catch (err) {
      toast.error(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  // Public URL preview — derive from the active company slug so the
  // operator can see what their storefront URL will be even before
  // they enable it. Falls back to a relative placeholder in dev.
  const previewUrl =
    typeof window !== 'undefined' && form?.slug
      ? `https://${form.slug}.${window.location.hostname.split('.').slice(-2).join('.')}`
      : '';

  return (
    <>
      <TopBar
        title="Storefront settings"
        subtitle="Customer-facing ecommerce site (your tenant's public shop)"
        right={
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white/70 px-3 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-200"
          >
            <ArrowLeft size={13} /> Back
          </button>
        }
      />

      {/* Tab bar — Settings vs per-page content */}
      <div className="mb-5 flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {[
          { key: 'settings', label: 'Settings' },
          { key: 'pages', label: 'Pages & content' },
          { key: 'seo', label: 'SEO' },
          { key: 'tracking', label: 'Tracking & Analytics' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`relative px-4 py-2.5 text-sm font-medium transition ${
              tab === t.key
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {t.label}
            {tab === t.key && (
              <span className="absolute inset-x-0 -bottom-px h-0.5 bg-emerald-500" />
            )}
          </button>
        ))}
      </div>

      {tab === 'pages' ? (
        // Per-page content editor (home, about, contact, gifting, blog,
        // policies, plus the site header & footer). Each opens its own
        // editor with a live preview.
        <StorefrontPagesGrid />
      ) : tab === 'seo' ? (
        <SeoDashboard />
      ) : tab === 'tracking' ? (
        <TrackingSettings />
      ) : !form ? (
        <div className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4 pb-12">
          {/* Data mirror — store all WC + Pathao data in our DB */}
          <MirrorSyncPanel />

          {/* Custom domains — connect your own domain to the storefront */}
          <CustomDomainsPanel />

          {/* Master switch */}
          <Section
            icon={Store}
            title="Storefront status"
            subtitle="Flip this on once the rest of the settings are filled in. Off = the public URL returns a 'coming soon' placeholder."
          >
            <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <input
                type="checkbox"
                checked={form.storefrontEnabled}
                onChange={(e) =>
                  setField('storefrontEnabled', e.target.checked)
                }
                className="h-5 w-5 accent-emerald-500"
                disabled={!canEdit}
              />
              <div className="flex-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Publish my storefront
                </div>
                <div className="text-xs text-slate-500">
                  Visitors hitting{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] dark:bg-slate-800">
                    {previewUrl || `${form.slug}.<base-domain>`}
                  </code>{' '}
                  will see your shop. Products are read from the
                  WooCommerce store you have wired in Integrations.
                </div>
              </div>
              {form.storefrontEnabled && (
                <CheckCircle2 size={18} className="text-emerald-500" />
              )}
            </label>
          </Section>

          {/*
            Home hero + About content moved to the "Pages & content"
            tab — each page now has its own editor with a live preview.
            This tab keeps only store-wide settings.
          */}

          {/* Contact */}
          <Section
            icon={Phone}
            title="Contact info"
            subtitle="Shown on /contact and in the footer."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Email">
                <div className="relative">
                  <Mail
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="email"
                    value={form.storefrontContactEmail}
                    onChange={(e) =>
                      setField('storefrontContactEmail', e.target.value)
                    }
                    placeholder="hello@yourstore.com"
                    disabled={!canEdit}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </Field>
              <Field label="Phone">
                <div className="relative">
                  <Phone
                    size={13}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    value={form.storefrontContactPhone}
                    onChange={(e) =>
                      setField('storefrontContactPhone', e.target.value)
                    }
                    placeholder="+8801XXXXXXXXX"
                    disabled={!canEdit}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </Field>
              <Field label="Address" className="sm:col-span-2">
                <div className="relative">
                  <MapPin
                    size={13}
                    className="absolute left-3 top-3 text-slate-400"
                  />
                  <textarea
                    value={form.storefrontContactAddress}
                    onChange={(e) =>
                      setField('storefrontContactAddress', e.target.value)
                    }
                    rows={2}
                    placeholder="Full shipping / store address"
                    disabled={!canEdit}
                    className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </Field>
            </div>
          </Section>

          {/* Delivery charges */}
          <Section
            icon={Truck}
            title="Delivery charges"
            subtitle="Flat delivery rate by zone. Drives the checkout, the order total, and the charge shown on invoices, order emails, and the order details."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Inside Dhaka (৳)">
                <input
                  type="number"
                  min="0"
                  value={form.shippingInsideDhaka}
                  onChange={(e) =>
                    setField('shippingInsideDhaka', e.target.value)
                  }
                  placeholder="80"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              <Field label="Outside Dhaka (৳)">
                <input
                  type="number"
                  min="0"
                  value={form.shippingOutsideDhaka}
                  onChange={(e) =>
                    setField('shippingOutsideDhaka', e.target.value)
                  }
                  placeholder="120"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              “Dhaka” district uses the inside rate; every other district uses
              the outside rate.
            </p>
          </Section>

          {/* Cart discount popup — master switch only; the offer copy,
              coupon, audience, and trigger live per-campaign now. */}
          <Section
            icon={Gift}
            title="Cart discount popup"
            subtitle="A one-click pause switch for every popup campaign at once — leave this on and manage the actual offers on the Popup campaigns page."
          >
            <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
              <input
                type="checkbox"
                checked={form.leadCapturePopup.enabled}
                onChange={(e) =>
                  setNested('leadCapturePopup', 'enabled', e.target.checked)
                }
                className="h-5 w-5 accent-emerald-500"
                disabled={!canEdit}
              />
              <div className="flex-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  Allow popup campaigns to show
                </div>
                <div className="text-xs text-slate-500">
                  Turn this off to instantly hide every popup campaign, regardless of their
                  individual settings. Create and target the actual offers on the{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/popup-campaigns')}
                    className="font-semibold text-emerald-600 underline hover:text-emerald-700"
                  >
                    Popup campaigns
                  </button>{' '}
                  page.
                </div>
              </div>
              {form.leadCapturePopup.enabled && (
                <CheckCircle2 size={18} className="text-emerald-500" />
              )}
            </label>
          </Section>

          {/* Social */}
          <Section
            icon={Facebook}
            title="Social profiles"
            subtitle="Shown in the footer and used in Organization JSON-LD for richer Google panels."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <SocialField
                icon={Facebook}
                label="Facebook"
                value={form.storefrontSocial.facebook}
                onChange={(v) => setNested('storefrontSocial', 'facebook', v)}
                placeholder="https://facebook.com/yourstore"
                disabled={!canEdit}
              />
              <SocialField
                icon={Instagram}
                label="Instagram"
                value={form.storefrontSocial.instagram}
                onChange={(v) =>
                  setNested('storefrontSocial', 'instagram', v)
                }
                placeholder="https://instagram.com/yourstore"
                disabled={!canEdit}
              />
              <SocialField
                icon={Youtube}
                label="YouTube"
                value={form.storefrontSocial.youtube}
                onChange={(v) => setNested('storefrontSocial', 'youtube', v)}
                placeholder="https://youtube.com/@yourstore"
                disabled={!canEdit}
              />
              <SocialField
                icon={MessageCircle}
                label="TikTok"
                value={form.storefrontSocial.tiktok}
                onChange={(v) => setNested('storefrontSocial', 'tiktok', v)}
                placeholder="https://tiktok.com/@yourstore"
                disabled={!canEdit}
              />
              <SocialField
                icon={Linkedin}
                label="LinkedIn"
                value={form.storefrontSocial.linkedin}
                onChange={(v) => setNested('storefrontSocial', 'linkedin', v)}
                placeholder="https://linkedin.com/company/yourstore"
                disabled={!canEdit}
              />
              <SocialField
                icon={MessageCircle}
                label="WhatsApp (wa.me link)"
                value={form.storefrontSocial.whatsapp}
                onChange={(v) =>
                  setNested('storefrontSocial', 'whatsapp', v)
                }
                placeholder="https://wa.me/8801XXXXXXXXX"
                disabled={!canEdit}
              />
            </div>
          </Section>

          {/* SEO */}
          <Section
            icon={Search}
            title="SEO defaults"
            subtitle="Fallback meta tags applied to every page that doesn't override them. Specific product / category pages auto-generate their own."
          >
            {canEdit && (
              <div className="mb-3">
                <AiSeoDefaultsButton
                  onApply={(s) => {
                    setNested('storefrontSeo', 'title', s.title);
                    setNested('storefrontSeo', 'description', s.description);
                    setNested('storefrontSeo', 'keywords', s.keywords);
                  }}
                />
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Default title">
                <input
                  value={form.storefrontSeo.title}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'title', e.target.value)
                  }
                  placeholder="Your store name — short tagline"
                  maxLength={70}
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Hint>
                  {(form.storefrontSeo.title || '').length}/70 chars (Google
                  truncates beyond 60)
                </Hint>
              </Field>
              <Field label="Default description">
                <input
                  value={form.storefrontSeo.description}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'description', e.target.value)
                  }
                  placeholder="2-sentence summary for search snippets"
                  maxLength={170}
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Hint>
                  {(form.storefrontSeo.description || '').length}/170 chars
                </Hint>
              </Field>
              <Field label="Social preview image (OG image)" className="sm:col-span-2">
                <OgImageInput
                  value={form.storefrontSeo.ogImageUrl}
                  onChange={(v) => setNested('storefrontSeo', 'ogImageUrl', v)}
                  companyLogoUrl={ctxCompany?.logoUrl}
                  disabled={!canEdit}
                />
                <Hint>
                  Used when someone shares your store on Facebook, WhatsApp,
                  Twitter, etc.
                </Hint>
              </Field>
              <Field label="Default keywords (cascade)" className="sm:col-span-2">
                <input
                  value={form.storefrontSeo.keywords}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'keywords', e.target.value)
                  }
                  placeholder="baby toy, kids learning toy bd, montessori, eco-friendly"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Hint>
                  Comma-separated. <strong>Cascades into every product page</strong>{' '}
                  alongside that product's own keywords — so phrases like "baby
                  toy bd" build ranking signal across the whole store. Used in
                  the meta keywords tag and the AI assistant feed (llms.txt).
                </Hint>
              </Field>
              <Field label="Brand name override">
                <input
                  value={form.storefrontSeo.brand}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'brand', e.target.value)
                  }
                  placeholder={ctxCompany?.name || ''}
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Hint>
                  How you want Google + AI assistants to refer to your brand.
                  Defaults to the company name.
                </Hint>
              </Field>
              <Field label="Geo region (ISO)">
                <input
                  value={form.storefrontSeo.geoRegion}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'geoRegion', e.target.value)
                  }
                  placeholder="BD-13"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Hint>
                  ISO 3166-2 code for your primary delivery region (e.g. BD-13
                  for Dhaka). Helps Google scope results to BD shoppers.
                </Hint>
              </Field>
              <Field label="Geo city">
                <input
                  value={form.storefrontSeo.geoCity}
                  onChange={(e) =>
                    setNested('storefrontSeo', 'geoCity', e.target.value)
                  }
                  placeholder="Dhaka"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              <Field label="Default locale">
                <select
                  value={form.storefrontDefaultLocale}
                  onChange={(e) =>
                    setField('storefrontDefaultLocale', e.target.value)
                  }
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="bn">Bangla (default at root)</option>
                  <option value="en">English (default at root)</option>
                </select>
                <Hint>
                  The non-default language is served at /en/ or /bn/ prefix.
                </Hint>
              </Field>
              <Field label="Google Search Console verification">
                <input
                  value={form.storefrontSeo.googleVerification}
                  onChange={(e) =>
                    setNested(
                      'storefrontSeo',
                      'googleVerification',
                      e.target.value,
                    )
                  }
                  placeholder="content value from the meta tag"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
              <Field label="Bing Webmaster verification">
                <input
                  value={form.storefrontSeo.bingVerification}
                  onChange={(e) =>
                    setNested(
                      'storefrontSeo',
                      'bingVerification',
                      e.target.value,
                    )
                  }
                  placeholder="content value from the meta tag"
                  disabled={!canEdit}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
            </div>
          </Section>

          {/* Theme */}
          <Section
            icon={Palette}
            title="Theme colours"
            subtitle="Brand colours for the storefront. Independent from your operator-portal theme."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Primary colour">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.storefrontTheme.primaryColor || '#000000'}
                    onChange={(e) =>
                      setNested('storefrontTheme', 'primaryColor', e.target.value)
                    }
                    disabled={!canEdit}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700"
                  />
                  <input
                    value={form.storefrontTheme.primaryColor}
                    onChange={(e) =>
                      setNested('storefrontTheme', 'primaryColor', e.target.value)
                    }
                    placeholder="#0ea5e9 (leave empty for default)"
                    disabled={!canEdit}
                    className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </Field>
              <Field label="Accent colour">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.storefrontTheme.accentColor || '#000000'}
                    onChange={(e) =>
                      setNested('storefrontTheme', 'accentColor', e.target.value)
                    }
                    disabled={!canEdit}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700"
                  />
                  <input
                    value={form.storefrontTheme.accentColor}
                    onChange={(e) =>
                      setNested('storefrontTheme', 'accentColor', e.target.value)
                    }
                    placeholder="#f43f5e"
                    disabled={!canEdit}
                    className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </Field>
            </div>
          </Section>

          {/* Save bar */}
          <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-end gap-2 border-t border-slate-200 bg-white/90 px-4 py-3 backdrop-blur sm:rounded-t-2xl dark:border-slate-800 dark:bg-slate-900/90">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !canEdit}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 disabled:opacity-60"
            >
              {busy ? <Spinner size={14} /> : <Save size={14} />}
              Save storefront settings
            </button>
          </div>
        </form>
      )}
    </>
  );
}

function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <section className="glass rounded-2xl p-5 shadow-sm">
      <div className="mb-3 flex items-start gap-2">
        <div className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
          <Icon size={14} />
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {title}
          </h3>
          {subtitle && (
            <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children, className = '' }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function Hint({ children }) {
  return (
    <span className="text-[10px] text-slate-500">{children}</span>
  );
}

function SocialField({ icon: Icon, label, value, onChange, placeholder, disabled }) {
  return (
    <Field label={label}>
      <div className="relative">
        <Icon
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </div>
    </Field>
  );
}

// AI button for the SEO defaults — generates a store-wide title /
// description / keywords from the brand + location, then fills the form.
function AiSeoDefaultsButton({ onApply }) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  async function generate() {
    setLoading(true);
    try {
      const { suggestion } = await suggestStoreSeoDefaults();
      onApply(suggestion);
      toast.success('SEO defaults generated — review and Save.');
    } catch (err) {
      toast.error(err.response?.data?.error || 'AI generation failed.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <button
      type="button"
      onClick={generate}
      disabled={loading}
      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
    >
      {loading ? <Spinner size={12} /> : <Sparkles size={13} />}
      Generate with AI
    </button>
  );
}
