import type { Metadata } from 'next';
import PageHero from '@/components/shared/PageHero';
import CustomJsonLd from '@/components/CustomJsonLd';
import SmartImage from '@/components/shared/SmartImage';
import OurStory from '@/components/about/OurStory';
import BenefitTicker from '@/components/shared/BenefitTicker';
import WhoWeAre from '@/components/about/WhoWeAre';
import HowPackagesWork from '@/components/shared/HowPackagesWork';
import StatsRow from '@/components/shared/StatsRow';
import Newsletter from '@/components/shared/Newsletter';
import { getTenantInfo, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('about').catch(() => null),
  ]);
  if (!tenant || !isPublished(tenant)) return { title: 'About' };
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: `About ${tenant.name}`,
    fallbackDescription:
      tenant.tagline ||
      `Learn about ${tenant.name} — our story, our mission, and why we build screen-free, eco-friendly play kits for kids in Bangladesh.`,
    canonical: '/about',
  });
}

export default async function AboutPage() {
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) return null;

  const { sections, page } = await loadPageContent('about', {
    hero: {
      title: 'About us',
      subtitle:
        'We create thoughtful, fun-filled, eco-friendly, and development-focused toys that inspire curiosity, creativity, and learning for growing minds.',
      imageUrl: '',
    },
    ourStory: {
      title: 'Our Story',
      body: '',
      imageUrl: '',
      features: [] as { title?: string; body?: string }[],
    },
    whoWeAre: { title: 'Who We Are ?', body: '', imageUrl: '' },
    howPackagesWork: {
      title: 'How Our Packages Work',
      steps: [] as { title?: string; body?: string }[],
    },
    stats: {
      title: 'Thousands of packages delivered worldwide!',
      images: [] as { image?: string }[],
    },
    newsletter: {
      title: 'OUR NEWSLETTER!',
      subtitle:
        'It only takes a second to be the first to find out about our latest news',
      imageUrl: '',
      accentLeft: '',
      accentRight: '',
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
            ) : (
              <AboutHeroIllustration />
            )
          }
          overlayOpacity={sections.hero.imageUrl ? 0.4 : 0.35}
        />
      </div>

      <div data-bb-section="ourStory">
        <OurStory content={sections.ourStory} />
      </div>
      <BenefitTicker />
      <div data-bb-section="whoWeAre">
        <WhoWeAre content={sections.whoWeAre} />
      </div>
      <div data-bb-section="howPackagesWork">
        <HowPackagesWork content={sections.howPackagesWork} />
      </div>
      <div data-bb-section="stats">
        <StatsRow content={sections.stats} />
      </div>
      <div data-bb-section="newsletter">
        <Newsletter content={sections.newsletter} />
      </div>
    </>
  );
}

/**
 * Inline About-hero illustration — happy baby with stacking ring toy
 * on a soft white blanket, with a koala plush propped to the right.
 * Matches the Figma. Swapped for a tenant-uploaded photo in Phase 2.
 */
function AboutHeroIllustration() {
  return (
    <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" className="h-full w-full" role="img" aria-label="Baby playing with toys">
      <rect width="1200" height="400" fill="#F4ECDA" />
      {/* blanket */}
      <ellipse cx="600" cy="370" rx="700" ry="80" fill="#FFFFFF" />
      {/* Baby */}
      <g transform="translate(360 130)">
        <ellipse cx="120" cy="200" rx="160" ry="22" fill="#000" opacity="0.07" />
        <rect x="50" y="120" width="140" height="80" rx="22" fill="#E8D7A5" />
        <circle cx="120" cy="80" r="74" fill="#F4D4B0" />
        <circle cx="92" cy="74" r="6" fill="#0F0F0F" />
        <circle cx="148" cy="74" r="6" fill="#0F0F0F" />
        <ellipse cx="120" cy="100" rx="14" ry="9" fill="#C95A3A" />
        <path d="M92 110 q28 18 56 0" stroke="#C95A3A" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        {/* hair tuft */}
        <path d="M80 30 q40 -32 80 0" stroke="#7A4A2A" strokeWidth="6" fill="none" strokeLinecap="round" />
      </g>
      {/* Stacking ring toy */}
      <g transform="translate(120 270)">
        <ellipse cx="100" cy="68" rx="100" ry="10" fill="#000" opacity="0.05" />
        <ellipse cx="100" cy="60" rx="80" ry="14" fill="#5E9BB8" />
        <ellipse cx="100" cy="46" rx="64" ry="12" fill="#7EAD8C" />
        <ellipse cx="100" cy="32" rx="48" ry="11" fill="#F5C547" />
        <ellipse cx="100" cy="20" rx="32" ry="9" fill="#D24332" />
        <rect x="96" y="-4" width="8" height="72" fill="#C9A581" />
      </g>
      {/* Koala plush right */}
      <g transform="translate(820 180)">
        <ellipse cx="120" cy="180" rx="140" ry="14" fill="#000" opacity="0.06" />
        <ellipse cx="120" cy="120" rx="90" ry="74" fill="#A0A0A0" />
        <circle cx="120" cy="50" r="64" fill="#A0A0A0" />
        <circle cx="60" cy="20" r="32" fill="#A0A0A0" />
        <circle cx="180" cy="20" r="32" fill="#A0A0A0" />
        <circle cx="100" cy="46" r="7" fill="#0F0F0F" />
        <circle cx="140" cy="46" r="7" fill="#0F0F0F" />
        <ellipse cx="120" cy="68" rx="13" ry="10" fill="#0F0F0F" />
      </g>
    </svg>
  );
}
