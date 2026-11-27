import type { CSSProperties } from 'react';
import Image, { getImageProps } from 'next/image';
import { preload } from 'react-dom';
import { assetSrc } from '@/lib/assetUrl';

/**
 * The one image component the whole storefront uses. Wraps next/image
 * in `fill` mode so callers keep their existing aspect-ratio
 * containers (just add `relative` to the parent) and get, for free:
 *
 *   · AVIF/WebP with a responsive srcset (smaller mobile payloads → LCP)
 *   · lazy-loading by default; `priority` for above-the-fold LCP images
 *   · reserved space via the parent's aspect ratio (no CLS)
 *   · a graceful placeholder when src is empty
 *
 * Usage — drop into any sized, `relative` container:
 *
 *   <div className="relative aspect-square w-full overflow-hidden rounded-card bg-ink-100">
 *     <SmartImage src={img.src} alt={img.alt} sizes="(max-width:640px) 50vw, 25vw" />
 *   </div>
 *
 * `sizes` MUST describe the rendered width at each breakpoint so the
 * browser downloads the right candidate — pass a realistic value per
 * usage (grid cell width, not 100vw, unless it's a full-bleed hero).
 *
 * `mobileSrc` swaps in a different photo below the `sm` breakpoint (art
 * direction via <picture>), so phones download only the mobile photo.
 */
