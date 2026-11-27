import mongoose from 'mongoose';
import { encryptSecret, decryptSecret } from '../utils/crypto.js';

// Encrypted secrets are stored as `v1:<iv>:<tag>:<ct>` strings via the
// crypto util. The setter encrypts on assignment so plaintext never lands
// in the DB; getters intentionally return the cipher (not the plaintext) —
// callers call `decryptCreds()` explicitly to surface plaintext.
const cryptoSet = (v) => (v == null || v === '' ? '' : encryptSecret(v));

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    logoUrl: { type: String, default: '' },
    faviconUrl: { type: String, default: '' },
    isActive: { type: Boolean, default: true },

    // Store contact info — printed on the invoice header so customers
    // know where the package shipped from. Both fields are optional;
    // when empty the invoice falls back to just the company name + URL.
    storeAddress: { type: String, default: '' },
    storePhone: { type: String, default: '' },

    // Internal "new order received" alert email. Whenever a new order
    // arrives (storefront poll OR portal create), a rich HTML summary is
    // sent to this address: order details, items with images, customer
    // segment / star rating / repeat-buyer status. Operator sets it from
    // the Company Profile page. Empty = feature off, no alert sent.
    internalOrderAlertEmail: { type: String, default: '' },

    // Theme / appearance preferences scoped to this tenant. Stores the
    // chosen preset, per-token colour overrides (light + dark), each
    // component's design pick, and toast position. Shared across all
    // users of the company.
    //   { theme, presetId, overrides: { light, dark },
    //     componentDesigns: { sidebar, topbar, ... },
    //     toastPosition }
    appearance: { type: mongoose.Schema.Types.Mixed, default: {} },

    // WooCommerce
    wooUrl: { type: String, default: '' },
    wooConsumerKey: { type: String, default: '', set: cryptoSet },
    wooConsumerSecret: { type: String, default: '', set: cryptoSet },
    wooVersion: { type: String, default: 'wc/v3' },

    // ── AI providers ─────────────────────────────────────────────
    // Per-company API keys for AI-assisted SEO + business analysis.
    // Anthropic is the primary provider; Groq is a free alternative.
    // Encrypted at rest like every other secret.
    anthropicApiKey: { type: String, default: '', set: cryptoSet },
    groqApiKey: { type: String, default: '', set: cryptoSet },
    // Optional model override for the active provider (e.g.
    // 'claude-sonnet-4-6' or a Groq model). Blank = sensible default; an
    // unavailable model is swapped for one the key can use. Not a secret,
    // stored as plaintext.
    aiModel: { type: String, default: '' },
    // Optional Google PageSpeed Insights API key (free) for richer
    // speed data + higher rate limits. Not secret-sensitive but kept
    // encrypted for consistency.
    pagespeedApiKey: { type: String, default: '', set: cryptoSet },
    // Merchant's primary market location, used to tailor AI SEO/local
    // suggestions (e.g. "Dhaka, Bangladesh").
    seoLocation: { type: String, default: '' },

    // ── Server-side conversion tracking ────────────────────────────
    // Fires the `purchase` event directly from the backend right after
    // an order is created, independent of whether the shopper's browser
    // ever ran the client-side pixel (closed tab, ad blocker, JS error).
    // Deduplicated against the client-side event via a shared event id
    // (the order id) — see backend/src/services/serverSideConversions.service.js.
    // These are write-capable credentials for the MERCHANT's OWN ad
    // accounts — same sensitivity tier as Woo/Pathao, encrypted at rest.
    ga4MeasurementId: { type: String, default: '' }, // "G-XXXXXXXXXX" — not secret
    ga4ApiSecret: { type: String, default: '', set: cryptoSet },
    metaCapiAccessToken: { type: String, default: '', set: cryptoSet },
    tiktokEventsApiAccessToken: { type: String, default: '', set: cryptoSet },

    // ── Data mirror ──────────────────────────────────────────────
    // When true (and config.mirror.readFromDb is on), the portal +
    // storefront read this company's products/orders/etc from the
    // local DB mirror instead of live WooCommerce/Pathao. Flipped on
    // per-company AFTER an initial backfill has populated the mirror.
    mirrorEnabled: { type: Boolean, default: false },
    // Where product/category images are served FROM on the portal +
    // storefront:
    //   · 'server'    — our own server (uploads/<slug>/products/…), the
    //                   mirrored copies. Independent of WordPress uptime.
    //   · 'wordpress' — the original WooCommerce/WordPress image URLs.
    // Only affects images; data source is governed separately by
    // mirrorEnabled. Default 'server' so a synced mirror serves its own
    // images; falls back to the WordPress URL automatically if a given
    // image hasn't been downloaded yet.
    imageSource: {
      type: String,
      enum: ['server', 'wordpress'],
      default: 'server',
    },
    // Last time a full/incremental mirror sync completed (display only).
    mirrorLastSyncedAt: { type: Date, default: null },
    // ── WooCommerce / WordPress master switch ────────────────────
    // When true, this company is FULLY STANDALONE: WooCommerce and
    // WordPress are disconnected. The DB mirror becomes the single
    // source of truth — reads come from the mirror, writes save to
    // MongoDB ONLY (never queued for Woo replay), the Woo→DB sync
    // scheduler skips this company, and every live Woo/WP/webhook call
    // is a no-op. Like `emailEnabled`, this is the operator's master
    // on/off for the integration. Guarded in the controller so it can
    // only be turned on once the mirror has been populated.
    wooDisconnected: { type: Boolean, default: false },
    // HMAC secrets used to verify inbound WC / Pathao webhooks. Auto-
    // generated on first sync if blank. Encrypted at rest.
    wooWebhookSecret: { type: String, default: '', set: cryptoSet },
    pathaoWebhookSecret: { type: String, default: '', set: cryptoSet },

    // SHA-256 hash of the per-company "agent" API key (see utils/crypto.js
    // hashApiKey + middleware/requireAgentKey.js) — grants a trusted external
    // caller (delivery partner, support tool) read access to this company's
    // orders via /api/agent/*, without a portal login. Deliberately a hash,
    // not encryptSecret/cryptoSet: the plaintext key is shown ONCE at
    // generation time (backend/src/scripts/agentApiKey.js) and never stored,
    // so even a full DB leak can't recover a usable key. `select: false`
    // keeps it out of normal Company reads/API responses; the auth
    // middleware explicitly selects it to compare.
    agentApiKeyHash: { type: String, default: '', select: false, index: true },

    // WordPress (for media uploads)
    wpUsername: { type: String, default: '' },
    wpAppPassword: { type: String, default: '', set: cryptoSet },

    // Pathao
    pathaoBaseUrl: {
      type: String,
      default: 'https://api-hermes.pathao.com',
    },
    pathaoClientId: { type: String, default: '', set: cryptoSet },
    pathaoClientSecret: { type: String, default: '', set: cryptoSet },
    pathaoUsername: { type: String, default: '' },
    pathaoPassword: { type: String, default: '', set: cryptoSet },
    pathaoStoreId: { type: String, default: '' },

    // Steadfast
    steadfastBaseUrl: {
      type: String,
      default: 'https://portal.packzy.com/api/v1',
    },
    steadfastApiKey: { type: String, default: '', set: cryptoSet },
    steadfastSecretKey: { type: String, default: '', set: cryptoSet },

    // Per-company default courier for the OrderDrawer ship form. Per-order
    // override always wins; blank means "no default set yet" so a company
    // with only one courier configured doesn't need to touch this.
    defaultCourier: {
      type: String,
      enum: ['pathao', 'steadfast', ''],
      default: '',
    },

    // Woo meta keys
    costMetaKey: { type: String, default: '_wc_cog_cost' },
    pathaoConsignmentMetaKey: {
      type: String,
      default: '_pathao_consignment_id',
    },

    // Per-company knobs
    lowStockThreshold: { type: Number, default: 5 },

    // ── Delivery / shipping rates ────────────────────────────────
    // Flat delivery charge by zone (the standard BD model). Drives the
    // storefront checkout, the order's shipping_lines, and everything that
    // renders the delivery charge (invoice / emails / order modal). Editable
    // from the portal store settings. Defaults match the historical flat
    // rates (Inside Dhaka 80৳, Outside Dhaka 120৳).
    shippingInsideDhaka: { type: Number, default: 80 },
    shippingOutsideDhaka: { type: Number, default: 120 },

    // ── Email / SMTP ─────────────────────────────────────────────
    emailEnabled: { type: Boolean, default: false }, // master switch
    smtpHost: { type: String, default: '' },
    smtpPort: { type: Number, default: 587 },
    smtpSecure: { type: Boolean, default: false }, // true = TLS on 465; false = STARTTLS on 587
    smtpUser: { type: String, default: '' },
    smtpPassword: { type: String, default: '', set: cryptoSet },
    emailFromName: { type: String, default: '' },
    emailFromAddress: { type: String, default: '' },
    emailReplyTo: { type: String, default: '' },

    // ── WhatsApp Business ────────────────────────────────────────
    // Provider-agnostic — start with Meta Cloud API (`meta_cloud`). The
    // actual send path is stubbed in automation.service; storing config
    // here so the operator can wire it up once a provider is in place.
    whatsappEnabled: { type: Boolean, default: false },
    whatsappProvider: {
      type: String,
      enum: ['meta_cloud', 'twilio', ''],
      default: '',
    },
    whatsappPhoneNumberId: { type: String, default: '' },
    whatsappAccessToken: { type: String, default: '', set: cryptoSet },
    whatsappBusinessAccountId: { type: String, default: '' },
    whatsappFromNumber: { type: String, default: '' },

    // ── Facebook Messenger ───────────────────────────────────────
    facebookEnabled: { type: Boolean, default: false },
    facebookPageId: { type: String, default: '' },
    facebookPageAccessToken: { type: String, default: '', set: cryptoSet },
    facebookAppId: { type: String, default: '' },
    facebookAppSecret: { type: String, default: '', set: cryptoSet },

    // ── Facebook Ads (Marketing API) ───────────────────────────────
    // A separate OAuth grant from the Messenger token above, but reuses
    // the SAME facebookAppId/facebookAppSecret as the OAuth client — one
    // Facebook App can hold both the Messenger product and the Marketing
    // API product. See services/facebookAds.service.js + the connect
    // flow in controllers/facebookAds.controller.js.
    facebookAdsAccessToken: { type: String, default: '', set: cryptoSet }, // long-lived user token, ads_read scope
    facebookAdsTokenExpiresAt: { type: Date, default: null }, // ~60 days after connect
    facebookAdsAccountId: { type: String, default: '' }, // "act_<id>" — chosen from /me/adaccounts
    facebookAdsAccountName: { type: String, default: '' },
    facebookAdsConnectedAt: { type: Date, default: null },
    // Ad spend is billed in the ad ACCOUNT's currency, but the dashboard's
    // expenses and profit are in ৳. When the account isn't BDT this is the
    // merchant's own rate (৳ per 1 unit of that currency — their card/bank
    // rate, which is never the mid-market one). 0 = not set: spend is then
    // left out of expenses rather than added in the wrong currency.
    facebookAdsFxRate: { type: Number, default: 0, min: 0 },
    // Whether the dashboard adds Meta ad spend to Total Expenses / Net
    // Profit. Off-switch for merchants who already log the same spend by
    // hand under Expenses → Marketing (it would be counted twice).
    facebookAdsCountAsExpense: { type: Boolean, default: true },

    // ── SMS Gateway ──────────────────────────────────────────────
    // Provider-agnostic — operator picks one of the presets or a
    // custom HTTP gateway. Send path lives in messaging.service.js
    // and currently scaffolds (logs) when no provider is configured.
    smsEnabled: { type: Boolean, default: false },
    smsProvider: {
      type: String,
      enum: ['bulksmsbd', 'ssl_wireless', 'alpha_sms', 'twilio', 'custom_http', ''],
      default: '',
    },
    smsApiBaseUrl: { type: String, default: '' }, // for custom_http
    smsApiKey: { type: String, default: '', set: cryptoSet },
    smsApiSecret: { type: String, default: '', set: cryptoSet },
    smsSenderId: { type: String, default: '' }, // brand / short code
    smsFromNumber: { type: String, default: '' }, // for Twilio etc.

    // ── Instagram Direct ─────────────────────────────────────────
    // Instagram messaging uses the same Meta Graph endpoints as the
    // linked Facebook page. Store the IG Business Account ID + token.
    instagramEnabled: { type: Boolean, default: false },
    instagramAccountId: { type: String, default: '' }, // IG-scoped user id
    instagramAccessToken: { type: String, default: '', set: cryptoSet },
    instagramLinkedPageId: { type: String, default: '' }, // linked FB Page id

    // ── Storefront (customer-facing ecom) ────────────────────────
    // Drives the public Next.js storefront mounted on the tenant's
    // subdomain (and any verified custom domains). Each tenant gets
    // these fields filled in via the portal's "Storefront settings"
    // page. Leaving `storefrontEnabled: false` keeps the storefront
    // dark — the public API endpoints return 404 so a half-set-up
    // tenant doesn't accidentally leak product data on Google.
    storefrontEnabled: { type: Boolean, default: false },
    // Short marketing line shown on the home hero. Plain text, no HTML.
    storefrontTagline: { type: String, default: '' },
    // Hero banner image URL — uploaded via the same /uploads/branding
    // pipeline as the logo so we get a consistent host.
    storefrontHeroBannerUrl: { type: String, default: '' },
    // Long-form About content — TipTap-generated HTML (the same
    // editor used for email templates). Server-rendered straight
    // into the About page so Google indexes the content.
    storefrontAboutContent: { type: String, default: '' },
    // Contact info shown on /contact + footer. Strings are kept
    // separate so the storefront layout can format them per locale.
    storefrontContactEmail: { type: String, default: '' },
    storefrontContactPhone: { type: String, default: '' },
    storefrontContactAddress: { type: String, default: '' },
    // Social profile URLs — used in the footer + Organization JSON-LD
    // so search engines link the storefront to its social presence.
    storefrontSocial: {
      type: new mongoose.Schema(
        {
          facebook: { type: String, default: '' },
          instagram: { type: String, default: '' },
          youtube: { type: String, default: '' },
          tiktok: { type: String, default: '' },
          linkedin: { type: String, default: '' },
          whatsapp: { type: String, default: '' }, // wa.me URL
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    // Per-tenant SEO defaults applied as fallbacks when a specific
    // page doesn't override them. Title + description show up in
    // search snippets; ogImage powers WhatsApp / Facebook previews.
    storefrontSeo: {
      type: new mongoose.Schema(
        {
          title: { type: String, default: '' },
          description: { type: String, default: '' },
          ogImageUrl: { type: String, default: '' },
          // Comma-separated keywords. Cascaded into every product page
          // ALONGSIDE that product's own keywords (per merchant choice
          // — see Storefront Settings). Concretely: search engines and
          // AI assistants see "<product keywords>, <tenant defaults>"
          // on every product, so phrases like "baby toy bd" become
          // store-wide ranking signals.
          keywords: { type: String, default: '' },
          // Geo targeting hint — when set, all storefront pages add
          // <meta name="geo.region" content="BD-XX"> and similar tags
          // so Google scopes the store to the right market.
          geoRegion: { type: String, default: '' },
          geoCity: { type: String, default: '' },
          // Site-wide brand name override. Defaults to company name
          // when blank — useful when the legal name differs from how
          // they want to be cited by AI / Google ("BrainyBox" vs
          // "BrainyBox BD Pvt. Ltd.").
          brand: { type: String, default: '' },
          // Google Search Console / Bing Webmaster verification
          // tokens. Operator pastes the tag value here; we render the
          // matching <meta name="..."> on the storefront root.
          googleVerification: { type: String, default: '' },
          bingVerification: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    // Google Tag Manager + GA4 ecommerce event tracking — everything
    // configured on the portal's "Tracking & Analytics" tab. Kept as its
    // own top-level field (not nested under storefrontSeo) since it's a
    // distinct concern with its own save flow. Per-tenant: each merchant
    // has their own GTM container, so the ID must never be hardcoded on
    // the storefront. Blank googleTagManagerId = no GTM script rendered
    // at all for that store, regardless of the event toggles below.
    storefrontTracking: {
      type: new mongoose.Schema(
        {
          googleTagManagerId: { type: String, default: '' },
          // Meta (Facebook/Instagram) Pixel ID — loaded directly via the
          // standard fbq() base script (not routed through GTM), so it
          // keeps working even if the merchant's GTM container is
          // misconfigured or absent. Same ecommerce events already built
          // for GA4 are translated to Meta's event names/shapes.
          metaPixelId: { type: String, default: '' },
          // TikTok Pixel ID — same direct-load rationale as Meta above.
          tiktokPixelId: { type: String, default: '' },
          // Per-event on/off — all default ON so a merchant who just
          // pastes a GTM ID gets full funnel tracking immediately, with
          // the option to turn specific events off (e.g. a merchant who
          // doesn't want page_view spamming their dataLayer alongside a
          // separate analytics tool). Keys mirror storefront/lib/ga4.ts's
          // event names 1:1. Applies to GA4 AND the Meta/TikTok pixels —
          // one on/off per event, not per destination.
          events: {
            type: new mongoose.Schema(
              {
                page_view: { type: Boolean, default: true },
                view_item_list: { type: Boolean, default: true },
                view_item: { type: Boolean, default: true },
                add_to_cart: { type: Boolean, default: true },
                remove_from_cart: { type: Boolean, default: true },
                view_cart: { type: Boolean, default: true },
                begin_checkout: { type: Boolean, default: true },
                add_payment_info: { type: Boolean, default: true },
                purchase: { type: Boolean, default: true },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
          // Google Consent Mode v2 — gates ad-personalization / analytics
          // storage on visitor consent. `bannerEnabled` shows the cookie
          // banner on the storefront; the two `default*` fields set what
          // Consent Mode assumes BEFORE the visitor answers (Google's
          // documented default is 'denied' for regions with consent
          // requirements — we default analytics to granted since BD has
          // no GDPR-style mandate, but ad-personalization stays denied
          // until explicit consent, matching Google's own guidance for
          // ad platforms increasingly expecting Consent Mode signals).
          consent: {
            type: new mongoose.Schema(
              {
                bannerEnabled: { type: Boolean, default: true },
                defaultAnalyticsStorage: {
                  type: String,
                  enum: ['granted', 'denied'],
                  default: 'granted',
                },
                defaultAdStorage: {
                  type: String,
                  enum: ['granted', 'denied'],
                  default: 'denied',
                },
              },
              { _id: false },
            ),
            default: () => ({}),
          },
          // Enhanced Conversions / Conversions API — when on, the purchase
          // event includes SHA-256 hashed customer email + phone so Google
          // Ads / Meta can match orders to ad clicks even when browser
          // tracking (3rd-party cookies, ITP, etc.) can't. Off by default:
          // it's an extra data-sharing step the merchant should opt into
          // deliberately, not something silently enabled by pasting a
          // Pixel ID.
          enhancedConversions: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    // The "add to cart → discount popup" lead-capture feature. `enabled`
    // is the merchant's on/off switch; headline/subheadline are the
    // popup's copy. The actual discount comes from whichever Coupon has
    // isPopupOffer:true (see coupon.model.js) — not stored here, so
    // changing the offer is just editing that coupon, no popup-settings
    // save needed.
    leadCapturePopup: {
      type: new mongoose.Schema(
        {
          enabled: { type: Boolean, default: false },
          headline: { type: String, default: '' },
          subheadline: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
    // Default language for the storefront. Operator can override.
    // Drives the Next.js locale routing — 'bn' makes the storefront
    // serve Bangla at the root with /en/... for English; 'en' flips it.
    storefrontDefaultLocale: {
      type: String,
      enum: ['bn', 'en'],
      default: 'bn',
    },
    // Hex colour overrides for the storefront — independent from the
    // portal's `appearance` theme so the merchant can brand their
    // shop without changing the operator UI. Blank values fall back
    // to the storefront's default neutral palette.
    storefrontTheme: {
      type: new mongoose.Schema(
        {
          primaryColor: { type: String, default: '' }, // e.g. "#0ea5e9"
          accentColor: { type: String, default: '' },
        },
        { _id: false },
      ),
      default: () => ({}),
    },

    // ── Cart follow-up templates (portal Carts page → Settings) ──
    // Blank/absent falls back to DEFAULT_CART_FOLLOWUP_SETTINGS in
    // services/cartFollowUp.service.js, so a company that never opens
    // the drawer still has a working Bangla template.
    cartFollowUpSettings: {
      type: new mongoose.Schema(
        {
          // When set, the follow-up email is rendered from this saved
          // EmailTemplate and emailSubject/emailBody below are ignored.
          // Null = use the inline subject/body (or the Bangla defaults).
          emailTemplateId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'EmailTemplate',
            default: null,
          },
          emailSubject: { type: String, default: '' },
          emailBody: { type: String, default: '' },
          whatsappMessage: { type: String, default: '' },
          // The ONE automation (trigger cart_abandoned) whose progress the
          // Carts list's "Recovery" column tracks per shopper. Separate
          // from emailTemplateId above — that's copy for a human operator's
          // one-off "Follow up" click; this is which scheduled sequence
          // the page visualizes. Null = no automation attached yet, column
          // shows nothing.
          automationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Automation',
            default: null,
          },
        },
        { _id: false },
      ),
      default: () => ({}),
    },

    // ── Customer settings (segment thresholds + auto-tag rules + custom tags) ──
    customerSettings: {
      type: new mongoose.Schema(
        {
          // Lifetime-spend minimums that define each tier. Anything below
          // silverMin is bronze.
          silverMin: { type: Number, default: 5000 },
          goldMin: { type: Number, default: 20000 },
          platinumMin: { type: Number, default: 50000 },
          // Auto-tag thresholds
          repeatMinOrders: { type: Number, default: 2 },
          highCancelRate: { type: Number, default: 0.3 }, // 30%
          highCancelMinOrders: { type: Number, default: 3 },
          atRiskDays: { type: Number, default: 90 },
          atRiskMinOrders: { type: Number, default: 2 },
          // Star rating thresholds — each tier requires both minimums to
          // hold. Spend thresholds are derived from segment thresholds.
          fiveStarMinOrders: { type: Number, default: 10 },
          fiveStarMaxCancelRate: { type: Number, default: 0.1 }, // 10%
          fourStarMinOrders: { type: Number, default: 5 },
          fourStarMaxCancelRate: { type: Number, default: 0.2 }, // 20%
          threeStarMinOrders: { type: Number, default: 2 },
          // 1-star penalty for chronic cancellers.
          penaltyMinOrders: { type: Number, default: 3 },
          penaltyMinCancelRate: { type: Number, default: 0.5 }, // 50%
          // Operator-defined labels (no rule engine — these are surfaced
          // as quick-apply chips in the customer drawer's Tags tab).
          customTags: {
            type: [
              new mongoose.Schema(
                {
                  name: { type: String, required: true, trim: true },
                  description: { type: String, default: '' },
                  color: {
                    type: String,
                    enum: [
                      'slate',
                      'rose',
                      'amber',
                      'emerald',
                      'sky',
                      'indigo',
                      'violet',
                      'fuchsia',
                      'teal',
                    ],
                    default: 'slate',
                  },
                },
                { _id: true, timestamps: false },
              ),
            ],
            default: [],
          },
        },
        { _id: false },
      ),
      default: () => ({}),
    },
  },
  { timestamps: true },
);

companySchema.methods.decryptCreds = function () {
  const safeDecrypt = (v) => {
    try {
      return decryptSecret(v);
    } catch {
      return '';
    }
  };
  return {
    wooUrl: this.wooUrl,
    wooConsumerKey: safeDecrypt(this.wooConsumerKey),
    wooConsumerSecret: safeDecrypt(this.wooConsumerSecret),
    wooVersion: this.wooVersion,
    wpUsername: this.wpUsername,
    wpAppPassword: safeDecrypt(this.wpAppPassword),
    pathaoBaseUrl: this.pathaoBaseUrl,
    pathaoClientId: safeDecrypt(this.pathaoClientId),
    pathaoClientSecret: safeDecrypt(this.pathaoClientSecret),
    pathaoUsername: this.pathaoUsername,
    pathaoPassword: safeDecrypt(this.pathaoPassword),
    pathaoStoreId: this.pathaoStoreId,
    steadfastBaseUrl: this.steadfastBaseUrl,
    steadfastApiKey: safeDecrypt(this.steadfastApiKey),
    steadfastSecretKey: safeDecrypt(this.steadfastSecretKey),
    defaultCourier: this.defaultCourier,
    costMetaKey: this.costMetaKey,
    pathaoConsignmentMetaKey: this.pathaoConsignmentMetaKey,
    lowStockThreshold: this.lowStockThreshold,
    smtpHost: this.smtpHost,
    smtpPort: this.smtpPort,
    smtpSecure: this.smtpSecure,
    smtpUser: this.smtpUser,
    smtpPassword: safeDecrypt(this.smtpPassword),
    emailFromName: this.emailFromName,
    emailFromAddress: this.emailFromAddress,
    emailReplyTo: this.emailReplyTo,
    emailEnabled: this.emailEnabled,
    whatsappEnabled: this.whatsappEnabled,
    whatsappProvider: this.whatsappProvider,
    whatsappPhoneNumberId: this.whatsappPhoneNumberId,
    whatsappAccessToken: safeDecrypt(this.whatsappAccessToken),
    whatsappBusinessAccountId: this.whatsappBusinessAccountId,
    whatsappFromNumber: this.whatsappFromNumber,
    facebookEnabled: this.facebookEnabled,
    facebookPageId: this.facebookPageId,
    facebookPageAccessToken: safeDecrypt(this.facebookPageAccessToken),
    facebookAppId: this.facebookAppId,
    facebookAppSecret: safeDecrypt(this.facebookAppSecret),
    facebookAdsAccessToken: safeDecrypt(this.facebookAdsAccessToken),
    smsEnabled: this.smsEnabled,
    smsProvider: this.smsProvider,
    smsApiBaseUrl: this.smsApiBaseUrl,
    smsApiKey: safeDecrypt(this.smsApiKey),
    smsApiSecret: safeDecrypt(this.smsApiSecret),
    smsSenderId: this.smsSenderId,
    smsFromNumber: this.smsFromNumber,
    instagramEnabled: this.instagramEnabled,
    instagramAccountId: this.instagramAccountId,
    instagramAccessToken: safeDecrypt(this.instagramAccessToken),
    instagramLinkedPageId: this.instagramLinkedPageId,
    anthropicApiKey: safeDecrypt(this.anthropicApiKey),
    groqApiKey: safeDecrypt(this.groqApiKey),
    pagespeedApiKey: safeDecrypt(this.pagespeedApiKey),
    ga4MeasurementId: this.ga4MeasurementId,
    ga4ApiSecret: safeDecrypt(this.ga4ApiSecret),
    metaCapiAccessToken: safeDecrypt(this.metaCapiAccessToken),
    tiktokEventsApiAccessToken: safeDecrypt(this.tiktokEventsApiAccessToken),
  };
};

// Public-safe JSON: never expose the encrypted secrets, but report which
// ones are set so the UI can show "configured / not configured" badges.
companySchema.methods.toJSON = function () {
  const o = this.toObject();
  return {
    id: o._id.toString(),
    name: o.name,
    slug: o.slug,
    logoUrl: o.logoUrl,
    faviconUrl: o.faviconUrl,
    isActive: o.isActive,
    storeAddress: o.storeAddress || '',
    storePhone: o.storePhone || '',
    internalOrderAlertEmail: o.internalOrderAlertEmail || '',
    appearance: o.appearance || {},
    wooUrl: o.wooUrl,
    wooConsumerKeySet: !!o.wooConsumerKey,
    wooConsumerSecretSet: !!o.wooConsumerSecret,
    wooVersion: o.wooVersion,
    // AI providers — never expose keys; report which are set.
    anthropicApiKeySet: !!o.anthropicApiKey,
    groqApiKeySet: !!o.groqApiKey,
    pagespeedApiKeySet: !!o.pagespeedApiKey,
    aiModel: o.aiModel || '',
    seoLocation: o.seoLocation || '',
    // Server-side conversion tracking — never expose the secrets, only
    // whether each is configured.
    ga4MeasurementId: o.ga4MeasurementId || '',
    ga4ApiSecretSet: !!o.ga4ApiSecret,
    metaCapiAccessTokenSet: !!o.metaCapiAccessToken,
    tiktokEventsApiAccessTokenSet: !!o.tiktokEventsApiAccessToken,
    mirrorEnabled: !!o.mirrorEnabled,
    imageSource: o.imageSource || 'server',
    mirrorLastSyncedAt: o.mirrorLastSyncedAt || null,
    // WooCommerce/WordPress master switch. true = fully standalone.
    wooDisconnected: o.wooDisconnected === true,
    wpUsername: o.wpUsername,
    wpAppPasswordSet: !!o.wpAppPassword,
    pathaoBaseUrl: o.pathaoBaseUrl,
    pathaoClientIdSet: !!o.pathaoClientId,
    pathaoClientSecretSet: !!o.pathaoClientSecret,
    pathaoUsername: o.pathaoUsername,
    pathaoPasswordSet: !!o.pathaoPassword,
    pathaoStoreId: o.pathaoStoreId,
    steadfastBaseUrl: o.steadfastBaseUrl,
    steadfastApiKeySet: !!o.steadfastApiKey,
    steadfastSecretKeySet: !!o.steadfastSecretKey,
    defaultCourier: o.defaultCourier || '',
    costMetaKey: o.costMetaKey,
    pathaoConsignmentMetaKey: o.pathaoConsignmentMetaKey,
    lowStockThreshold: o.lowStockThreshold,
    // Delivery rates (editable in store settings).
    shippingInsideDhaka:
      typeof o.shippingInsideDhaka === 'number' ? o.shippingInsideDhaka : 80,
    shippingOutsideDhaka:
      typeof o.shippingOutsideDhaka === 'number' ? o.shippingOutsideDhaka : 120,
    // Email / SMTP — never expose the encrypted password; just a "set" flag.
    emailEnabled: o.emailEnabled === true,
    smtpHost: o.smtpHost,
    smtpPort: o.smtpPort,
    smtpSecure: o.smtpSecure === true,
    smtpUser: o.smtpUser,
    smtpPasswordSet: !!o.smtpPassword,
    emailFromName: o.emailFromName,
    emailFromAddress: o.emailFromAddress,
    emailReplyTo: o.emailReplyTo,
    // WhatsApp — never expose token; just a "set" flag
    whatsappEnabled: o.whatsappEnabled === true,
    whatsappProvider: o.whatsappProvider,
    whatsappPhoneNumberId: o.whatsappPhoneNumberId,
    whatsappAccessTokenSet: !!o.whatsappAccessToken,
    whatsappBusinessAccountId: o.whatsappBusinessAccountId,
    whatsappFromNumber: o.whatsappFromNumber,
    // Facebook — token + app secret stay encrypted
    facebookEnabled: o.facebookEnabled === true,
    facebookPageId: o.facebookPageId,
    facebookPageAccessTokenSet: !!o.facebookPageAccessToken,
    facebookAppId: o.facebookAppId,
    facebookAppSecretSet: !!o.facebookAppSecret,
    // SMS — never expose api key/secret
    smsEnabled: o.smsEnabled === true,
    smsProvider: o.smsProvider,
    smsApiBaseUrl: o.smsApiBaseUrl,
    smsApiKeySet: !!o.smsApiKey,
    smsApiSecretSet: !!o.smsApiSecret,
    smsSenderId: o.smsSenderId,
    smsFromNumber: o.smsFromNumber,
    // Instagram — never expose token
    instagramEnabled: o.instagramEnabled === true,
    instagramAccountId: o.instagramAccountId,
    instagramAccessTokenSet: !!o.instagramAccessToken,
    instagramLinkedPageId: o.instagramLinkedPageId,
    customerSettings: o.customerSettings,
    cartFollowUpSettings: o.cartFollowUpSettings,
    // Storefront — all public-safe (no secrets here)
    storefrontEnabled: o.storefrontEnabled === true,
    storefrontTagline: o.storefrontTagline || '',
    storefrontHeroBannerUrl: o.storefrontHeroBannerUrl || '',
    storefrontAboutContent: o.storefrontAboutContent || '',
    storefrontContactEmail: o.storefrontContactEmail || '',
    storefrontContactPhone: o.storefrontContactPhone || '',
    storefrontContactAddress: o.storefrontContactAddress || '',
    storefrontSocial: o.storefrontSocial || {},
    storefrontSeo: o.storefrontSeo || {},
    storefrontDefaultLocale: o.storefrontDefaultLocale || 'bn',
    storefrontTheme: o.storefrontTheme || {},
    // GTM/GA4/Meta/TikTok pixel ids + event toggles + consent settings —
    // all public-safe (no secrets in this sub-document; the actual API
    // secrets live in the separate top-level *Set-flagged fields above).
    storefrontTracking: o.storefrontTracking || {},
    leadCapturePopup: o.leadCapturePopup || {},
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  };
};

export const Company = mongoose.model('Company', companySchema);
