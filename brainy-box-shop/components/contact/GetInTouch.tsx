import type { TenantInfo } from '@/lib/types';
import { isPublished } from '@/lib/tenant';

/**
 * Right-side "Get in Touch" panel on the contact page. Reads address /
 * phone / email from the tenant's Storefront Settings so each store
 * shows their own contact info without code changes.
 */
export default function GetInTouch({
  tenant,
  content,
}: {
  tenant: TenantInfo;
  content?: { title?: string; subtitle?: string; hours?: string };
}) {
  if (!isPublished(tenant)) return null;
  const address = tenant.contact?.address || tenant.storeAddress || '';
  const phone = tenant.contact?.phone || tenant.storePhone || '';
  const email = tenant.contact?.email || '';
  const social = tenant.social || {};

  return (
    <aside>
      <h2 className="text-2xl font-bold text-ink-900">
        {content?.title || 'Get in Touch'}
      </h2>
      <p className="mt-2 text-sm text-ink-500">
        {content?.subtitle ||
          "We'd Love to Hear From You, Lets Get In Touch!"}
      </p>

      <div className="mt-6 space-y-5">
        {address && (
          <Row icon={<PinIcon />} title="Address">
            {address}
          </Row>
        )}
        {phone && (
          <Row icon={<PhoneIcon />} title="Phone">
            {phone}
          </Row>
        )}
        {email && (
          <Row icon={<MailIcon />} title="Email">
            <a
              href={`mailto:${email}`}
              className="hover:text-ink-900"
            >
              {email}
            </a>
          </Row>
        )}
        {content?.hours ? (
          <Row icon={<ClockIcon />} title="Office hours">
            <span className="whitespace-pre-line">{content.hours}</span>
          </Row>
        ) : (
          <Row icon={<ClockIcon />} title="Additional Information">
            We are open: Weekly 6 days
            <br />
            Sat - Thu
            <br />
            9am - 6pm
          </Row>
        )}
      </div>

      <div className="mt-8">
        <p className="text-sm font-semibold text-ink-900">
          Reach out Through Our Socials
        </p>
        <div className="mt-3 flex items-center gap-3 text-ink-700">
          {social.facebook && (
            <SocialIcon
              href={social.facebook}
              label="Facebook"
              path="M22 12a10 10 0 1 0-11.6 9.88V15h-2.5v-3h2.5V9.6c0-2.5 1.5-3.85 3.7-3.85 1.07 0 2.2.19 2.2.19v2.43h-1.24c-1.22 0-1.6.76-1.6 1.54V12h2.73l-.44 3H13.4v6.88A10 10 0 0 0 22 12Z"
            />
          )}
          {social.instagram && (
            <SocialIcon
              href={social.instagram}
              label="Instagram"
              path="M12 2.2c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.42.56.22.95.48 1.37.9.42.42.68.81.9 1.37.17.43.37 1.06.42 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.42 2.23-.22.56-.48.95-.9 1.37-.42.42-.81.68-1.37.9-.43.17-1.06.37-2.23.42-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.42a3.7 3.7 0 0 1-1.37-.9 3.7 3.7 0 0 1-.9-1.37c-.17-.43-.37-1.06-.42-2.23C2.21 15.58 2.2 15.2 2.2 12s.01-3.58.07-4.85c.05-1.17.25-1.8.42-2.23.22-.56.48-.95.9-1.37.42-.42.81-.68 1.37-.9.43-.17 1.06-.37 2.23-.42C8.42 2.21 8.8 2.2 12 2.2Zm0 5.8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 1.8a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Zm5.4-2.6a.94.94 0 1 0 0 1.88.94.94 0 0 0 0-1.88Z"
            />
          )}
          {social.tiktok && (
            <SocialIcon
              href={social.tiktok}
              label="TikTok"
              path="M16 3v2.5a4 4 0 0 0 4 4v3a7 7 0 0 1-4-1.3V16a6 6 0 1 1-6-6h1v3h-1a3 3 0 1 0 3 3V3h3Z"
            />
          )}
          {social.youtube && (
            <SocialIcon
              href={social.youtube}
              label="YouTube"
              path="M23.5 6.2a3 3 0 0 0-2.1-2.13C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.57A3 3 0 0 0 .5 6.2 31.2 31.2 0 0 0 0 12a31.2 31.2 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.13c1.9.57 9.4.57 9.4.57s7.5 0 9.4-.57a3 3 0 0 0 2.1-2.13A31.2 31.2 0 0 0 24 12a31.2 31.2 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.4 3.6-6.4 3.6Z"
            />
          )}
          {social.whatsapp && (
            <SocialIcon
              href={social.whatsapp}
              label="LinkedIn"
              path="M20.5 3.5A11 11 0 0 0 3.4 17.4L2 22l4.7-1.4a11 11 0 0 0 5.3 1.4 11 11 0 0 0 8.5-18.5Z"
            />
          )}
        </div>
      </div>
    </aside>
  );
}

function Row({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3 text-sm text-ink-700">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-ink-500">
        {icon}
      </span>
      <div>
        <p className="font-semibold text-ink-900">{title}</p>
        <p className="mt-1 leading-relaxed text-ink-600">{children}</p>
      </div>
    </div>
  );
}

function SocialIcon({
  href,
  label,
  path,
}: {
  href: string;
  label: string;
  path: string;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="hover:text-ink-900"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden>
        <path d={path} />
      </svg>
    </a>
  );
}

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
      <path d="M12 21s-7-7-7-12a7 7 0 1 1 14 0c0 5-7 12-7 12Z" strokeLinejoin="round" />
      <circle cx="12" cy="9" r="2.5" />
    </svg>
  );
}
function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
      <path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2Z" strokeLinejoin="round" />
    </svg>
  );
}
function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="m3 7 9 7 9-7" strokeLinejoin="round" />
    </svg>
  );
}
function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-5 w-5">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" />
    </svg>
  );
}
