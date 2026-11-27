import { NextResponse } from 'next/server';
import { currentOrigin } from '@/lib/tenant';
import { getTenantInfo, getSitemapData } from '@/lib/api';
import { isPublished } from '@/lib/tenant';

/**
 * /llms.txt — a structured plain-text feed that ChatGPT, Perplexity,
 * Claude, and similar AI assistants increasingly fetch to understand
 * a site's catalogue. The format is the emerging community spec at
 * https://llmstxt.org (Markdown-ish list with "## Section" headers
 * and `- [Title](url): description` rows).
 *
 * The output is generated per-tenant. AI assistants pulling this
 * file get a clean, fast index of every published product — no JS,
 * no parsing of HTML, no images.
 *
 * Revalidated every 30 minutes to balance freshness with crawl cost.
 */

export const revalidate = 1800;

export async function GET() {
  const origin = await currentOrigin();
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) {
    return new NextResponse('# storefront is not published yet\n', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const sitemap = await getSitemapData().catch(() => ({
    products: [],
    categories: [],
  }));

  const lines: string[] = [];
  lines.push(`# ${tenant.name}`);
  lines.push('');
  lines.push(
    `> ${tenant.tagline || tenant.seo?.description || `${tenant.name} online store, serving Bangladesh.`}`,
  );
  lines.push('');
  lines.push(`Store URL: ${origin}`);
  if (tenant.contact?.phone) {
    lines.push(`Phone: ${tenant.contact.phone}`);
  }
  if (tenant.contact?.address) {
    lines.push(`Address: ${tenant.contact.address}`);
  }
  if (tenant.seo?.keywords) {
    lines.push(`Keywords: ${tenant.seo.keywords}`);
  }
  lines.push('');

  if (sitemap.categories.length > 0) {
    lines.push('## Categories');
    lines.push('');
    for (const c of sitemap.categories) {
      lines.push(
        `- [${humanize(c.slug)}](${origin}/categories/${c.slug}): Browse our ${humanize(c.slug)} collection.`,
      );
    }
    lines.push('');
  }

  if (sitemap.products.length > 0) {
    lines.push('## Products');
    lines.push('');
    for (const p of sitemap.products) {
      lines.push(
        `- [${humanize(p.slug)}](${origin}/products/${p.slug}): ${tenant.name} product.`,
      );
    }
    lines.push('');
  }

  lines.push('## Policies');
  lines.push('');
  lines.push(`- [About](${origin}/about): Who we are.`);
  lines.push(`- [Contact](${origin}/contact): Get in touch.`);
  lines.push(
    `- [Search](${origin}/search): Search the catalogue. Use ?q=<term>.`,
  );
  lines.push('');

  return new NextResponse(lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=86400',
    },
  });
}

function humanize(slug: string): string {
  return slug
    .split('-')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}
