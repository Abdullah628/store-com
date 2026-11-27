import { PopupCampaign } from '../models/popupCampaign.model.js';
import { matchesAudience } from './automation.service.js';

function hasAudienceConstraints(audience) {
  if (!audience) return false;
  return !!(
    audience.segments?.length ||
    audience.includeTags?.length ||
    audience.excludeTags?.length ||
    audience.minStarRating ||
    audience.minLifetimeOrders
  );
}

// Picks ONE campaign to show a given storefront visitor: active, inside its
// date window, coupon still active, matching targetVisitor, and (for
// registered visitors only — there's no Customer doc to test an anonymous
// visitor's segment against) matching audience. Highest `priority` wins;
// ties broken by oldest campaign first, so results are deterministic
// (unlike the old single Coupon.findOne({isPopupOffer:true}) lookup it
// replaces, which had no sort at all).
export async function selectCampaignForVisitor(companyId, { customer, isRegistered } = {}) {
  const now = new Date();
  const campaigns = await PopupCampaign.find({ companyId, isActive: true })
    .sort({ priority: -1, createdAt: 1 })
    .populate('couponId');

  for (const campaign of campaigns) {
    const coupon = campaign.couponId;
    if (!coupon || !coupon.isActive) continue;
    if (campaign.startsAt && now < campaign.startsAt) continue;
    if (campaign.endsAt && now > campaign.endsAt) continue;

    if (campaign.targetVisitor === 'registered' && !isRegistered) continue;
    if (campaign.targetVisitor === 'unregistered' && isRegistered) continue;

    if (isRegistered && hasAudienceConstraints(campaign.audience)) {
      if (!matchesAudience(customer, campaign.audience)) continue;
    }

    return campaign;
  }
  return null;
}
