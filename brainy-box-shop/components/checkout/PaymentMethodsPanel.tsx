'use client';

import { useUiT } from '@/lib/useLang';
import SmartImage from '@/components/shared/SmartImage';
import { CHECKOUT_DEFAULTS, type CheckoutContent } from './checkoutContent';

/**
 * Payment method picker. Two big radio rows.
 *   1. Cash on Delivery (default) — no online flow
 *   2. Other Payment Methods — with the merchant's uploaded payment logos
 *
 * All copy + the payment logos are merchant-editable from the portal's
 * "Checkout page" editor (falls back to sensible defaults).
 */

export type PaymentMethod = 'cod' | 'other';

export default function PaymentMethodsPanel({
  value,
  onChange,
  content = CHECKOUT_DEFAULTS.payment,
}: {
  value: PaymentMethod;
  onChange: (m: PaymentMethod) => void;
  content?: CheckoutContent['payment'];
}) {
  const t = useUiT();
  const logos = (content.logos || []).filter((l) => l?.image);
  // A method is on unless the merchant explicitly turned it off (=== false).
  const codOn = content.codEnabled !== false;
  const otherOn = content.otherEnabled !== false;
  return (
    <section>
      <h2 className="text-xl font-bold text-ink-900 sm:text-2xl">
        {content.title || t('paymentMethods')}
      </h2>

      <div className="mt-4 space-y-3">
        {codOn && (
          <Option
            checked={value === 'cod'}
            onSelect={() => onChange('cod')}
            title={content.codLabel || t('payOnDelivery')}
            subtitle={content.codSub || t('payOnDeliverySub')}
          />
        )}
        {otherOn && (
          <Option
            checked={value === 'other'}
            onSelect={() => onChange('other')}
            title={content.otherLabel || t('otherPayment')}
            subtitle={content.otherSub || t('otherPaymentSub')}
            rightSlot={logos.length > 0 ? <WalletLogos logos={logos} /> : undefined}
          />
        )}
        {!codOn && !otherOn && (
          <p className="rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-500">
            No online payment methods are enabled. Please contact us to complete
            your order.
          </p>
        )}
      </div>
    </section>
  );
}

function Option({
  checked,
  onSelect,
  title,
  subtitle,
  rightSlot,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  subtitle: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={checked}
      className="flex w-full items-center gap-3 text-left"
    >
      <span
        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
          checked ? 'border-ink-900' : 'border-ink-300'
        }`}
      >
        {checked && <span className="h-2.5 w-2.5 rounded-full bg-ink-900" />}
      </span>
      <span className="flex-1">
        <span className="block text-base font-semibold text-ink-900">
          {title}
        </span>
        <span className="block text-xs text-ink-500">{subtitle}</span>
      </span>
      {rightSlot}
    </button>
  );
}

// The merchant's uploaded payment-method logos (set in the portal Checkout
// editor). Each sits in a small white chip.
function WalletLogos({
  logos,
}: {
  logos: CheckoutContent['payment']['logos'];
}) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-1.5">
      {logos.map((l, i) => (
        <span
          key={i}
          className="relative flex h-6 w-9 items-center justify-center rounded bg-white ring-1 ring-ink-200"
        >
          <SmartImage
            src={l.image as string}
            alt={l.label || 'Payment method'}
            sizes="36px"
            fit="contain"
            className="p-0.5"
          />
        </span>
      ))}
    </span>
  );
}
