import mongoose from 'mongoose';
import { audienceSchema } from './coupon.model.js';

// A single "add to cart -> discount popup" campaign. Multiple can be active
// at once per company, each with its own coupon/copy/targeting/trigger —
// popupCampaign.service.js's selectCampaignForVisitor() picks ONE to show
// a given storefront visitor (priority desc, then oldest first, first match
// wins). Audience only applies to registered visitors — there's no
// Customer doc yet to test an anonymous visitor's segment against.
const triggerSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: ['add_to_cart', 'delay'], default: 'add_to_cart' },
    delaySeconds: { type: Number, default: 8, min: 1, max: 300 },
  },
  { _id: false },
);

const popupCampaignSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Popup wording. Blank = the storefront's built-in text, in the
    // shopper's language. `{offer}` in the headline/subheadline is replaced
    // by the coupon's value ("10% OFF", "৳100 OFF", "FREE SHIPPING").
    headline: { type: String, default: '', maxlength: 150 },
    subheadline: { type: String, default: '', maxlength: 250 },
    buttonLabel: { type: String, default: '', maxlength: 40 },
    // Success screen, after the shopper submits.
    successMessage: { type: String, default: '', maxlength: 150 },
    successNote: { type: String, default: '', maxlength: 200 },
    continueLabel: { type: String, default: '', maxlength: 40 },

    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true,
    },

    targetVisitor: {
      type: String,
      enum: ['both', 'registered', 'unregistered'],
      default: 'both',
    },
    // Only evaluated for registered visitors (matchesAudience needs a real
    // Customer doc to test against — see automation.service.js).
    audience: { type: audienceSchema, default: () => ({}) },

    trigger: { type: triggerSchema, default: () => ({}) },

    // Higher wins when several campaigns match the same visitor; ties
    // broken by createdAt ascending (oldest first) in the selector.
    priority: { type: Number, default: 0 },

    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },

    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

popupCampaignSchema.index({ companyId: 1, isActive: 1 });

popupCampaignSchema.methods.toJSON = function () {
  const o = this.toObject();
  o.id = o._id.toString();
  delete o._id;
  delete o.__v;
  return o;
};

export const PopupCampaign =
  mongoose.models.PopupCampaign || mongoose.model('PopupCampaign', popupCampaignSchema);
