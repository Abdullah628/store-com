'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useWishlist } from '@/lib/wishlist';
import { useCart } from '@/lib/cart';
import {
  getProfile,
  saveProfile,
  signOut,
  getSavedOrders,
  fetchOrderStatuses,
  trackingUrl,
  type SavedProfile,
  type OrderStatus,
} from '@/lib/account';

/**
 * Guest "My Account" hub. There's no password login: after a checkout the
 * shopper's details + that order's token are saved on this device, which
 * makes them "signed in" here. This page then:
 *   · lists the orders placed from this browser, with a live status and a
 *     Pathao tracking link once shipped (or "on review" while it's not),
 *   · offers one-tap Reorder,
 *   · keeps the saved details editable (used to prefill checkout),
 *   · plus quick links to wishlist / cart / shop.
 */
const EMPTY: SavedProfile = {
  fullName: '',
  email: '',
  phone: '',
  district: '',
  address: '',
};

export default function AccountPageBody({
  companyId = '',
}: {
  companyId?: string;
}) {
  const { count: wishCount } = useWishlist();
  const { count: cartCount, addItem } = useCart();
  const router = useRouter();

  const [profile, setProfile] = useState<SavedProfile>(EMPTY);
  const [saved, setSaved] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  // Orders placed from this browser + their live status from the server.
  const [orders, setOrders] = useState<OrderStatus[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersOpen, setOrdersOpen] = useState(false);

  // Hydrate the saved profile + order tokens on mount, then look up each
  // order's current status.
  useEffect(() => {
    const p = getProfile();
    setProfile(p);
    setSignedIn(!!(p.fullName?.trim() || p.phone?.trim()));

    const savedOrders = getSavedOrders();
    if (savedOrders.length === 0) {
      setOrdersLoading(false);
      return;
    }
    let alive = true;
    fetchOrderStatuses(savedOrders.map((o) => o.token))
      .then((list) => {
        if (!alive) return;
        // Keep them newest-first (the local list already is).
        const order = new Map(savedOrders.map((o, i) => [o.token, i]));
        list.sort(
          (a, b) => (order.get(a.token) ?? 0) - (order.get(b.token) ?? 0),
        );
        setOrders(list);
      })
      .finally(() => {
        if (alive) setOrdersLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  function set(k: keyof SavedProfile) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setProfile((p) => ({ ...p, [k]: e.target.value }));
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    saveProfile(profile);
    setSignedIn(!!(profile.fullName?.trim() || profile.phone?.trim()));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function handleSignOut() {
    signOut();
    setProfile(EMPTY);
    setSignedIn(false);
    setOrders([]);
  }

  // Add every item from a past order back into the cart, then open the cart.
  function reorder(o: OrderStatus) {
    let added = 0;
    o.items.forEach((it) => {
      if (!it.productId) return;
      addItem(
        {
          productId: it.productId,
          variantId: it.variationId || undefined,
          slug: '',
          name: it.name,
          imageSrc: it.image,
          imageAlt: it.name,
          unitPrice: it.unitPrice,
          qty: it.quantity,
        },
        { openDrawer: false },
      );
      added += 1;
    });
    if (added > 0) router.push('/cart');
  }

  const firstName = profile.fullName?.trim().split(/\s+/)[0] || '';

  return (
    <section className="mx-auto max-w-page px-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl text-ink-900 sm:text-4xl">
            {signedIn && firstName ? `Hi, ${firstName}` : 'My Account'}
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            {signedIn
              ? 'Track your orders and reorder in one tap.'
              : 'Your details are saved on this device to speed up checkout.'}
          </p>
        </div>
        {signedIn && (
          <button
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 px-4 py-2 text-sm font-medium text-ink-700 transition hover:border-ink-400 hover:text-ink-900"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Log out
          </button>
        )}
      </div>

      {/* Quick links — Wishlist · Your Orders (opens modal) · Cart. */}
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <HubCard
          href="/wishlist"
          title="Wishlist"
          subtitle={`${wishCount} saved`}
          icon={
            <path
              d="M12 21s-7-4.35-9.5-9.21C1 8.5 3 4.5 7 4.5c2 0 3.5 1 5 3 1.5-2 3-3 5-3 4 0 6 4 4.5 7.29C19 16.65 12 21 12 21Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          }
        />
        <HubCard
          onClick={() => setOrdersOpen(true)}
          title="Your Orders"
          subtitle={
            ordersLoading
              ? 'Loading…'
              : `${orders.length} order${orders.length === 1 ? '' : 's'}`
          }
          icon={
            <>
              <path
                d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path d="M3 6h18M16 10a4 4 0 0 1-8 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </>
          }
        />
        <HubCard
          href="/cart"
          title="Cart"
          subtitle={`${cartCount} item${cartCount === 1 ? '' : 's'}`}
          icon={
            <>
              <path
                d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h7.7a1.5 1.5 0 0 0 1.5-1.2L21 8H6"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="9.5" cy="20" r="1.3" fill="currentColor" />
              <circle cx="17.5" cy="20" r="1.3" fill="currentColor" />
            </>
          }
        />
      </div>

      {/* Continue shopping — a simple link under the cards. */}
      <div className="mt-3">
        <Link
          href="/shop"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-600 hover:text-ink-900"
        >
          Continue shopping
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      </div>

      {/* Orders modal — opened from the "Your Orders" card. */}
      <OrdersModal
        open={ordersOpen}
        onClose={() => setOrdersOpen(false)}
        orders={orders}
        loading={ordersLoading}
        companyId={companyId}
        onReorder={reorder}
      />

      {/* Profile / saved details */}
      <form
        onSubmit={save}
        className="mt-10 rounded-card border border-ink-100 bg-white p-6"
      >
        <h2 className="text-lg font-bold text-ink-900">Your details</h2>
        <p className="mt-1 text-xs text-ink-500">
          Used to prefill the checkout form.
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextField label="Full name" value={profile.fullName} onChange={set('fullName')} />
          <TextField
            label="Phone"
            value={profile.phone}
            onChange={set('phone')}
            type="tel"
            placeholder="01XXXXXXXXX"
          />
          <TextField
            label="Email"
            value={profile.email}
            onChange={set('email')}
            type="email"
          />
          <TextField label="District" value={profile.district} onChange={set('district')} />
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-ink-700">
              Address
            </label>
            <textarea
              value={profile.address}
              onChange={set('address')}
              rows={2}
              className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-ink-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-5 flex items-center gap-3">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-full bg-ink-900 px-6 py-2.5 text-sm font-semibold text-white hover:bg-ink-700"
          >
            Save details
          </button>
          {saved && (
            <span className="text-sm font-medium text-emerald-600">Saved ✓</span>
          )}
        </div>
      </form>
    </section>
  );
}

// ─── Orders modal ───────────────────────────────────────────────────

function OrdersModal({
  open,
  onClose,
  orders,
  loading,
  companyId,
  onReorder,
}: {
  open: boolean;
  onClose: () => void;
  orders: OrderStatus[];
  loading: boolean;
  companyId: string;
  onReorder: (o: OrderStatus) => void;
}) {
  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Your orders"
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-card bg-white shadow-xl sm:rounded-card"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="text-lg font-bold text-ink-900">Your orders</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-900"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Body — scrollable list */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading ? (
            <>
              <OrderSkeleton />
              <OrderSkeleton />
            </>
          ) : orders.length === 0 ? (
            <div className="rounded-card border border-dashed border-ink-200 bg-white p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-ink-50 text-ink-400">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" strokeLinejoin="round" />
                  <path d="M3 6h18M16 10a4 4 0 0 1-8 0" strokeLinecap="round" />
                </svg>
              </div>
              <p className="mt-3 text-sm font-medium text-ink-800">No orders yet</p>
              <p className="mt-1 text-xs text-ink-500">
                Orders you place will appear here with live tracking.
              </p>
              <Link
                href="/shop"
                onClick={onClose}
                className="mt-4 inline-flex rounded-full bg-ink-900 px-5 py-2 text-sm font-semibold text-white hover:bg-ink-700"
              >
                Start shopping
              </Link>
            </div>
          ) : (
            orders.map((o) => (
              <OrderCard
                key={o.token}
                order={o}
                companyId={companyId}
                onReorder={() => onReorder(o)}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Order card ─────────────────────────────────────────────────────

function OrderCard({
  order,
  companyId,
  onReorder,
}: {
  order: OrderStatus;
  companyId: string;
  onReorder: () => void;
}) {
  const date = order.date ? new Date(order.date) : null;
  const dateLabel = date
    ? date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';
  const canTrack = order.shipped && !!order.consignmentId && !!companyId;

  return (
    <div className="rounded-card border border-ink-100 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-ink-900">
              Order #{order.number}
            </span>
            <StatusBadge order={order} />
          </div>
          {dateLabel && (
            <div className="mt-0.5 text-xs text-ink-500">{dateLabel}</div>
          )}
        </div>
        <div className="text-right">
          <div className="text-sm font-bold text-ink-900">
            ৳{order.total}
          </div>
          <div className="text-xs text-ink-500">
            {order.itemCount} item{order.itemCount === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Item thumbnails */}
      <div className="mt-4 flex flex-wrap gap-3">
        {order.items.slice(0, 4).map((it, i) => (
          <div key={i} className="flex items-center gap-2">
            {it.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={it.image}
                alt={it.name}
                className="h-11 w-11 rounded-lg border border-ink-100 object-cover"
              />
            ) : (
              <div className="h-11 w-11 rounded-lg border border-ink-100 bg-ink-50" />
            )}
            <span className="max-w-[140px] truncate text-xs text-ink-600">
              {it.name}
              {it.quantity > 1 ? ` ×${it.quantity}` : ''}
            </span>
          </div>
        ))}
        {order.items.length > 4 && (
          <span className="self-center text-xs text-ink-500">
            +{order.items.length - 4} more
          </span>
        )}
      </div>

      {/* Price breakdown — the same rows the order email and invoice show,
          so a shopper checking My Account sees exactly what they were sent. */}
      {order.money && <MoneyBreakdown money={order.money} />}

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {canTrack ? (
          <a
            href={trackingUrl(companyId, order.consignmentId, order.phone)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1B7B91] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M3 7h11v8H3zM14 10h4l3 3v2h-7z" strokeLinejoin="round" />
              <circle cx="6.5" cy="17.5" r="1.6" />
              <circle cx="17.5" cy="17.5" r="1.6" />
            </svg>
            Track order
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-4 py-2 text-sm font-medium text-amber-700">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Order is on review
          </span>
        )}
        <button
          onClick={onReorder}
          className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 px-4 py-2 text-sm font-medium text-ink-700 transition hover:border-ink-400 hover:text-ink-900"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M3 3v5h5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Reorder
        </button>
      </div>
    </div>
  );
}

function StatusBadge({ order }: { order: OrderStatus }) {
  // A shipped order shows the courier status if we have one; otherwise the
  // Woo status; the "on review" case is handled by the action button.
  const shipped = order.shipped;
  const label = shipped
    ? order.pathaoStatus || order.status || 'Shipped'
    : order.status || 'Processing';
  const cls = shipped
    ? 'bg-emerald-50 text-emerald-700'
    : 'bg-sky-50 text-sky-700';
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${cls}`}>
      {label.replace(/[-_]/g, ' ')}
    </span>
  );
}

function OrderSkeleton() {
  return (
    <div className="animate-pulse rounded-card border border-ink-100 bg-white p-5">
      <div className="flex items-center justify-between">
        <div className="h-4 w-28 rounded bg-ink-100" />
        <div className="h-4 w-16 rounded bg-ink-100" />
      </div>
      <div className="mt-4 flex gap-3">
        <div className="h-11 w-11 rounded-lg bg-ink-100" />
        <div className="h-11 w-11 rounded-lg bg-ink-100" />
      </div>
      <div className="mt-4 h-8 w-32 rounded-full bg-ink-100" />
    </div>
  );
}

// ─── Shared UI ──────────────────────────────────────────────────────

function HubCard({
  href,
  onClick,
  title,
  subtitle,
  icon,
}: {
  href?: string;
  onClick?: () => void;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  const inner = (
    <>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink-50 text-ink-700 transition group-hover:bg-ink-900 group-hover:text-white">
        <svg viewBox="0 0 24 24" fill="none" className="h-5 w-5">
          {icon}
        </svg>
      </span>
      <div className="text-left">
        <div className="text-sm font-semibold text-ink-900">{title}</div>
        <div className="text-xs text-ink-500">{subtitle}</div>
      </div>
    </>
  );
  const cls =
    'group flex w-full items-center gap-4 rounded-card border border-ink-100 bg-white p-5 transition hover:border-ink-300 hover:shadow-sm';
  // A button (opens the orders modal) or a link (wishlist / cart).
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cls}>
        {inner}
      </button>
    );
  }
  return (
    <Link href={href || '#'} className={cls}>
      {inner}
    </Link>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-ink-700">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-ink-400 focus:outline-none"
      />
    </div>
  );
}

function MoneyBreakdown({
  money,
}: {
  money: NonNullable<import('@/lib/account').OrderStatus['money']>;
}) {
  const fmt = (n: number) => `৳${Math.round(n).toLocaleString('en-IN')}`;
  const Row = ({ label, value, tone }: { label: string; value: string; tone?: string }) => (
    <div className="flex items-center justify-between gap-3 py-1 text-xs">
      <span className="text-ink-500">{label}</span>
      <span className={`font-semibold tabular-nums ${tone || 'text-ink-800'}`}>{value}</span>
    </div>
  );
  return (
    <div className="mt-4 rounded-lg bg-ink-50 px-3 py-2">
      <Row label="Subtotal" value={fmt(money.subtotal)} />
      {money.discount > 0 && (
        <Row
          label={money.couponCode ? `Discount (${money.couponCode})` : 'Discount'}
          value={`− ${fmt(money.discount)}`}
          tone="text-emerald-700"
        />
      )}
      {/* Always shown — "Free" when waived — so it never looks like it was
          forgotten. */}
      <Row
        label="Delivery"
        value={money.freeDelivery ? 'Free' : fmt(money.delivery)}
        tone={money.freeDelivery ? 'text-emerald-700' : undefined}
      />
      {money.fees > 0 && <Row label="Other charges" value={fmt(money.fees)} />}
      {!!money.tax && money.tax > 0 && <Row label="Tax" value={fmt(money.tax)} />}
      <div className="mt-1 flex items-center justify-between gap-3 border-t border-ink-200 pt-1.5 text-sm">
        <span className="font-semibold text-ink-900">Total</span>
        <span className="font-bold tabular-nums text-ink-900">{fmt(money.total)}</span>
      </div>
    </div>
  );
}
