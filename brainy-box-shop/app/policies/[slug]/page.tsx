import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPolicyBySlug, getTenantInfo } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { absoluteUrl, currentOrigin, isPublished } from '@/lib/tenant';
import { breadcrumbJsonLd, brandedTitle } from '@/lib/seo';
import { getPolicyDefault } from '@/lib/policyDefaults';
import Breadcrumb from '@/components/Breadcrumb';
import CustomJsonLd from '@/components/CustomJsonLd';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 60;

// The five known policy pages are edited in the portal's Pages editor,
// which saves to PageContent under the SAME slug (see pageSchema.registry
// → category 'policy'). We read from there first so merchant edits +
// Bangla translations show up. We fall back to the legacy Policy model
// and then the built-in defaults so nothing ever renders blank.
type PolicyDoc = {
  slug: string;
  title: string;
  intro: string;
  body: string;
  seo?: { title?: string; description?: string; customJsonLd?: string };
};

async function resolvePolicy(slug: string): Promise<PolicyDoc | null> {
  // 1) Portal Pages editor content (PageContent). This is what the
  //    merchant actually edits, and loadPageContent applies the EN/বাংলা
  //    merge, so this is the primary source.
  const { sections, page } = await loadPageContent(slug, {
    page: { title: '', intro: '', body: '' },
  });
  const p = (sections.page || {}) as {
    title?: string;
    intro?: string;
    body?: string;
  };
  if (p.title || p.intro || p.body) {
    return {
      slug,
      title: p.title || '',
      intro: p.intro || '',
      body: p.body || '',
      seo: page?.seo,
    };
  }

  // 2) Legacy Policy model.
  const legacy = await getPolicyBySlug(slug).catch(() => null);
  if (legacy) {
    return {
      slug: legacy.slug,
      title: legacy.title,
      intro: legacy.intro || '',
      body: legacy.body || '',
      seo: legacy.seo,
    };
  }

  // 3) Built-in default copy.
  const def = getPolicyDefault(slug);
  return def
    ? {
        slug: def.slug,
        title: def.title,
        intro: def.intro || '',
        body: def.body || '',
        seo: def.seo,
      }
    : null;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const [doc, tenant] = await Promise.all([
    resolvePolicy(slug),
    getTenantInfo().catch(() => null),
  ]);
  if (!doc) return {};
  const tenantName = tenant && isPublished(tenant) ? tenant.name : '';
  const title = doc.seo?.title || `${doc.title}${tenantName ? ` | ${tenantName}` : ''}`;
  const description =
    doc.seo?.description ||
    (doc.intro ? doc.intro.replace(/\s+/g, ' ').slice(0, 160) : '');
  const url = await absoluteUrl(`/policies/${doc.slug}`);
  return {
    title: brandedTitle(title, tenantName),
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      title,
      description,
      url,
      siteName: tenantName || undefined,
    },
  };
}

export default async function PolicyPage({ params }: PageProps) {
  const { slug } = await params;
  const doc = await resolvePolicy(slug);
  if (!doc || (!doc.title && !doc.body)) notFound();

  const origin = await currentOrigin();
  const url = await absoluteUrl(`/policies/${doc.slug}`);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: 'Home', url: origin },
              { name: doc.title, url },
            ]),
          ),
        }}
      />
      <CustomJsonLd data={doc.seo?.customJsonLd} />

      <Breadcrumb
        items={[{ label: 'Home', href: '/' }, { label: doc.title }]}
      />

      <article className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-center text-2xl font-bold text-ink-900 sm:text-3xl">
          {doc.title}
        </h1>

        {doc.intro && (
          <section className="mt-8 rounded-card bg-ink-50 p-6 text-sm leading-relaxed text-ink-700 whitespace-pre-line">
            {doc.intro}
          </section>
        )}

        {doc.body && (
          <div
            className="bb-article mt-8"
            dangerouslySetInnerHTML={{ __html: doc.body }}
          />
        )}
      </article>
    </>
  );
}
