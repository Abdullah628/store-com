import { getTenantInfo, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';
import ImpactHero from '@/components/impact/ImpactHero';
import BeyondScreens from '@/components/impact/BeyondScreens';
import HandsOnPlay from '@/components/impact/HandsOnPlay';
import StageGrowth from '@/components/impact/StageGrowth';
import LifelongLearning from '@/components/impact/LifelongLearning';
import BenefitTicker from '@/components/shared/BenefitTicker';
import CustomJsonLd from '@/components/CustomJsonLd';

export const revalidate = 60;

export async function generateMetadata() {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('impact').catch(() => null),
  ]);
  const brand = tenant && tenant.published ? tenant.name : 'BrainyBox';
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: `Impact | ${brand}`,
    fallbackDescription:
      'How we make a positive change — screen-free, eco-friendly play that supports every stage of a child’s growth.',
    canonical: '/impact',
  });
}

export default async function ImpactPage() {
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) return null;

  const { sections, page } = await loadPageContent('impact', {
    hero: {
      title: 'Our Impact to make a positive change',
      subtitle:
        'We believe in creating products that make a difference—not just for your family, but for the world',
      ctaLabel: 'Get Started Now',
      ctaHref: '/shop',
      imageUrl: '',
    },
    beyondScreens: {
      title: 'Supporting Child Development Beyond Screens',
      subtitle:
        "We understand the challenges parents face in today's digital age. That's why we prioritize hands-on, interactive play that promote",
      features: [] as {
        title?: string;
        body?: string;
        image?: string;
        color?: string;
      }[],
    },
    handsOnPlay: {
      title: 'Encouraging Hands-On, Imaginative Play',
      subtitle:
        'Our products are designed to engage children in meaningful, screen-free play that supports their development and strengthens family bonds.',
      cards: [] as {
        tag?: string;
        title?: string;
        body?: string;
        image?: string;
      }[],
    },
    stageGrowth: {
      title: 'Nurturing Every Stage of Growth',
      subtitle:
        'Helping children thrive with play-based learning, sensory exploration, and cognitive development for a bright and curious future.',
      pillars: [] as {
        title?: string;
        body?: string;
        image?: string;
        color?: string;
      }[],
    },
    lifelongLearning: {
      cardTitle: 'Building a Love for Lifelong Learning',
      cardBody:
        'Ready to experience the magic? Learn more about our products and see why parents, caregivers, and educators love us.',
      cardImage: '',
      cards: [] as { title?: string; body?: string; image?: string }[],
    },
  });

  return (
    <>
      <CustomJsonLd data={page?.seo?.customJsonLd} />
      <div data-bb-section="hero">
        <ImpactHero content={sections.hero} />
      </div>
      <div data-bb-section="beyondScreens">
        <BeyondScreens content={sections.beyondScreens} />
      </div>
      <div data-bb-section="handsOnPlay">
        <HandsOnPlay content={sections.handsOnPlay} />
      </div>
      <div data-bb-section="stageGrowth">
        <StageGrowth content={sections.stageGrowth} />
      </div>
      <BenefitTicker />
      <div data-bb-section="lifelongLearning">
        <LifelongLearning content={sections.lifelongLearning} />
      </div>
      <div className="h-16" />
    </>
  );
}
