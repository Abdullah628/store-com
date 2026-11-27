import SmartImage from '@/components/shared/SmartImage';

/**
 * Placeholder shown when the tenant exists but `storefrontEnabled` is
 * still false. Branded with the tenant's logo so a merchant in the
 * middle of setup can share their URL early without it looking broken.
 */
export default function ComingSoon({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl?: string;
}) {
  return (
    <section className="mx-auto flex min-h-[60vh] max-w-2xl flex-col items-center justify-center px-4 text-center">
      {logoUrl ? (
        <div className="relative mb-6 h-16 w-48 overflow-hidden bg-ink-100">
          <SmartImage
            src={logoUrl}
            alt={name}
            fit="contain"
            sizes="200px"
            priority
          />
        </div>
      ) : null}
      <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl">
        {name}
      </h1>
      <p className="mt-3 max-w-lg text-base text-slate-600">
        Our online store is launching soon. Check back in a few days.
      </p>
    </section>
  );
}
