import type { Lang } from './lang-constants';

/**
 * Static UI-string translations for interface chrome that isn't
 * merchant-editable content (shop filters, sort options, buttons,
 * placeholders…). Page CONTENT is translated via the sectionsBn system;
 * this covers the fixed labels the components hardcode.
 *
 * Usage: const t = uiT(lang);  t('sortBy')  → 'সাজান' when lang==='bn'.
 * Missing keys fall back to English, so a forgotten key is never blank.
 */
const STRINGS: Record<string, { en: string; bn: string }> = {
  // Filters / sidebar
  filters: { en: 'Filters', bn: 'ফিল্টার' },
  clearAll: { en: 'Clear all', bn: 'সব মুছুন' },
  apply: { en: 'Apply', bn: 'প্রয়োগ করুন' },
  availability: { en: 'Availability', bn: 'স্টক অবস্থা' },
  inStock: { en: 'In stock', bn: 'স্টকে আছে' },
  outOfStock: { en: 'Out of stock', bn: 'স্টকে নেই' },
  price: { en: 'Price', bn: 'দাম' },
  categories: { en: 'Categories', bn: 'ক্যাটাগরি' },
  minPrice: { en: 'Min', bn: 'সর্বনিম্ন' },
  maxPrice: { en: 'Max', bn: 'সর্বোচ্চ' },
  // Toolbar / sort
  sortBy: { en: 'Sort by', bn: 'সাজান' },
  sortBestSelling: { en: 'Best selling', bn: 'সর্বাধিক বিক্রিত' },
  sortNameAsc: { en: 'Alphabetically, A-Z', bn: 'বর্ণানুক্রমে, A-Z' },
  sortPriceAsc: { en: 'Price: low to high', bn: 'দাম: কম থেকে বেশি' },
  sortPriceDesc: { en: 'Price: high to low', bn: 'দাম: বেশি থেকে কম' },
  sortTopRated: { en: 'Top rated', bn: 'সর্বোচ্চ রেটেড' },
  products: { en: 'products', bn: 'পণ্য' },
  // Product card / grid
  chooseOptions: { en: 'Choose Options', bn: 'অপশন বাছুন' },
  chooseOptionsShort: { en: 'Options', bn: 'অপশন' },
  addToCart: { en: 'Add To Cart', bn: 'কার্টে যোগ করুন' },
  buyNow: { en: 'Buy Now', bn: 'এখনই কিনুন' },
  whatsApp: { en: 'WhatsApp', bn: 'হোয়াটসঅ্যাপ' },
  callNow: { en: 'Call Now', bn: 'কল করুন' },
  share: { en: 'Share', bn: 'শেয়ার' },
  // Confirm before an item leaves the cart.
  removeConfirmTitle: { en: 'Remove this item?', bn: 'পণ্যটি সরিয়ে ফেলবেন?' },
  removeConfirmBody: {
    en: 'It will be taken out of your cart. Popular toys can sell out fast.',
    bn: 'এটি আপনার কার্ট থেকে সরে যাবে। জনপ্রিয় খেলনাগুলো দ্রুত শেষ হয়ে যেতে পারে।',
  },
  removeConfirmKeep: { en: 'Keep it', bn: 'রেখে দিন' },
  removeConfirmYes: { en: 'Yes, remove', bn: 'হ্যাঁ, সরান' },
  showMore: { en: 'Show more', bn: 'আরও দেখুন' },
  showLess: { en: 'Show less', bn: 'কম দেখুন' },
  // Product-page strip advertising the lead-capture popup's coupon.
  offerFirstOrder: { en: 'on your first order', bn: 'প্রথম অর্ডারে' },
  offerClaim: { en: 'Get coupon', bn: 'কুপন নিন' },
  soldOut: { en: 'Sold out', bn: 'বিক্রি শেষ' },
  stockOut: { en: 'Stock Out', bn: 'স্টক শেষ' },
  shopNow: { en: 'Shop Now', bn: 'কিনুন' },
  noImage: { en: 'No image', bn: 'ছবি নেই' },
  recentlyViewed: { en: 'Recently Viewed Products', bn: 'সম্প্রতি দেখা পণ্য' },
  // Breadcrumb / misc
  home: { en: 'Home', bn: 'হোম' },
  shop: { en: 'Shop', bn: 'শপ' },
  shopAllProducts: { en: 'Shop all products', bn: 'সব পণ্য দেখুন' },
  noProductsMatch: {
    en: 'No products match these filters.',
    bn: 'এই ফিল্টারের সাথে মিল থাকা কোনো পণ্য নেই।',
  },
  searchPlaceholder: {
    en: 'What are you looking for?',
    bn: 'আপনি কী খুঁজছেন?',
  },

  // ── Checkout ──────────────────────────────────────────────────────
  checkout: { en: 'Checkout', bn: 'চেকআউট' },
  shippingDetails: { en: 'Shipping Details', bn: 'ডেলিভারির তথ্য' },
  // Checkout placeholders are kept short: on a phone two fields share a
  // row (~170px each), and the label above already says what goes in.
  fullName: { en: 'Full Name', bn: 'পূর্ণ নাম' },
  fullNamePh: { en: 'Full name', bn: 'পূর্ণ নাম' },
  phone: { en: 'Phone Number', bn: 'ফোন নম্বর' },
  phonePh: { en: '01XXXXXXXXX', bn: '01XXXXXXXXX' },
  emailOptional: { en: 'Email', bn: 'ইমেইল' },
  emailPh: { en: 'Email', bn: 'ইমেইল' },
  fullAddress: { en: 'Full Address', bn: 'সম্পূর্ণ ঠিকানা' },
  fullAddressPh: {
    en: 'House / road / area',
    bn: 'বাসা / রোড / এলাকা',
  },
  cityArea: { en: 'City / District', bn: 'শহর / জেলা' },
  cityAreaPh: { en: 'e.g. Dhaka', bn: 'যেমন ঢাকা' },
  selectDistrict: { en: 'District', bn: 'জেলা' },
  searchDistrict: { en: 'Search district…', bn: 'জেলা খুঁজুন…' },
  noDistrictMatch: { en: 'No district found', bn: 'কোনো জেলা পাওয়া যায়নি' },
  shippingPickDistrict: { en: 'Select district', bn: 'জেলা নির্বাচন করুন' },
  orderNote: { en: 'Order Note', bn: 'অর্ডার নোট' },
  orderNotePh: { en: 'Delivery instructions', bn: 'ডেলিভারি নির্দেশনা' },
  // Baby info
  babyInfo: { en: "Tell us about your little one 🎁", bn: 'আপনার সোনামণির কথা বলুন 🎁' },
  babyInfoHint: {
    en: 'We’ll pick perfectly age-matched toys — and send a sweet birthday surprise!',
    bn: 'আমরা বয়স-উপযোগী নিখুঁত খেলনা বাছাই করব — আর জন্মদিনে থাকবে মিষ্টি চমক!',
  },
  babyName: { en: "Baby's Name", bn: 'শিশুর নাম' },
  babyNamePh: { en: "Baby's name", bn: 'শিশুর নাম' },
  babyGender: { en: "Baby's Gender", bn: 'শিশুর লিঙ্গ' },
  selectGender: { en: 'Gender', bn: 'লিঙ্গ' },
  boy: { en: 'Boy', bn: 'ছেলে' },
  girl: { en: 'Girl', bn: 'মেয়ে' },
  other: { en: 'Other', bn: 'অন্যান্য' },
  babyDob: { en: "Baby's Birthday 🎂", bn: 'শিশুর জন্মদিন 🎂' },
  babyOptional: { en: 'Optional, but recommended', bn: 'ঐচ্ছিক, তবে সুপারিশকৃত' },
  // Order summary
  yourOrder: { en: 'Your Order', bn: 'আপনার অর্ডার' },
  cartEmpty: {
    en: 'Your cart is empty. Add some products before checking out.',
    bn: 'আপনার কার্ট খালি। চেকআউট করার আগে কিছু পণ্য যোগ করুন।',
  },
  qty: { en: 'Qty', bn: 'পরিমাণ' },
  subtotal: { en: 'Subtotal', bn: 'সাবটোটাল' },
  shipping: { en: 'Delivery charge', bn: 'ডেলিভারি চার্জ' },
  total: { en: 'Total', bn: 'সর্বমোট' },
  promoLabel: { en: 'Discount code', bn: 'ডিসকাউন্ট কোড' },
  promoPh: { en: 'Promo code', bn: 'প্রোমো কোড' },
  couponCheckFailed: {
    en: "Couldn't check this code — please try again.",
    bn: 'কোডটি যাচাই করা যায়নি — আবার চেষ্টা করুন।',
  },
  discount: { en: 'Discount', bn: 'ডিসকাউন্ট' },
  couponApplying: { en: 'Checking…', bn: 'যাচাই হচ্ছে…' },
  couponRemove: { en: 'Remove', bn: 'সরান' },
  couponRemovedRetry: {
    en: 'It has been removed and your total updated — please place the order again.',
    bn: 'কুপনটি সরিয়ে দেওয়া হয়েছে এবং আপনার মোট আপডেট হয়েছে — অনুগ্রহ করে আবার অর্ডার করুন।',
  },

  // Lead-capture popup (add to cart → discount for email/phone)
  leadPopupHeadline: { en: 'Get a discount on your order!', bn: 'আপনার অর্ডারে ডিসকাউন্ট নিন!' },
  leadPopupSubheadline: {
    en: "Leave your email and phone — we'll send you a code right away.",
    bn: 'আপনার ইমেইল ও ফোন নম্বর দিন — আমরা সাথে সাথে একটি কোড পাঠাব।',
  },
  leadPopupNamePh: { en: 'Your name', bn: 'আপনার নাম' },
  leadPopupNameRequired: { en: 'Please enter your name.', bn: 'অনুগ্রহ করে আপনার নাম লিখুন।' },
  leadPopupEmailPh: { en: 'Email address', bn: 'ইমেইল ঠিকানা' },
  leadPopupPhonePh: { en: 'Phone number', bn: 'ফোন নম্বর' },
  leadPopupSubmit: { en: 'Get my discount', bn: 'আমার ডিসকাউন্ট নিন' },
  leadPopupSubmitting: { en: 'Submitting…', bn: 'জমা হচ্ছে…' },
  leadPopupCodeIntro: { en: "Here's your code:", bn: 'এই যে আপনার কোড:' },
  leadPopupEmailed: { en: 'We also emailed it to you.', bn: 'আমরা এটি আপনার ইমেইলেও পাঠিয়েছি।' },
  leadPopupAllSet: { en: "You're all set!", bn: 'সব প্রস্তুত!' },
  leadPopupContinue: { en: 'Continue Shopping', bn: 'কেনাকাটা চালিয়ে যান' },
  leadPopupExclusive: { en: 'Exclusive offer', bn: 'বিশেষ অফার' },
  leadPopupOffPercent: { en: 'OFF', bn: 'ছাড়' },
  leadPopupOffFixed: { en: 'OFF your order', bn: 'ছাড় আপনার অর্ডারে' },
  leadPopupFreeShipping: { en: 'FREE SHIPPING', bn: 'ফ্রি ডেলিভারি' },
  leadPopupUnlock: { en: 'Unlock this offer — just tell us where to send it', bn: 'এই অফারটি আনলক করুন — কোথায় পাঠাবো শুধু বলুন' },
  placeOrder: { en: 'Place Order', bn: 'অর্ডার করুন' },
  placingOrder: { en: 'Placing order…', bn: 'অর্ডার হচ্ছে…' },
  paymentMethods: { en: 'Payment Methods', bn: 'পেমেন্ট পদ্ধতি' },
  payOnDelivery: { en: 'Cash on Delivery', bn: 'ক্যাশ অন ডেলিভারি' },
  payOnDeliverySub: {
    en: 'Pay with cash on delivery',
    bn: 'পণ্য হাতে পেয়ে নগদে পরিশোধ করুন',
  },
  otherPayment: { en: 'Other Payment Methods', bn: 'অন্যান্য পেমেন্ট পদ্ধতি' },
  otherPaymentSub: {
    en: 'Make payment through bKash, Nagad, Rocket',
    bn: 'বিকাশ, নগদ, রকেটের মাধ্যমে পরিশোধ করুন',
  },
  required: { en: 'required', bn: 'আবশ্যক' },
  fillRequired: {
    en: 'Please fill in the required fields:',
    bn: 'অনুগ্রহ করে আবশ্যক তথ্যগুলো পূরণ করুন:',
  },
  // Inline validation messages
  fieldRequired: { en: 'This field is required', bn: 'এই তথ্যটি আবশ্যক' },
  phoneInvalid: {
    en: 'Enter a valid Bangladeshi number, e.g. 01712345678',
    bn: 'সঠিক বাংলাদেশি নম্বর লিখুন, যেমন 01712345678',
  },
  emailInvalid: {
    en: 'Please enter a valid email address',
    bn: 'সঠিক ইমেইল ঠিকানা লিখুন',
  },
  // Baby info collapsible
  babyAddDetails: {
    en: 'Add your baby’s details',
    bn: 'আপনার শিশুর তথ্য যোগ করুন',
  },
  babyTapToOpen: {
    en: 'Tap to personalise your box',
    bn: 'আপনার বক্স সাজাতে ট্যাপ করুন',
  },
  // Accessibility chrome
  skipToContent: { en: 'Skip to content', bn: 'মূল বিষয়বস্তুতে যান' },
};

export type UiKey = keyof typeof STRINGS;

export function uiT(lang: Lang) {
  return (key: UiKey): string => {
    const entry = STRINGS[key];
    if (!entry) return String(key);
    return lang === 'bn' ? entry.bn || entry.en : entry.en;
  };
}