export default function SmartImage({
  src,
  alt,
  sizes = '100vw',
  priority = false,
  fit = 'cover',
  className = '',
  quality = 65,
  mobileSrc,
  mobileSizes = '100vw',
}: {
  src: string;
  alt: string;
  sizes?: string;
  priority?: boolean;
  fit?: 'cover' | 'contain';
  className?: string;
  quality?: number;
  mobileSrc?: string;
  mobileSizes?: string;
}) {
  if (src && mobileSrc) {
    return (
      <ArtDirectedImage
        src={src}
        mobileSrc={mobileSrc}
        alt={alt}
        sizes={sizes}
        mobileSizes={mobileSizes}
        priority={priority}
        fit={fit}
        className={className}
        quality={quality}
      />
    );
  }
  if (!src) {
    // Empty state fills the parent so layout stays stable.
    return (
      <span
        aria-hidden
        className={`absolute inset-0 flex items-center justify-center bg-ink-100 text-xs text-ink-600 ${className}`}
      >
        No image
      </span>
    );
  }
  // The portal image picker encodes hints in a URL hash:
  //   `…/photo.png#fit=contain`         → object-fit override
  //   `…/photo.png#pos=70_30`           → focal point (object-position %)
  //   `…/photo.png#scale=120`           → display-size multiplier (50-150 %)
  //   `…/photo.png#fit=contain&pos=…`   → any combination
  // When present they win over the props. We strip the hash before
  // handing the URL to next/image.
  let cleanSrc = src;
  let effectiveFit = fit;
  let objectPosition: string | undefined;
  let scale = 100;
  const hashIdx = src.indexOf('#');
  if (hashIdx !== -1) {
    cleanSrc = src.slice(0, hashIdx);
    const params = new URLSearchParams(src.slice(hashIdx + 1));
    const hintedFit = params.get('fit');
    if (hintedFit === 'cover' || hintedFit === 'contain') effectiveFit = hintedFit;
    const pos = params.get('pos');
    if (pos) {
      const [x, y] = pos.split('_');
      if (x !== undefined && y !== undefined) objectPosition = `${x}% ${y}%`;
    }
    const sc = Number(params.get('scale'));
    if (Number.isFinite(sc) && sc > 0) scale = Math.min(150, Math.max(50, sc));
  }
  // The display-size multiplier scales the image inside its slot. Only
  // meaningful for object-contain (cover already fills the slot fully);
  // matches the portal editor's preview behaviour.
  const scaleTransform =
    scale !== 100 && effectiveFit === 'contain'
      ? `scale(${scale / 100})`
      : undefined;
  const finalSrc = assetSrc(cleanSrc);
  // Images served from OUR server (/api/uploads/…, mirrored product/category/
  // page images + branding) must BYPASS next/image's optimizer. The optimizer
  // runs on the storefront's Next server and fetches the source URL from its
  // OWN origin — but the Next server does not serve /api/uploads (only the
  // backend does, via nginx). So optimizing a relative /api/uploads path fails
  // with "isn't a valid image" (HTTP 400) and the image breaks. The browser,
  // however, CAN reach /api/uploads directly (nginx proxies it), so we mark
  // these `unoptimized` — Next then emits the URL as-is and the browser loads
  // it straight from our server. Remote WooCommerce/CDN images (absolute
  // https hosts) still go through the optimizer as before.
  const isLocalUpload = finalSrc.startsWith('/api/uploads/');
  const style = {
    ...(objectPosition && effectiveFit !== 'contain' ? { objectPosition } : {}),
    ...(scaleTransform ? { transform: scaleTransform } : {}),
  };
  const fitClass = `${effectiveFit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`;

  // A fixed-size slot (`sizes="48px"`: badges, avatars, thumbnails) still
  // gets next/image's full 14-width srcset, 64w…1920w — ~2 KB of HTML per
  // image, and the footer alone has 19 of them. The browser only ever
  // picks a width between 1× and 3× the slot, so the rest are dropped.
  // Same candidates in range → the same file is chosen on every screen.
  const fixedPx = /^\s*(\d+(?:\.\d+)?)px\s*$/.exec(sizes);
  if (fixedPx && !priority && !isLocalUpload) {
    const { props } = getImageProps({
      src: finalSrc,
      alt: alt || '',
      fill: true,
      sizes,
      quality,
      loading: 'lazy',
      style,
      className: fitClass,
    });
    const trimmed = trimSrcSet(props.srcSet, Number(fixedPx[1]));
    return <img {...props} srcSet={trimmed.srcSet} src={trimmed.src || props.src} />;
  }

  return (
    <Image
      // Rewrite baked-in absolute upload URLs to same-origin relative
      // paths so they load from any host (dev tunnel, phone, prod).
      src={finalSrc}
      alt={alt || ''}
      fill
      sizes={sizes}
      priority={priority}
      // `priority` alone preloads the photo, but at the browser's default
      // LOW priority for images — so on the shop/category grids the
      // first-row photo (the page's LCP) queued behind ~100 KB of
      // framework JS. High priority lets it through first.
      fetchPriority={priority ? 'high' : undefined}
      // Non-priority images load lazily; this is next/image's default
      // but we make it explicit for clarity.
      loading={priority ? undefined : 'lazy'}
      quality={quality}
      unoptimized={isLocalUpload}
      // Focal point (cover only) + display-size multiplier (contain only).
      style={style}
      className={fitClass}
    />
  );
}

// Keep the srcset candidates a `px`-wide slot can use: from the smallest
// one at least 1× the slot up to the first one covering 3× (the densest
// phone screens). next/image URLs are percent-encoded, so ", " only ever
// separates candidates.
function trimSrcSet(srcSet: string | undefined, slotPx: number) {
  if (!srcSet) return { srcSet, src: undefined };
  const all = srcSet.split(', ').map((c) => {
    const [url, w] = c.trim().split(/\s+/);
    return { url, w: parseInt(w, 10) };
  });
  if (all.some((c) => !Number.isFinite(c.w))) return { srcSet, src: undefined };
  const keep: typeof all = [];
  for (const c of all) {
    if (c.w < slotPx) continue;
    keep.push(c);
    if (c.w >= slotPx * 3) break;
  }
  if (keep.length === 0) keep.push(all[all.length - 1]);
  return {
    srcSet: keep.map((c) => `${c.url} ${c.w}w`).join(', '),
    src: keep[keep.length - 1].url,
  };
}

