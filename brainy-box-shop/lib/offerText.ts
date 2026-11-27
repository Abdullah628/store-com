/** A lead-capture campaign's reward, as the storefront shows it. */
export type LeadOffer = {
  type: 'percentage' | 'fixed' | 'free_shipping';
  value: number;
};

/** "৳50 OFF", "10% OFF" or "FREE SHIPPING" — the offer's headline amount. */
export function offerAmount(offer: LeadOffer, t: (key: string) => string) {
  if (offer.type === 'percentage') return `${offer.value}% ${t('leadPopupOffPercent')}`;
  if (offer.type === 'fixed') return `৳${offer.value} ${t('leadPopupOffPercent')}`;
  return t('leadPopupFreeShipping');
}
