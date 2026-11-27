// Step-by-step setup instructions shown in the Tracking & Analytics
// setup guide modal. Pure content — keep this in sync with the actual
// field keys in TrackingSettings.jsx / the Company model's
// storefrontTracking sub-schema + top-level server-side credential
// fields (backend/src/models/company.model.js).

export const SETUP_GUIDES = [
  {
    key: 'gtm',
    title: 'Google Tag Manager',
    fields: ['googleTagManagerId'],
    steps: [
      'Go to tagmanager.google.com and sign in with your Google account.',
      'Click "Create Account". Enter your store name as the Account Name.',
      'For "Container name" enter your store\'s domain (e.g. mystore.com), pick "Web" as the target platform, then click Create.',
      'Accept the Terms of Service.',
      'You\'ll land on a screen showing your container ID at the top — it looks like GTM-XXXXXXX.',
      'Copy that ID and paste it into the "GTM container ID" field below.',
    ],
  },
  {
    key: 'ga4',
    title: 'Google Analytics 4 (GA4)',
    fields: ['ga4MeasurementId', 'ga4ApiSecret'],
    steps: [
      'Go to analytics.google.com and sign in.',
      'Click Admin (gear icon, bottom left) → under the "Property" column click "Create Property". Enter your store name, timezone (Asia/Dhaka), and currency (BDT).',
      'When asked for a data stream, choose "Web", enter your storefront URL, and click "Create stream".',
      'On the stream details page, copy the "Measurement ID" (looks like G-XXXXXXXXXX) — paste it into "GA4 Measurement ID" below.',
      'For server-side tracking: still on the stream details page, scroll down to "Measurement Protocol API secrets" → click it → "Create".',
      'Give it any nickname (e.g. "BrainyBox server") and click Create — copy the "Secret value" shown and paste it into "GA4 API secret" below.',
      'Inside GTM (see the GTM guide), add a "Google Tag: GA4 Configuration" tag using this Measurement ID, triggered on "All Pages", to finish connecting GTM → GA4.',
    ],
  },
  {
    key: 'meta',
    title: 'Meta Pixel (Facebook & Instagram)',
    fields: ['metaPixelId', 'metaCapiAccessToken'],
    steps: [
      'Go to business.facebook.com/events_manager2 and sign in with the Facebook account that manages your ad account.',
      'Click the green "+ Connect Data Sources" button → choose "Web" → "Meta Pixel" → Connect.',
      'Name your pixel (your store name) and enter your storefront URL, then click Continue.',
      'You can skip the "Check for existing setup" and installation steps — we install it for you here.',
      'Go to Events Manager → click your pixel → "Settings" tab. Your Pixel ID is shown at the top of the page (a 15-16 digit number). Paste it into "Meta Pixel ID" below.',
      'For server-side tracking: still in Settings, scroll to "Conversions API" → click "Generate access token" → copy the token shown ONCE (it won\'t be shown again) and paste it into "Meta Conversions API access token" below.',
    ],
  },
  {
    key: 'tiktok',
    title: 'TikTok Pixel',
    fields: ['tiktokPixelId', 'tiktokEventsApiAccessToken'],
    steps: [
      'Go to ads.tiktok.com and sign in (create a free TikTok for Business account if you don\'t have one).',
      'Go to Assets (top menu) → "Events" → "Web Events" → click "Manage" or "Set up web events".',
      'Choose "TikTok Pixel", name it after your store, and select "Manually install pixel code" (we handle the install — you just need the ID).',
      'Your Pixel ID is shown on this page (starts with "C", followed by letters/numbers). Paste it into "TikTok Pixel ID" below.',
      'For server-side tracking: on the same pixel\'s page, look for "Events API" or "Generate Access Token" under the pixel\'s settings — generate one and copy it.',
      'Paste that token into "TikTok Events API access token" below.',
    ],
  },
];

export const AI_HELP_SUGGESTIONS = [
  'How do I find my GA4 Measurement ID?',
  'What is the difference between a Pixel and a Conversions API token?',
  'I only sell on Facebook — do I still need GTM?',
  'Is it safe to paste my access tokens here?',
];
