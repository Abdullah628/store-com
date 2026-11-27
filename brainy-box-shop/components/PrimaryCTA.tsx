import Link from 'next/link';

/**
 * The signature button of the design system — pure black pill with a
 * white circular right-arrow trailing it. Repeats on every hero,
 * campaign card, and section CTA.
 *
 * `size="sm"` renders a more compact pill + smaller icon circle, used
 * where space is tight (e.g. the narrow hero product-showcase card).
 */
export default function PrimaryCTA({
  href,
  label,
  variant = 'primary',
  size = 'md',
}: {
  href: string;
  label: string;
  variant?: 'primary' | 'on-card';
  size?: 'md' | 'sm';
}) {
  const isOnCard = variant === 'on-card';
  const sm = size === 'sm';
  return (
    <Link
      href={href}
      className={`${isOnCard ? 'btn-on-card' : 'btn-primary'} ${
        sm ? 'gap-1 py-1 pl-3.5 pr-1 text-xs' : ''
      }`}
      aria-label={label}
    >
      {label}
      <span
        className={`${isOnCard ? 'btn-on-card-icon' : 'btn-primary-icon'} ${
          sm ? 'ml-0.5 h-7 w-7' : ''
        }`}
        aria-hidden
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          className={sm ? 'h-3.5 w-3.5' : 'h-4 w-4'}
        >
          <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    </Link>
  );
}
