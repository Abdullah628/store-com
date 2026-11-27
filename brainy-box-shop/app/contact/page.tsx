import type { Metadata } from 'next';
import { getTenantInfo, getPageContent } from '@/lib/api';
import { loadPageContent } from '@/lib/pageContent';
import { pageMetadata } from '@/lib/seo';
import { isPublished } from '@/lib/tenant';
import PageHero from '@/components/shared/PageHero';
import SmartImage from '@/components/shared/SmartImage';
import BenefitTicker from '@/components/shared/BenefitTicker';
import StatsRow from '@/components/shared/StatsRow';
import ContactForm from '@/components/contact/ContactForm';
import GetInTouch from '@/components/contact/GetInTouch';
import CustomJsonLd from '@/components/CustomJsonLd';

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const [tenant, page] = await Promise.all([
    getTenantInfo().catch(() => null),
    getPageContent('contact').catch(() => null),
  ]);
  if (!tenant || !isPublished(tenant)) return { title: 'Contact' };
  return pageMetadata({
    seo: page?.seo,
    tenant,
    fallbackTitle: `Contact ${tenant.name}`,
    fallbackDescription:
      `Have questions? Reach the ${tenant.name} team for support, inquiries, and collaborations — we'd love to hear from you.`,
    canonical: '/contact',
  });
}

export default async function ContactPage() {
  const tenant = await getTenantInfo().catch(() => null);
  if (!tenant || !isPublished(tenant)) return null;

  const { sections, page } = await loadPageContent('contact', {
    hero: {
      title: 'Contact Us',
      subtitle:
        "Have questions? We're here to help! Reach out for support, inquiries, or collaborations — we'd love to hear from you.",
      imageUrl: '',
    },
    form: { title: 'Send us a message', subtitle: '', submitLabel: 'Send Message' },
    info: { title: 'Get in touch', subtitle: '', hours: '' },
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
              <ContactHeroIllustration />
            )
          }
          overlayOpacity={sections.hero.imageUrl ? 0.4 : 0.4}
        />
      </div>

      <section className="mx-auto mt-16 max-w-page px-6">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_1fr]">
          <div data-bb-section="form">
            <ContactForm content={sections.form} />
          </div>
          <div data-bb-section="info">
            <GetInTouch tenant={tenant} content={sections.info} />
          </div>
        </div>
      </section>

      <BenefitTicker />
      <StatsRow />
    </>
  );
}

/* Inline contact-hero placeholder — same style as the other pages.
   Swapped for a tenant-uploaded photo in a later phase. */
function ContactHeroIllustration() {
  return (
    <svg viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" className="h-full w-full" aria-hidden>
      <rect width="1200" height="400" fill="#3F2A20" />
      <rect y="320" width="1200" height="80" fill="#2E1F18" />
      {/* sleeping baby in blue swaddle, center */}
      <g transform="translate(480 80)">
        <ellipse cx="120" cy="240" rx="220" ry="22" fill="#000" opacity="0.25" />
        <ellipse cx="120" cy="160" rx="140" ry="80" fill="#9EC1D0" />
        <circle cx="100" cy="100" r="62" fill="#F4D4B0" />
        <path d="M50 100q50 -70 120 -30q-10 -22 -40 -30q40 0 60 40q10 -30 -20 -50q40 10 50 40q-30 10 -40 30z" fill="#9EC1D0" />
        <circle cx="86" cy="100" r="3" fill="#0F0F0F" />
        <circle cx="114" cy="100" r="3" fill="#0F0F0F" />
        <path d="M90 115 q10 6 20 0" stroke="#0F0F0F" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
      {/* Left teddy */}
      <g transform="translate(200 200)">
        <ellipse cx="80" cy="160" rx="120" ry="14" fill="#000" opacity="0.2" />
        <ellipse cx="80" cy="110" rx="70" ry="60" fill="#A88A66" />
        <circle cx="80" cy="50" r="50" fill="#A88A66" />
        <circle cx="50" cy="20" r="18" fill="#A88A66" />
        <circle cx="110" cy="20" r="18" fill="#A88A66" />
        <circle cx="64" cy="48" r="5" fill="#0F0F0F" />
        <circle cx="96" cy="48" r="5" fill="#0F0F0F" />
        <ellipse cx="80" cy="64" rx="8" ry="5" fill="#0F0F0F" />
      </g>
      {/* Right plush */}
      <g transform="translate(880 220)">
        <ellipse cx="80" cy="140" rx="110" ry="14" fill="#000" opacity="0.2" />
        <ellipse cx="80" cy="100" rx="68" ry="56" fill="#F0EBE2" />
        <circle cx="80" cy="50" r="46" fill="#F0EBE2" />
        <circle cx="64" cy="46" r="4" fill="#0F0F0F" />
        <circle cx="96" cy="46" r="4" fill="#0F0F0F" />
        <ellipse cx="80" cy="62" rx="6" ry="4" fill="#0F0F0F" />
      </g>
      {/* small plant left */}
      <g transform="translate(80 180)">
        <ellipse cx="60" cy="180" rx="60" ry="10" fill="#000" opacity="0.18" />
        <path d="M40 180q-20 -120 20 -160" stroke="#3D6B49" strokeWidth="6" fill="none" strokeLinecap="round" />
        <path d="M80 180q20 -100 40 -140" stroke="#3D6B49" strokeWidth="6" fill="none" strokeLinecap="round" />
        <ellipse cx="55" cy="30" rx="18" ry="28" fill="#3D6B49" />
        <ellipse cx="100" cy="50" rx="18" ry="28" fill="#3D6B49" />
      </g>
    </svg>
  );
}
