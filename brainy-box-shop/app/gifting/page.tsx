import type { Metadata } from 'next';
import GiftHero from '@/components/gifting/GiftHero';
import StepsRow, { Step } from '@/components/gifting/StepsRow';
import BenefitTicker from '@/components/gifting/BenefitTicker';
import FeelGoodCards from '@/components/gifting/FeelGoodCards';
import CustomJsonLd from '@/components/CustomJsonLd';
import { getTenantInfo, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';

// Mid-frequency revalidation — gifting copy is stable but the hero
// + steps are tenant-marketing surfaces that may get tweaked.
export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('gifting').catch(() => null),
  ]);
  if (!tenant || !isPublished(tenant)) return { title: 'Gifting' };
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: 'Gifting',
    fallbackDescription:
      'Give the gift of creative learning — sensory, eco-friendly play kits for every milestone. Pick a category, personalise it, and we deliver with love.',
    canonical: '/gifting',
  });
}

const FIND_STEPS: Step[] = [
  {
    title: 'Choose a Category',
    body: 'Pick from sensory play kits, books, or activity boxes tailored to different ages.',
    iconBg: '#F8CFC0',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </svg>
    ),
  },
  {
    title: 'Personalize Your Gift',
    body: 'Add a personal touch with a custom note or gift wrap.',
    iconBg: '#CDE5D5',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <rect x="3" y="8" width="18" height="13" rx="1" />
        <path d="M3 12h18M12 8v13" />
        <path d="M7 8a3 3 0 1 1 5-3 3 3 0 1 1 5 3" />
      </svg>
    ),
  },
  {
    title: 'Send with Love',
    body: 'We\'ll package and deliver your thoughtful gift straight to their door.',
    iconBg: '#DAD0EA',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <path d="M3 7h11v9H3z" strokeLinejoin="round" />
        <path d="M14 10h4l3 3v3h-7" />
        <circle cx="7" cy="18" r="1.6" />
        <circle cx="17" cy="18" r="1.6" />
        <path d="m8 11 2 2 4-4" />
      </svg>
    ),
  },
];

const SIMPLE_STEPS: Step[] = [
  {
    title: 'Select a Gift Card',
    body: 'Choose an amount that fits your budget and let them pick their favorite items.',
    iconBg: '#F8CFC0',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <rect x="3" y="6" width="18" height="14" rx="2" />
        <path d="M3 11h18M7 16h4" />
        <path d="M12 6c-2-3-5-3-5 0 0 2 5 0 5 0 0 0 5 2 5 0 0-3-3-3-5 0Z" />
      </svg>
    ),
  },
  {
    title: 'Schedule Delivery',
    body: 'Pick a delivery date, and we\'ll make sure it arrives on time.',
    iconBg: '#FBE6BB',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <path d="M3 7h11v9H3z" strokeLinejoin="round" />
        <path d="M14 10h4l3 3v3h-7" />
        <circle cx="7" cy="18" r="1.6" />
        <circle cx="17" cy="18" r="1.6" />
      </svg>
    ),
  },
  {
    title: 'Share the Joy',
    body: 'Watch their faces light up with a gift that inspires learning and fun!',
    iconBg: '#CFE0D5',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7">
        <path d="M4 5h7v15H4zM13 5h7v15h-7z" strokeLinejoin="round" />
        <path d="M4 5l7 2v13M20 5l-7 2v13" />
      </svg>
    ),
  },
];

export default async function GiftingPage() {
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) return null;

  const { sections, page } = await loadPageContent('gifting', {
    hero: {
      title: '',
      subtitle: '',
      ctaLabel: 'Buy Our Packages',
      ctaHref: '/shop',
      imageUrl: '',
    },
    findGift: {
      title: 'How to Find the Perfect Gift',
      subtitle:
        'Selecting the right gift has never been easier! Follow these simple steps to choose a thoughtful, enriching present.',
      steps: [] as { title?: string; body?: string; iconUrl?: string }[],
    },
    simple: {
      title: 'Gifting Made Simple',
      subtitle:
        "We've made it effortless to give meaningful presents. Just follow these quick steps!",
      steps: [] as { title?: string; body?: string; iconUrl?: string }[],
    },
    ticker: {
      shopLabel: 'Shop',
      shopHref: '/shop',
      items: [] as { label?: string; iconUrl?: string }[],
    },
    feelGood: {
      title: 'Feel good & enjoy every day',
      cards: [] as { chip?: string; title?: string; body?: string; image?: string }[],
    },
  });

  return (
    <>
      <CustomJsonLd data={page?.seo?.customJsonLd} />
      <div data-bb-section="hero">
        <GiftHero content={sections.hero} />
      </div>
      <div data-bb-section="findGift">
        <StepsRow
          title="How to Find the Perfect Gift"
          subtitle="Selecting the right gift has never been easier! Follow these simple steps to choose a thoughtful, enriching present."
          steps={FIND_STEPS}
          content={sections.findGift}
        />
      </div>
      <div data-bb-section="ticker">
        <BenefitTicker content={sections.ticker} />
      </div>
      <div data-bb-section="simple">
        <StepsRow
          title="Gifting Made Simple"
          subtitle="We've made it effortless to give meaningful presents. Just follow these quick steps!"
          steps={SIMPLE_STEPS}
          content={sections.simple}
        />
      </div>
      <div data-bb-section="feelGood">
        <FeelGoodCards content={sections.feelGood} />
      </div>
    </>
  );
}
