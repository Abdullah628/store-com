import type { Config } from 'tailwindcss';
import typography from '@tailwindcss/typography';

/**
 * Per-tenant brand colour comes through CSS custom properties set on
 * <html> by the root layout. The fixed palette below captures the
 * playful-earthy Brainybox design language — pastels, terracotta,
 * mustard, sage. Tenants override `brand-primary` to recolor the
 * single saturated accent; everything else stays consistent across
 * tenants so the storefront keeps the same visual personality.
 */
const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Tenant-overridable.
        brand: {
          DEFAULT: 'rgb(var(--brand-primary-rgb) / <alpha-value>)',
          primary: 'rgb(var(--brand-primary-rgb) / <alpha-value>)',
          accent: 'rgb(var(--brand-accent-rgb) / <alpha-value>)',
        },
        // Layout neutrals — the soft greys & creams that frame
        // every card on the page.
        ink: {
          50: '#FBFBFB',
          100: '#F4F4F4', // card background (hero, what's-inside, FAQ)
          200: '#E5E5E5',
          300: '#CFCFCF',
          400: '#A3A3A3',
          500: '#6F6F6F',
          600: '#4A4A4A',
          700: '#2E2E2E',
          800: '#1A1A1A',
          900: '#0F0F0F', // primary button background
        },
        cream: {
          50: '#FCF8F1',
          100: '#F8EFE3', // testimonial section background
          200: '#F2E2CB',
        },
        // The earthy accent family used by the floating playful
        // shapes scattered around section headers.
        playful: {
          terracotta: '#C95A3A',
          mustard: '#D69447',
          sage: '#A8C8B4',
          sky: '#9EC1D0',
          stone: '#D3D3D3',
        },
      },
      fontFamily: {
        // Comic-style handwritten display used on the hero, campaign
        // card titles, and other large playful headlines.
        display: ['var(--font-patrick-hand)', 'system-ui', 'sans-serif'],
        // Clean sans for everything else (matches brainyboxbd.com's
        // existing Poppins-based identity).
        sans: ['var(--font-poppins)', 'system-ui', 'sans-serif'],
        // Bangla mix-script support.
        bn: ['var(--font-noto-bangla)', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        // Card radii used throughout the design.
        card: '24px',
        chip: '999px',
      },
      maxWidth: {
        // Comfortable max content width that matches the Figma's
        // ~1200px central column.
        page: '1280px',
      },
      // The `prose`/`prose-sm` classes used everywhere merchant rich-text
      // (product description, extra info sections, blog posts) renders —
      // e.g. ProductInfoSections.tsx — need the typography plugin below to
      // do anything at all. Without it those classes are no-ops and
      // Tailwind's Preflight reset strips heading font-size/weight and list
      // styling back to plain text, so H1-H4/bold/bullets typed in the
      // portal's rich text editor rendered visually flat here. Themed to
      // match the site's `ink` neutral palette instead of the plugin's
      // default grays.
      typography: (theme: (path: string) => string) => ({
        DEFAULT: {
          css: {
            '--tw-prose-body': theme('colors.ink.700'),
            '--tw-prose-headings': theme('colors.ink.900'),
            '--tw-prose-bold': theme('colors.ink.900'),
            '--tw-prose-links': theme('colors.brand.primary'),
            '--tw-prose-bullets': theme('colors.ink.400'),
            '--tw-prose-counters': theme('colors.ink.400'),
            '--tw-prose-quotes': theme('colors.ink.700'),
            '--tw-prose-quote-borders': theme('colors.ink.200'),
            '--tw-prose-hr': theme('colors.ink.200'),
            maxWidth: 'none',
            a: { textDecoration: 'underline', fontWeight: '500' },
          },
        },
      }),
    },
  },
  plugins: [typography],
};

export default config;
