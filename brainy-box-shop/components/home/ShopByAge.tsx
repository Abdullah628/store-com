import Link from 'next/link';
import SmartImage from '@/components/shared/SmartImage';
import { listCategories } from '@/lib/api';
import { ageBandResolver } from '@/lib/ageBandLinks';
import type { Category } from '@/lib/types';

/**
 * "How old is your sweetheart?" — a centered title/subtitle above a row
 * of circular age-band cards (a 2×2 grid on phones, four across from
 * `sm`). Each circle is merchant-editable from the home page editor: a
 * label, the age categories it opens in the shop (worked out from the
 * label unless picked, or a custom link), an item-count badge, and an
 * uploaded image. Without an uploaded image the circle shows the design's
 * toy illustration for that slot (bottle, teddy, puzzle, train); without
 * a typed count the badge shows how many toys the linked categories hold.
 */
interface AgeBand {
  label?: string;
  categories?: string[];
  count?: string;
  href?: string;
  image?: string;
  color?: string;
}

interface ShopByAgeContent {
  title?: string;
  subtitle?: string;
  note?: string;
  bands?: AgeBand[];
}

const DEFAULT_BANDS: AgeBand[] = [
  { label: '0-1 year', href: '/categories?age=0-12-months' },
  { label: '1-2 years', href: '/categories?age=1-year' },
  { label: '2-3 years', href: '/categories?age=2-years' },
  { label: '3-4+ years', href: '/categories?age=3-years' },
];

// Fallback illustrations (public/home), one per slot, cycling for extra
// circles. Transparent PNG-style toys that sit inside the grey circle.
const SLOT_ILLUSTRATIONS = [
  '/home/age-0-1.webp',
  '/home/age-1-2.webp',
  '/home/age-2-3.webp',
  '/home/age-3-4.webp',
];

export default async function ShopByAge({
  content,
}: {
  content?: ShopByAgeContent;
}) {
  const title = content?.title || 'How old is your sweetheart?';
  const subtitle =
    content?.subtitle || 'Choose the right toys according to age';
  const note = content?.note || '';
  const bands =
    content?.bands && content.bands.length ? content.bands : DEFAULT_BANDS;
  const categories = (await listCategories().catch(() => ({ items: [] as Category[] }))).items;
  const resolve = ageBandResolver(categories);

  return (
    <section className="mx-auto max-w-page px-6 py-[60px] text-center sm:py-[120px] lg:px-10">
      <h2 className="text-2xl font-bold leading-[1.28] text-black sm:text-4xl sm:font-semibold sm:leading-[1.2]">
        {title}
      </h2>
      <p className="mx-auto mt-[13px] max-w-sm text-sm leading-[1.28] text-black sm:max-w-none sm:text-xl">
        {subtitle}
      </p>
      {note && <p className="mx-auto mt-2 max-w-sm text-xs text-ink-500">{note}</p>}

      <div className="mx-auto mt-[41px] grid max-w-[300px] grid-cols-2 gap-x-12 gap-y-6 sm:mt-[78px] sm:max-w-none sm:grid-cols-4 sm:gap-x-6 sm:gap-y-10">
        {bands.map((b, i) => {
          const target = resolve(b);
          // Typed count wins; "0" is how a merchant turns the badge off.
          const typed = (b.count || '').trim();
          const count =
            typed === '0' ? '' : typed || (target.count ? String(target.count) : '');
          return (
            <Link
              key={`${b.label}-${i}`}
              href={target.href}
              className="group flex flex-col items-center gap-3 sm:gap-5"
            >
              <span className="relative">
                <span
                  className="flex h-[101px] w-[101px] items-center justify-center overflow-hidden rounded-full transition group-hover:scale-105 sm:h-[169px] sm:w-[169px]"
                  style={{ backgroundColor: b.color || '#F1F1F1' }}
                >
                  {b.image ? (
                    <SmartImage
                      src={b.image}
                      alt={b.label || 'Age band'}
                      sizes="(max-width:640px) 101px, 169px"
                      // Matches the fallback illustrations below: these
                      // circles are small, so the extra quality costs
                      // almost nothing and they're cropped tight enough
                      // that artefacts would be obvious.
                      quality={80}
                      className="transition group-hover:scale-105"
                    />
                  ) : (
                    <span className="relative block h-[63px] w-[63px] sm:h-[106px] sm:w-[106px]">
                      <SmartImage
                        src={SLOT_ILLUSTRATIONS[i % SLOT_ILLUSTRATIONS.length]}
                        alt=""
                        fit="contain"
                        sizes="(max-width:640px) 63px, 106px"
                        quality={80}
                      />
                    </span>
                  )}
                </span>
                {count && (
                  <span className="absolute bottom-[3px] right-[-4px] flex min-h-[23px] min-w-[23px] items-center justify-center rounded-full bg-black px-2 py-1 text-[10px] font-semibold leading-none text-white sm:bottom-[6px] sm:right-[-6px] sm:min-h-[36px] sm:min-w-[36px] sm:px-[13px] sm:py-[7px] sm:text-[17px]">
                    {count}
                  </span>
                )}
              </span>
              <span className="text-center text-[15px] font-medium text-ink-700 group-hover:text-ink-900 sm:text-[25px]">
                {b.label}
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