// Reads the portal picker's fit/focal-point hash hints (see above) for one
// photo of an art-directed pair. The display-size multiplier isn't
// supported here — it only applies to object-contain images.
function readHints(src: string, fit: 'cover' | 'contain') {
  const hashIdx = src.indexOf('#');
  if (hashIdx === -1) {
    const finalSrc = assetSrc(src);
    return { finalSrc, fit, pos: '50% 50%', local: finalSrc.startsWith('/api/uploads/') };
  }
  const params = new URLSearchParams(src.slice(hashIdx + 1));
  const hintedFit = params.get('fit');
  const [x, y] = (params.get('pos') || '').split('_');
  const finalSrc = assetSrc(src.slice(0, hashIdx));
  return {
    finalSrc,
    fit: hintedFit === 'cover' || hintedFit === 'contain' ? hintedFit : fit,
    pos: x && y ? `${x}% ${y}%` : '50% 50%',
    local: finalSrc.startsWith('/api/uploads/'),
  };
}

function ArtDirectedImage({
  src,
  mobileSrc,
  alt,
  sizes,
  mobileSizes,
  priority,
  fit,
  className,
  quality,
}: {
  src: string;
  mobileSrc: string;
  alt: string;
  sizes: string;
  mobileSizes: string;
  priority: boolean;
  fit: 'cover' | 'contain';
  className: string;
  quality: number;
}) {
  const desktop = readHints(src, fit);
  const mobile = readHints(mobileSrc, fit);
  // getImageProps doesn't turn `priority` into a fetch priority the way
  // <Image> does, so set it here.
  const shared = {
    alt: alt || '',
    fill: true,
    priority,
    quality,
    fetchPriority: priority ? 'high' : undefined,
  } as const;
  const { props: mobileProps } = getImageProps({
    ...shared,
    src: mobile.finalSrc,
    sizes: mobileSizes,
    unoptimized: mobile.local,
  });
  const { props: desktopProps } = getImageProps({
    ...shared,
    src: desktop.finalSrc,
    sizes,
    unoptimized: desktop.local,
  });
  // A priority <picture> gets NO preload from next/image — only the plain
  // <Image priority> path emits one — so the browser found the hero only
  // once the parser reached it in the body, behind the header markup and
  // the inline stylesheet. Lighthouse measured that wait as ~50% of the
  // home page's LCP. ReactDOM.preload writes the hint into <head> during
  // server rendering (a <link> rendered here would stay in the body, next
  // to the image, and help nothing). One per breakpoint, with the same
  // media query as the <source>, so a phone preloads only the phone photo.
  if (priority) {
    for (const [props, media] of [
      [mobileProps, '(max-width: 639px)'],
      [desktopProps, '(min-width: 640px)'],
    ] as const) {
      preload(props.src, {
        as: 'image',
        fetchPriority: 'high',
        media,
        ...(props.srcSet ? { imageSrcSet: props.srcSet, imageSizes: props.sizes } : {}),
      });
    }
  }
  // Fit and focal point differ per photo, so they switch with the same
  // breakpoint as the <source> (640px = Tailwind `sm`).
  const fitClass = `${mobile.fit === 'contain' ? 'max-sm:object-contain' : 'max-sm:object-cover'} ${
    desktop.fit === 'contain' ? 'sm:object-contain' : 'sm:object-cover'
  }`;
  return (
    <picture>
      <source
        media="(max-width: 639px)"
        srcSet={mobileProps.srcSet || mobileProps.src}
        sizes={mobileProps.srcSet ? mobileProps.sizes : undefined}
      />
      <img
        {...desktopProps}
        style={
          {
            ...desktopProps.style,
            '--bb-pos-m': mobile.pos,
            '--bb-pos': desktop.pos,
          } as CSSProperties
        }
        className={`${fitClass} max-sm:[object-position:var(--bb-pos-m)] sm:[object-position:var(--bb-pos)] ${className}`}
      />
    </picture>
  );
}
