import type { Metadata } from 'next';
import PageHero from '@/components/shared/PageHero';
import CustomJsonLd from '@/components/CustomJsonLd';
import SmartImage from '@/components/shared/SmartImage';
import Testimonials from '@/components/home/Testimonials';
import Newsletter from '@/components/shared/Newsletter';
import BenefitTicker from '@/components/shared/BenefitTicker';
import { getTenantInfo, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('testimonials').catch(() => null),
  ]);
  if (!tenant || !isPublished(tenant)) return { title: 'Testimonials' };
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: `Testimonials | ${tenant.name}`,
    fallbackDescription:
      `Real reviews from parents who chose ${tenant.name}. See how our screen-free, development-focused play kits help children learn and grow.`,
    canonical: '/testimonials',
  });
}

export default async function TestimonialsPage() {
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) return null;

  const { sections, page } = await loadPageContent('testimonials', {
    hero: {
      title: 'What Parents Say',
      subtitle:
        'Real stories from families who chose screen-free, development-focused play. See how BrainyBox is helping children learn, grow, and thrive.',
      imageUrl: '',
    },
    testimonials: {
      title: 'Words people say about our packages',
      quotes: [] as {
        title?: string;
        body?: string;
        author?: string;
        city?: string;
        image?: string;
        color?: string;
      }[],
    },
    newsletter: {
      title: 'OUR NEWSLETTER!',
      subtitle:
        'It only takes a second to be the first to find out about our latest news',
    },
  });

  return (
    <>
      <CustomJsonLd data={page?.seo?.customJsonLd} />
      <div data-bb-section="hero">
        <PageHero
          title={sections.hero.title}
          subtitle={sections.hero.subtitle}
          background={
            sections.hero.imageUrl ? (
              <SmartImage
                src={sections.hero.imageUrl}
                alt={sections.hero.title}
                sizes="100vw"
                priority
              />
            ) : undefined
          }
          overlayOpacity={sections.hero.imageUrl ? 0.4 : 0.35}
        />
      </div>

      <BenefitTicker />

      <div data-bb-section="testimonials">
        <Testimonials content={sections.testimonials} />
      </div>

      <div data-bb-section="newsletter">
        <Newsletter content={sections.newsletter} />
      </div>
    </>
  );
}
