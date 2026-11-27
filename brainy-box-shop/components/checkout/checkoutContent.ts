/**
 * Merchant-editable checkout copy + payment logos (from the portal's
 * "Checkout page" editor). The server checkout page loads this via
 * loadPageContent('checkout', CHECKOUT_DEFAULTS) and passes it down to the
 * client checkout components. Every field falls back to the sensible
 * defaults below, so an un-configured tenant still gets a full checkout.
 */
export interface PaymentLogo {
  image?: string;
  label?: string;
}

export interface CheckoutContent {
  heading: {
    pageTitle: string;
    shippingTitle: string;
    summaryTitle: string;
  };
  payment: {
    title: string;
    // Merchant toggles: hide a whole payment option from checkout.
    codEnabled: boolean;
    codLabel: string;
    codSub: string;
    otherEnabled: boolean;
    otherLabel: string;
    otherSub: string;
    logos: PaymentLogo[];
  };
  baby: {
    title: string;
    hint: string;
  };
}

// Passed to loadPageContent() as the defaults, and used as the fallback
// when the page prop isn't provided.
export const CHECKOUT_DEFAULTS: CheckoutContent = {
  heading: {
    pageTitle: 'Checkout',
    shippingTitle: 'Shipping Details',
    summaryTitle: 'Your Order',
  },
  payment: {
    title: 'Payment Methods',
    codEnabled: true,
    codLabel: 'Cash on Delivery',
    codSub: 'Pay with cash on delivery',
    otherEnabled: true,
    otherLabel: 'Other Payment Methods',
    otherSub: 'Make payment through bKash, Nagad, Rocket',
    logos: [],
  },
  baby: {
    title: 'Tell us about your little one 🎁',
    hint: 'We’ll pick perfectly age-matched toys — and send a sweet birthday surprise!',
  },
};
