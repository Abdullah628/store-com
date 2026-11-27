'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ProductDetail } from '@/lib/types';
import { fmtPrice, cleanRichHtml } from '@/lib/format';
import { useUiT } from '@/lib/useLang';
import { useCart } from '@/lib/cart';
import { setBuyNowItem } from '@/lib/buyNow';
import { flyToCart } from '@/lib/flyToCart';
import { trackAddToCart } from '@/lib/tracking';
import { getSavedOrders, hasUsedOffer, isSignedIn } from '@/lib/account';
import WishlistButton from '@/components/shared/WishlistButton';
import RestockNotifyForm from '@/components/product/RestockNotifyForm';
import ProductStickyBar from '@/components/product/ProductStickyBar';
import ProductReactions from '@/components/product/ProductReactions';
import { setProductWhatsAppMessage } from '@/lib/productWhatsApp';
import { colorSwatch } from '@/lib/colorSwatch';
import { setSelectedColor } from '@/lib/selectedColor';
import {
  OPEN_LEAD_POPUP_EVENT,
  REQUEST_LEAD_POPUP_EVENT,
} from '@/components/cart/LeadCapturePopup';

import { offerAmount, type LeadOffer } from '@/lib/offerText';

/**
 * The product information / purchase panel: name, price + qty, variant
 * swatches, Add To Cart / Buy Now, the popup's coupon offer, short
 * description and trust row. Sales badges and the wishlist heart are drawn
 * on the gallery image; share icons sit in the breadcrumb row; WhatsApp and
 * Call are the floating buttons — this panel just hands them the
 * product's pre-filled order message.
 */
