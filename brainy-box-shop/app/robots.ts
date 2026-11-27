import type { MetadataRoute } from 'next';
import { currentOrigin } from '@/lib/tenant';
import { getTenantInfo } from '@/lib/api';
import { isPublished } from '@/lib/tenant';

/**
 * Per-tenant robots.txt. Two big things on top of the basics:
 *
 *   1. **Explicitly allow AI assistant crawlers** so ChatGPT,
 *      Perplexity, Google AI Overviews, Claude, Bing Copilot, and
 *      friends can cite product pages in their answers. Without
 *      explicit allow rules some of these UAs default to "skip
 *      anything not Yes-listed" or are blocked by Cloudflare bot
 *      management. We name them.
 *
 *   2. **Disallow** crawl-trap URLs (faceted shop pages with
 *      filters, search results, cart, checkout) — these create
 *      infinite combinations and waste crawl budget without
 *      surfacing anything new.
 *
 * If the tenant isn't published we hide everything — Google would
 * otherwise index the "coming soon" page and have to re-crawl.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const origin = await currentOrigin();
  const tenant = await getTenantInfo().catch(() => null);
  const published = tenant ? isPublished(tenant) : false;

  if (!published) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
      sitemap: undefined,
    };
  }

  // AI assistant crawlers. Each gets allow:'/' so they can read
  // every product page and FAQ. Disallow patterns mirror the
  // generic rules below.
  const aiBots = [
    'GPTBot', // OpenAI training crawler
    'OAI-SearchBot', // ChatGPT search-time crawler
    'ChatGPT-User', // user-triggered ChatGPT fetch
    'PerplexityBot', // Perplexity training + answers
    'Perplexity-User', // Perplexity in-answer fetch
    'Google-Extended', // Gemini / AI Overviews training opt-in
    'GoogleOther', // Google's miscellaneous AI fetch UA
    'Applebot-Extended', // Apple Intelligence opt-in
    'ClaudeBot', // Anthropic crawler
    'Claude-Web', // Anthropic web fetch
    'anthropic-ai', // legacy Anthropic UA
    'cohere-ai', // Cohere
    'Bytespider', // ByteDance / TikTok
    'meta-externalagent', // Meta AI
    'YouBot', // You.com
    'Diffbot', // semantic web
  ];

  const denyList = ['/cart', '/checkout', '/search', '/api/'];
  // Faceted shop pages — crawler may follow ONE filter combination per
  // category but should not chase every possible combo. We don't
  // disallow /shop itself; just the specific filter-only URLs.
  const denyParamList = ['/shop?*sort=*', '/shop?*view=*'];

  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [...denyList, ...denyParamList],
      },
      // Explicit AI bot rules. Many of these bots ALSO respect '*' but
      // making them explicit means a Cloudflare WAF that defaults to
      // "block unknown bots" can be told "but allow these named ones".
      ...aiBots.map((bot) => ({
        userAgent: bot,
        allow: '/',
        disallow: denyList,
      })),
    ],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
