'use client';

import { useState, ReactNode } from 'react';
import type {
  ProductReviewsResponse,
  ProductSeoMerged,
  VideoReviewsResponse,
} from '@/lib/types';
import ReviewsTab from './ReviewsTab';
import VideoFeedbacksTab from './VideoFeedbacksTab';
import ProductFaqTab from './ProductFaqTab';

/**
 * Tab row above the long-form product info. Switches between:
 *   · Product Details — the long description + structured cards
 *   · FAQ (n) — the merchant's per-product SEO FAQ (only when set)
 *   · Review (n) — distribution chart + composer + cards
 *   · Video Feedbacks — vertical video carousel + lightbox player
 *
 * The FAQ tab appears between Details and Review, and only when the
 * product actually has FAQ entries (from the portal SEO editor).
 *
 * Heavy data loads are passed in from the page (server-side) so the tab
 * content is ready the moment the visitor clicks. No extra round trip.
 *
 * EVERY tab's content is rendered into the HTML at all times — clicking a
 * tab only toggles CSS visibility. Search engines and AI crawlers read the
 * description, FAQ, reviews and video captions without clicking anything.
 */
type TabKey = 'details' | 'faq' | 'reviews' | 'videos';

export default function ProductTabs({
  productSlug,
  details,
  faqs = [],
  reviews,
  videoReviews,
}: {
  productSlug: string;
  details: ReactNode;
  faqs?: ProductSeoMerged['faqs'];
  reviews: ProductReviewsResponse;
  videoReviews: VideoReviewsResponse;
}) {
  const [tab, setTab] = useState<TabKey>('details');

  const faqItems = (faqs || []).filter((f) => f?.question?.trim());
  const hasFaq = faqItems.length > 0;

  const tabs = [
    { key: 'details', label: 'Product Details' },
    ...(hasFaq ? [{ key: 'faq', label: `FAQ (${faqItems.length})` }] : []),
    { key: 'reviews', label: `Review (${reviews.summary.total})` },
    {
      key: 'videos',
      label: `Video Feedbacks${
        videoReviews.items.length > 0 ? ` (${videoReviews.items.length})` : ''
      }`,
    },
  ] as { key: TabKey; label: string }[];

  return (
    <section className="mx-auto max-w-page px-4 sm:px-6">
      {/* One row on every screen: spread across the width on phones, and
          scrolls sideways instead of wrapping if a 4th (FAQ) tab won't fit. */}
      <div
        role="tablist"
        aria-label="Product information"
        className="flex items-center justify-between gap-3 overflow-x-auto whitespace-nowrap border-b border-ink-100 [scrollbar-width:none] sm:justify-start sm:gap-8 [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => {
          const isActive = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`product-tab-${t.key}`}
              aria-selected={isActive}
              aria-controls={`product-panel-${t.key}`}
              onClick={() => setTab(t.key)}
              className={`relative shrink-0 pb-3 text-[13px] font-medium transition sm:text-sm ${
                isActive ? 'text-ink-900' : 'text-ink-500 hover:text-ink-700'
              }`}
              aria-current={isActive}
            >
              {t.label}
              {isActive && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-ink-900" />
              )}
            </button>
          );
        })}
      </div>

      {/* All panels stay in the HTML; the inactive ones are just hidden. */}
      <div className="mt-6">
        <Panel tabKey="details" active={tab}>
          {details}
        </Panel>
        {hasFaq && (
          <Panel tabKey="faq" active={tab}>
            <ProductFaqTab faqs={faqItems} />
          </Panel>
        )}
        <Panel tabKey="reviews" active={tab}>
          <ReviewsTab
            productSlug={productSlug}
            initialSummary={reviews.summary}
            initialReviews={reviews.items}
          />
        </Panel>
        <Panel tabKey="videos" active={tab}>
          {/* Collapsed video cards without a poster skip fetching video
              metadata until the tab is opened. */}
          <VideoFeedbacksTab videos={videoReviews.items} visible={tab === 'videos'} />
        </Panel>
      </div>
    </section>
  );
}

function Panel({
  tabKey,
  active,
  children,
}: {
  tabKey: TabKey;
  active: TabKey;
  children: ReactNode;
}) {
  return (
    <div
      id={`product-panel-${tabKey}`}
      role="tabpanel"
      aria-labelledby={`product-tab-${tabKey}`}
      className={tabKey === active ? '' : 'hidden'}
    >
      {children}
    </div>
  );
}