export default function BuyBox({
  product,
  offer = null,
  productUrl = '',
  storeName = '',
}: {
  product: ProductDetail;
  /** The lead-capture popup's coupon offer, advertised under the buttons. */
  offer?: LeadOffer | null;
  /** Absolute product URL, included in the WhatsApp message. */
  productUrl?: string;
  storeName?: string;
}) {
  const [qty, setQty] = useState(1);
  const cart = useCart();
  const router = useRouter();
  const t = useUiT();
  const variant = product.variations[0];

  // Colours come from the product's "Color" attribute — what the portal
  // writes when a merchant picks colours, whether or not the product is a
  // variable one in WooCommerce (a simple product with two colours still
  // lets the shopper say which one they want). Falls back to the first
  // variation-flagged attribute, or no swatches at all.
  const colorAttr =
    product.attributes.find((a) => /^colou?r$/i.test(String(a.name || '').trim())) ||
    product.attributes.find((a) => a.variation && /colou?r/i.test(a.name)) ||
    product.attributes.find((a) => a.variation);

  // Only real, non-empty options render as swatches. WC sometimes stores a
  // blank/whitespace option (a mis-configured attribute) which was showing
  // up as an empty grey pill — filter those out so it never renders.
  const colorOptions = (colorAttr?.options || [])
    .map((o) => String(o).trim())
    .filter(Boolean);

  const [selectedColor, setColor] = useState(colorOptions[0] || '');

  // Strip stray empty elements from the short description (a mis-saved
  // rich-text artifact was showing as an empty bordered "pill").
  const cleanShortDesc = cleanRichHtml(product.shortDescription);

  const price = product.salePrice || product.price || variant?.price || '';
  const unitPrice = Number(price) || 0;
  const stockQty = product.stockQuantity ?? null;
  const showLowStock =
    product.stockStatus === 'instock' && stockQty != null && stockQty > 0 && stockQty <= 10;

  function buildLine() {
    return {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      imageSrc: product.images[0]?.src,
      imageAlt: product.images[0]?.alt || product.name,
      unitPrice,
      variantLabel: colorAttr ? selectedColor : '',
      category: product.categories?.[0]?.name,
      qty,
    };
  }

  function handleAddToCart(e?: React.MouseEvent) {
    // Fly the product image into the sticky cart; skip auto-opening the
    // drawer so it doesn't cover the animation.
    flyToCart(e?.currentTarget, product.images[0]?.src);
    cart.addItem(buildLine(), { openDrawer: false });
    // Offer the popup campaign's coupon on the first add to cart. The
    // popup applies its own rules, so returning customers and anyone who
    // already closed it are left alone.
    window.dispatchEvent(new Event(REQUEST_LEAD_POPUP_EVENT));
  }

  function handleBuyNow() {
    // Buy Now does NOT add the product to the cart — it stashes a one-off
    // line and checks out with just this item, so the cart is left exactly
    // as the shopper had it. The checkout reads ?buynow=1 to use that line.
    // It bypasses cart.addItem() (which fires GA4 add_to_cart on its own),
    // so fire the event explicitly here to keep the funnel complete.
    setBuyNowItem(buildLine());
    trackAddToCart(product, qty, colorAttr ? selectedColor : undefined);
    router.push('/checkout?buynow=1');
  }

  // Pre-filled Bangla WhatsApp order message with the product name,
  // price + a direct link so the merchant knows exactly what's wanted.
  // Handed to the floating WhatsApp button while this page is open, and
  // kept in step with the chosen quantity / colour.
  const priceLabel = fmtPrice(product.salePrice || product.price);
  const waMessage =
    `আসসালামু আলাইকুম${storeName ? ` (${storeName})` : ''} 👋\n` +
    `আমি এই প্রোডাক্টটি অর্ডার করতে চাই:\n\n` +
    `🧸 ${product.name}\n` +
    (priceLabel ? `💰 দাম: ${priceLabel}\n` : '') +
    (colorAttr && selectedColor ? `🎨 ${colorAttr.name}: ${selectedColor}\n` : '') +
    `📦 পরিমাণ: ${qty} টি\n` +
    (productUrl ? `\n🔗 ${productUrl}\n` : '') +
    `\nঅনুগ্রহ করে অর্ডার এবং ডেলিভারি সম্পর্কে জানাবেন। ধন্যবাদ! 🙏`;

  useEffect(() => {
    setProductWhatsAppMessage(waMessage);
    return () => setProductWhatsAppMessage(null);
  }, [waMessage]);

  const inStock = product.stockStatus === 'instock';

  return (
    // On mobile we use flex + `order-*` so the purchase actions (Buy Now /
    // Add to Cart / offer / WhatsApp / Call) sit RIGHT UNDER the price. On
    // sm+ every child gets `sm:order-none`, restoring natural DOM order.
    <div className="flex flex-col gap-3 sm:gap-5">
      <h1 className="order-1 text-xl font-semibold text-ink-900 sm:order-none sm:text-3xl">
        {product.name}
      </h1>

      <div className="order-2 flex items-center justify-between gap-3 sm:order-none">
        <div className="flex flex-wrap items-baseline gap-x-2.5 sm:gap-x-3">
          <span className="text-2xl font-bold text-ink-900 sm:text-4xl">
            {fmtPrice(price)}
          </span>
          {product.onSale && product.regularPrice && (
            <span className="text-sm text-ink-500 line-through sm:text-base">
              {fmtPrice(product.regularPrice)}
            </span>
          )}
        </div>
        {inStock && (
          <div className="flex shrink-0 items-center rounded-full border border-ink-200 px-1">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="flex h-9 w-9 items-center justify-center text-lg text-ink-700 hover:text-ink-900"
            >
              −
            </button>
            <span className="min-w-[1.75rem] text-center text-sm font-semibold text-ink-900">
              {qty}
            </span>
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => setQty((q) => q + 1)}
              className="flex h-9 w-9 items-center justify-center text-lg text-ink-700 hover:text-ink-900"
            >
              +
            </button>
          </div>
        )}
      </div>

      {cleanShortDesc && (
        <div
          className="prose prose-sm order-7 max-w-none text-sm leading-relaxed text-ink-600 sm:order-none"
          dangerouslySetInnerHTML={{ __html: cleanShortDesc }}
        />
      )}

      {/* Heart reaction + "N people viewed this" — real, per-visitor
          engagement recorded on our server. */}
      <ProductReactions
        slug={product.slug}
        className="order-8 border-y border-ink-100 py-3 sm:order-none"
      />

      {colorAttr && colorOptions.length > 0 && (
        <div className="order-3 sm:order-none">
          <p className="text-sm text-ink-700">
            <span className="font-medium">{colorAttr.name}</span>
            <span className="text-ink-500"> : {selectedColor || colorOptions[0]}</span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {colorOptions.map((opt) => {
              // The exact shade the merchant picked wins; otherwise fall
              // back to the name→colour table below.
              const swatch = colorSwatch(opt, product.colorSwatches?.[opt]);
              const isActive = opt === selectedColor;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setColor(opt);
                    // Tell the gallery to show this colour's photo.
                    setSelectedColor(opt);
                  }}
                  aria-label={`Colour: ${opt}`}
                  title={opt}
                  aria-pressed={isActive}
                  className={`h-9 w-9 rounded-full border-2 ${
                    isActive ? 'border-ink-900' : 'border-transparent'
                  } p-0.5`}
                >
                  <span
                    className="block h-full w-full rounded-full"
                    style={{ background: swatch }}
                  />
                </button>
              );
            })}
          </div>
          {/* The colours as plain text: shoppers scanning the page (and
              search engines) shouldn't have to decode swatch colours. */}
          {colorOptions.length > 1 && (
            <p className="mt-2 text-xs text-ink-500">
              Available in {colorOptions.join(', ')}
            </p>
          )}
        </div>
      )}

      {showLowStock && (
        <p className="order-4 flex items-center gap-2 text-sm font-medium text-rose-600 sm:order-none">
          <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
          Only {stockQty} items in stock!
        </p>
      )}

      {/* Purchase action block — rises to just under the price on mobile
          (order-5), natural position on sm+. */}
      <div className="order-5 flex flex-col gap-3 sm:order-none sm:contents">
      {!inStock ? (
        // Out of stock — can't buy, so the call to action is to save it
        // to the wishlist for when it's restocked.
        <div className="space-y-3">
          <p className="flex items-center gap-2 rounded-xl bg-ink-50 px-4 py-3 text-sm font-medium text-ink-700">
            <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
            Currently out of stock — save it and check back soon.
          </p>
          <WishlistButton
            product={product}
            variant="inline"
            addLabel="Add to Wishlist"
            savedLabel="Saved to Wishlist"
            className="w-full justify-center py-3"
          />
          <div className="border-t border-ink-100 pt-4">
            <RestockNotifyForm slug={product.slug} />
          </div>
        </div>
      ) : (
        <>
          {/* Add To Cart (teal, shine sweep + the popup campaign's offer
              badge) then Buy Now (black) — equal halves. */}
          <div className="mt-1 hidden grid-cols-2 gap-2.5 sm:grid sm:gap-3">
            {/* 13px on 360px phones so the Bangla label (কার্টে যোগ করুন)
                fits in half the row without truncating. */}
            <div className="relative">
              <button
                type="button"
                onClick={handleAddToCart}
                className="bb-shine relative flex h-12 w-full items-center justify-center gap-1.5 overflow-hidden rounded-full bg-[#1B7B91] px-2.5 text-[13px] font-bold text-white transition hover:bg-[#166779] min-[400px]:text-sm sm:gap-2 sm:px-3 sm:text-base"
              >
                <CartIcon className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5" />
                <span className="truncate">{t('addToCart')}</span>
              </button>
              {offer && <OfferBadge offer={offer} />}
            </div>
            <button
              type="button"
              onClick={handleBuyNow}
              className="flex h-12 items-center justify-center gap-1.5 rounded-full bg-ink-900 px-2.5 text-[13px] font-bold text-white transition hover:bg-ink-800 active:scale-[0.98] min-[400px]:text-sm sm:gap-2 sm:px-3 sm:text-base"
            >
              <BoltIcon className="h-[18px] w-[18px] shrink-0 sm:h-5 sm:w-5" />
              <span className="truncate">{t('buyNow')}</span>
            </button>
          </div>

          {offer && <OfferStrip offer={offer} />}

          {/* Phones: the same two buttons, pinned to the bottom of the
              screen so they are always in reach. Hidden on sm+, where the
              row above is beside the gallery and never scrolls far. */}
          <ProductStickyBar
            price={price}
            onAddToCart={handleAddToCart}
            onBuyNow={handleBuyNow}
            offerLabel={offer ? offerAmount(offer, t) : ''}
          />
        </>
      )}
      </div>

      <div className="order-10 sm:order-none sm:contents">
        <TrustBadgeRow />
        <PickupCard />
      </div>
    </div>
  );
}

