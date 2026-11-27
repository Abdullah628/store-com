/**
 * Bangladesh district list + district-based delivery pricing.
 *
 * Shipping model: Inside Dhaka vs Outside Dhaka (the standard BD ecom
 * model). The shopper picks their district on checkout; the rate follows.
 * Rates are defined once here so they're easy to change.
 */

// Default flat rates, used only as a fallback when the merchant's configured
// rates aren't available. The real rates come from the tenant's store
// settings (tenant.shipping) — see shippingForDistrict's `rates` arg.
export const SHIPPING_INSIDE_DHAKA = 80; // ৳ — Dhaka district
export const SHIPPING_OUTSIDE_DHAKA = 120; // ৳ — everywhere else in BD

// The per-store delivery rates (from the storefront tenant info).
export interface ShippingRates {
  insideDhaka: number;
  outsideDhaka: number;
}

// All 64 Bangladesh districts, alphabetical. "Dhaka" is the inside-Dhaka key.
export const BD_DISTRICTS: string[] = [
  'Bagerhat', 'Bandarban', 'Barguna', 'Barishal', 'Bhola', 'Bogura',
  'Brahmanbaria', 'Chandpur', 'Chapainawabganj', 'Chattogram', 'Chuadanga',
  'Cox’s Bazar', 'Cumilla', 'Dhaka', 'Dinajpur', 'Faridpur', 'Feni',
  'Gaibandha', 'Gazipur', 'Gopalganj', 'Habiganj', 'Jamalpur', 'Jashore',
  'Jhalokati', 'Jhenaidah', 'Joypurhat', 'Khagrachhari', 'Khulna', 'Kishoreganj',
  'Kurigram', 'Kushtia', 'Lakshmipur', 'Lalmonirhat', 'Madaripur', 'Magura',
  'Manikganj', 'Meherpur', 'Moulvibazar', 'Munshiganj', 'Mymensingh', 'Naogaon',
  'Narail', 'Narayanganj', 'Narsingdi', 'Natore', 'Netrokona', 'Nilphamari',
  'Noakhali', 'Pabna', 'Panchagarh', 'Patuakhali', 'Pirojpur', 'Rajbari',
  'Rajshahi', 'Rangamati', 'Rangpur', 'Satkhira', 'Shariatpur', 'Sherpur',
  'Sirajganj', 'Sunamganj', 'Sylhet', 'Tangail', 'Thakurgaon',
];

// Delivery charge for a given district. Empty / unknown district → 0 (no
// charge shown until they pick one). Dhaka = inside rate, else outside rate.
// Pass the merchant's configured `rates`; falls back to the flat defaults.
export function shippingForDistrict(
  district: string | undefined | null,
  rates?: ShippingRates | null,
): number {
  const d = String(district || '').trim();
  if (!d) return 0;
  const inside = rates?.insideDhaka ?? SHIPPING_INSIDE_DHAKA;
  const outside = rates?.outsideDhaka ?? SHIPPING_OUTSIDE_DHAKA;
  return /^dhaka$/i.test(d) ? inside : outside;
}
