'use client';

import { useEffect, useState } from 'react';
import { Play, X } from 'lucide-react';
import SmartImage from '@/components/shared/SmartImage';
import type { VideoReview } from '@/lib/types';
import { parseVideoUrl, withPlayerParams } from '@/lib/videoUrl';

/**
 * Video Feedbacks tab. Shows a row of portrait video cards (9:16
 * aspect) each with a poster image + Play badge. Clicking opens a
 * centred dark-backdrop lightbox with an HTML5 <video> player.
 *
 * Lightbox affordances:
 *   · close × button top-right
 *   · click backdrop to close
 *   · Escape key closes
 *   · arrow keys / on-screen prev-next cycle through clips
 *   · body scroll locked while the lightbox is open
 *
 * Phase 1 ships with the merchant uploading mp4 URLs through the
 * portal (model is ready). Phase 2 will add direct upload via the
 * portal once we wire a video transcode pipeline.
 */
export default function VideoFeedbacksTab({
  videos,
  visible = true,
}: {
  videos: VideoReview[];
  /** False while the tab is hidden: cards without a poster then skip
   *  fetching video metadata until it's opened. */
  visible?: boolean;
}) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Lock body scroll while lightbox is open.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (openIndex == null) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [openIndex]);

  // Keyboard nav.
  useEffect(() => {
    if (openIndex == null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpenIndex(null);
      if (e.key === 'ArrowRight') {
        setOpenIndex((i) =>
          i == null ? null : Math.min(videos.length - 1, i + 1),
        );
      }
      if (e.key === 'ArrowLeft') {
        setOpenIndex((i) => (i == null ? null : Math.max(0, i - 1)));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openIndex, videos.length]);

  if (videos.length === 0) {
    return (
      <p className="rounded-card border border-dashed border-ink-200 py-10 text-center text-sm text-ink-500">
        No video feedbacks yet.
      </p>
    );
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {videos.map((v, i) => (
          <VideoCard key={v.id} video={v} visible={visible} onOpen={() => setOpenIndex(i)} />
        ))}
      </div>

      {openIndex != null && (
        <VideoLightbox
          videos={videos}
          index={openIndex}
          onClose={() => setOpenIndex(null)}
          onNext={() =>
            setOpenIndex((i) =>
              i == null ? null : Math.min(videos.length - 1, i + 1),
            )
          }
          onPrev={() =>
            setOpenIndex((i) => (i == null ? null : Math.max(0, i - 1)))
          }
        />
      )}
    </>
  );
}

function VideoCard({
  video,
  visible,
  onOpen,
}: {
  video: VideoReview;
  visible: boolean;
  onOpen: () => void;
}) {
  const label = video.title || (video.reviewer ? `${video.reviewer}'s video feedback` : 'Video feedback');
  // A poster the merchant didn't upload: YouTube gives us one for free.
  const poster = video.posterUrl || parseVideoUrl(video.videoUrl).thumbnailUrl;
  return (
    // <figure> + caption: the title/reviewer are real text on the page, so
    // search engines (and anyone with the video muted) can read what each
    // clip is — a bare play button says nothing.
    <figure className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onOpen}
        className="group relative aspect-[9/16] overflow-hidden rounded-card bg-ink-100"
        aria-label={`Play video: ${label}`}
      >
        {poster ? (
          <SmartImage
            src={poster}
            alt={label}
            sizes="(max-width:640px) 50vw, 200px"
            className="transition group-hover:scale-105"
          />
        ) : (
          <video
            src={video.videoUrl}
            title={label}
            muted
            preload={visible ? 'metadata' : 'none'}
            playsInline
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-ink-900 shadow-lg">
            <Play className="h-5 w-5" fill="currentColor" />
          </span>
        </span>
      </button>
      <figcaption className="px-0.5">
        <span className="line-clamp-2 text-[13px] font-medium text-ink-900">{label}</span>
        {video.reviewer && video.title && (
          <span className="mt-0.5 block text-xs text-ink-500">{video.reviewer}</span>
        )}
      </figcaption>
    </figure>
  );
}

function VideoLightbox({
  videos,
  index,
  onClose,
  onNext,
  onPrev,
}: {
  videos: VideoReview[];
  index: number;
  onClose: () => void;
  onNext: () => void;
  onPrev: () => void;
}) {
  const current = videos[index];
  if (!current) return null;

  // Iframe-embed YouTube / Vimeo / TikTok URLs; native <video> for
  // direct mp4 / webm. Keeping the detection simple — any URL not
  // ending in mp4/webm/mov is treated as an embed.
  const isDirect = /\.(mp4|webm|mov)(\?.*)?$/i.test(current.videoUrl);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <button
        type="button"
        aria-label="Close video"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/70"
      />

      <div className="relative z-10 flex h-[90vh] max-h-[900px] w-[min(420px,90vw)] flex-col items-center">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close video"
          className="absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white text-ink-900 shadow"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="aspect-[9/16] w-full overflow-hidden rounded-card bg-black">
          {isDirect ? (
            <video
              key={current.id}
              src={current.videoUrl}
              poster={current.posterUrl || undefined}
              autoPlay
              controls
              playsInline
              className="h-full w-full"
            />
          ) : (
            <iframe
              key={current.id}
              src={withPlayerParams(parseVideoUrl(current.videoUrl).embedUrl || current.videoUrl, { autoplay: '1' })}
              title={current.title || `${current.reviewer || 'Customer'} video feedback`}
              className="h-full w-full"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
            />
          )}
        </div>

        {/* Caption strip */}
        {(current.title || current.reviewer) && (
          <div className="mt-3 w-full rounded-card bg-white/90 px-4 py-2 text-center text-sm text-ink-900 backdrop-blur">
            <p className="truncate font-medium">{current.title || current.reviewer}</p>
          </div>
        )}
      </div>

      {/* prev/next arrows */}
      {index > 0 && (
        <NavArrow direction="prev" onClick={onPrev} />
      )}
      {index < videos.length - 1 && (
        <NavArrow direction="next" onClick={onNext} />
      )}
    </div>
  );
}

function NavArrow({
  direction,
  onClick,
}: {
  direction: 'prev' | 'next';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={direction === 'prev' ? 'Previous video' : 'Next video'}
      className={`absolute top-1/2 z-10 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink-900 shadow ${
        direction === 'prev' ? 'left-6' : 'right-6'
      }`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
        <path
          d={direction === 'prev' ? 'm14 6-6 6 6 6' : 'm10 6 6 6-6 6'}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

// Minimal YouTube / Vimeo / TikTok embed mapper. Falls back to the
// original URL when we don't recognise it — most platforms allow a
// direct URL in an iframe as long as their embed flag is set on the
// source video.