function TrustBadgeRow() {
  return (
    <div className="grid grid-cols-3 gap-3 pt-2 text-center">
      <Badge label="Fast delivery" icon={ShippingIcon} />
      <Badge label="Safe toy" icon={ShieldIcon} />
      <Badge label="Safe checkout" icon={LockIcon} />
    </div>
  );
}

function Badge({
  label,
  icon: Icon,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <Icon className="h-5 w-5 text-ink-700" />
      <span className="text-xs text-ink-700">{label}</span>
    </div>
  );
}

// Reassurance card — safe, quality-checked toys (replaces the store-pickup
// card, which we don't offer). Desktop only.
function PickupCard() {
  return (
    <div className="hidden items-center gap-3 rounded-card border border-ink-200 bg-white p-3 sm:flex">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-[#1B7B91]/10 text-[#1B7B91]">
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </span>
      <div className="flex-1">
        <p className="text-sm font-medium text-ink-900">
          Safe &amp; quality-checked toys
        </p>
        <p className="text-xs text-ink-500">
          Non-toxic, child-safe materials — inspected before delivery.
        </p>
      </div>
    </div>
  );
}

// Advertises the lead-capture popup's coupon right under the buy buttons,
// so shoppers see the discount before deciding (the popup itself only
// appears after add-to-cart or a delay). Only for shoppers who can still
// take it — the same rules the popup applies before it opens: not a
// returning customer, and not someone who has already claimed the popup's
// coupon or applied one at checkout (hasUsedOffer). Starts `true` so the
// server-rendered page (what a first-time visitor from an ad gets) already
// has it in place; it drops out after load for everyone else.
function useOfferEligibility() {
  const [eligible, setEligible] = useState(true);

  useEffect(() => {
    function read() {
      setEligible(!hasUsedOffer() && !isSignedIn() && getSavedOrders().length === 0);
    }
    read();
    window.addEventListener('bb-account-changed', read);
    return () => window.removeEventListener('bb-account-changed', read);
  }, []);

  return eligible;
}

// The campaign's offer, as a small badge on the Add To Cart button, so the
// discount is visible before the shopper commits. The strip below spells
// it out — this one is decorative, hence aria-hidden.
function OfferBadge({ offer }: { offer: LeadOffer }) {
  const t = useUiT();
  const eligible = useOfferEligibility();
  if (!eligible) return null;
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -top-2 right-1 z-10 max-w-[92%] truncate rounded-full bg-[#15803D] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white shadow-sm ring-2 ring-white"
    >
      {offerAmount(offer, t)}
    </span>
  );
}

function OfferStrip({ offer }: { offer: LeadOffer }) {
  const t = useUiT();
  const eligible = useOfferEligibility();

  if (!eligible) return null;

  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_LEAD_POPUP_EVENT))}
      className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-emerald-400 bg-emerald-50 px-3 py-2 text-left transition hover:bg-emerald-100"
    >
      <GiftIcon className="h-6 w-6 shrink-0 text-[#15803D]" />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-sm font-bold text-[#166534]">{offerAmount(offer, t)}</span>
        <span className="block text-xs text-ink-600">{t('offerFirstOrder')}</span>
      </span>
      <span className="shrink-0 rounded-full bg-[#15803D] px-3 py-1.5 text-xs font-bold text-white">
        {t('offerClaim')}
      </span>
    </button>
  );
}

function GiftIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

function CartIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 4h2l2.4 12.4a1 1 0 0 0 1 .8h8.4a1 1 0 0 0 1-.8L20 8H6" />
      <circle cx="9" cy="20" r="1.2" />
      <circle cx="17" cy="20" r="1.2" />
    </svg>
  );
}

function BoltIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M13 2 4.5 13.5H11l-1 8.5L19.5 10H13l0-8Z" />
    </svg>
  );
}

function ShippingIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <path d="M3 7h11v9H3z" />
      <path d="M14 10h4l3 3v3h-7" />
      <circle cx="7" cy="18" r="1.5" />
      <circle cx="17" cy="18" r="1.5" />
    </svg>
  );
}

function LockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" strokeLinecap="round" />
      <circle cx="12" cy="15.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

