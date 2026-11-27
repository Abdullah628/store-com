import { useEffect } from 'react';
import { X, Printer } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';
import { resolveAssetUrl } from '../api/client.js';
import { orderBreakdown } from '../lib/orderMoney.js';

const fmt = (n) =>
  new Intl.NumberFormat('en-IN').format(Math.round(parseFloat(n) || 0));

const meta = (order, key) =>
  order?.meta_data?.find((m) => m.key === key)?.value;

// Woo's `price` is the line total ÷ qty AFTER any per-line coupon, so
// with a native coupon "2 × price" wouldn't match the pre-discount line
// total beside it. Derive the unit price from the line subtotal instead.
const unitPrice = (li) => {
  const qty = parseFloat(li.quantity) || 0;
  const sub = parseFloat(li.subtotal);
  return qty > 0 && Number.isFinite(sub) ? sub / qty : li.price;
};

// Invoice renders entirely from the order object the parent already has.
// No network calls — works even if WooCommerce / Pathao are unreachable.
export default function InvoicePrint({ order, onClose }) {
  const { company } = useAuth();

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!order) return null;

  // Wait for every image inside the invoice to finish loading (or fail) before
  // opening the print dialog — otherwise some browsers omit unloaded images
  // from the printed PDF.
  const handlePrint = async () => {
    const imgs = Array.from(
      document.querySelectorAll('.invoice-modal img'),
    );
    await Promise.all(
      imgs.map((img) =>
        img.complete && img.naturalWidth
          ? Promise.resolve()
          : new Promise((res) => {
              img.addEventListener('load', res, { once: true });
              img.addEventListener('error', res, { once: true });
            }),
      ),
    );
    window.print();
  };

  return (
    <div
      className="invoice-modal fixed inset-0 z-[100] flex flex-col bg-slate-950/70 backdrop-blur-sm print:static print:bg-white print:backdrop-blur-none"
      onClick={onClose}
    >
      <div
        className="invoice-toolbar flex items-center justify-between border-b border-slate-200 bg-white/95 px-5 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-950/95 print:hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Invoice #{order.number || order.id}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:from-emerald-600 hover:to-teal-700"
          >
            <Printer size={14} /> Print
          </button>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div
        className="flex flex-1 items-start justify-center overflow-y-auto p-6 print:overflow-visible print:p-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Single A4 page, content fills the full page. */}
        <div className="invoice-page">
          <InvoiceCopy order={order} company={company} />
        </div>
      </div>
    </div>
  );
}

function InvoiceCopy({ order, company }) {
  const billing = order.billing || {};
  const shipping = order.shipping || {};
  const items = order.line_items || [];
  const fullAddress = [
    shipping.address_1 || billing.address_1,
    shipping.address_2 || billing.address_2,
    shipping.city || billing.city,
    shipping.state || billing.state,
    shipping.postcode || billing.postcode,
  ]
    .filter(Boolean)
    .join(', ');
  const consignmentId = meta(order, '_pathao_consignment_id');
  // Same breakdown the order emails, PDF invoice and My Account use
  // (lib/orderMoney.js), so a printed invoice never disagrees with what
  // the customer was sent.
  const money = orderBreakdown(order);

  const companyName = company?.name || 'BrainyBox';
  const companyLogo = company?.logoUrl
    ? resolveAssetUrl(company.logoUrl)
    : 'https://brainyboxbd.com/wp-content/uploads/2025/09/BrainyBox-1-1.png';
  const companyUrl = company?.wooUrl || '';
  const storeAddress = company?.storeAddress || '';
  const storePhone = company?.storePhone || '';
  // Break the store address into two lines: first line gets up to the
  // first 6 space-separated tokens, the rest spills onto a second line.
  // Keeps the invoice header tidy even for very long shop addresses.
  const storeAddressLines = (() => {
    if (!storeAddress) return [];
    const parts = storeAddress.trim().split(/\s+/);
    if (parts.length <= 6) return [storeAddress];
    return [parts.slice(0, 6).join(' '), parts.slice(6).join(' ')];
  })();

  return (
    <div className="invoice-copy">
      {/* Row 1: logo on the left, store identity (name + address + phone +
          URL) on the right, right-aligned. */}
      <div className="invoice-header">
        <img
          src={companyLogo}
          alt={companyName}
          className="invoice-logo"
          referrerPolicy="no-referrer"
          loading="eager"
        />
        <div className="invoice-brand-text invoice-brand-text-right">
          <div className="invoice-brand-name">{companyName}</div>
          {storeAddressLines.map((line, i) => (
            <div key={i} className="invoice-brand-addr">{line}</div>
          ))}
          {storePhone && (
            <div className="invoice-brand-phone">{storePhone}</div>
          )}
          {companyUrl && (
            <div className="invoice-brand-url">
              {companyUrl.replace(/^https?:\/\//, '')}
            </div>
          )}
        </div>
      </div>

      {/* Bill-to + meta side-by-side: customer details on the left,
          invoice / date / payment / consignment on the right. */}
      <div className="invoice-billto-row">
        <div className="invoice-billto">
          <div className="invoice-billto-label">Bill To</div>
          <div className="invoice-billto-name">
            {billing.first_name} {billing.last_name}
          </div>
          {billing.phone && (
            <div className="invoice-billto-line">{billing.phone}</div>
          )}
          {fullAddress && (
            <div className="invoice-billto-line">{fullAddress}</div>
          )}
        </div>

        <div className="invoice-meta-row invoice-meta-row-side">
          <div className="invoice-meta-line">
            <span className="invoice-meta-label">Invoice no:</span>
            <span className="invoice-meta-value">
              {order.number || order.id}
            </span>
          </div>
          <div className="invoice-meta-line">
            <span className="invoice-meta-label">Date:</span>
            <span className="invoice-meta-value">
              {new Date(order.date_created).toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
          {order.payment_method_title && (
            <div className="invoice-meta-line">
              <span className="invoice-meta-label">Payment:</span>
              <span className="invoice-meta-value">
                {order.payment_method_title}
              </span>
            </div>
          )}
          {consignmentId && (
            <div className="invoice-meta-line">
              <span className="invoice-meta-label">Consignment:</span>
              <span className="invoice-meta-value invoice-meta-value-mono">
                {consignmentId}
              </span>
            </div>
          )}
        </div>
      </div>

      <table className="invoice-table">
        <thead>
          <tr>
            <th className="t-img"></th>
            <th className="t-item">Item</th>
            <th className="t-qty">Qty</th>
            <th className="t-price">Price</th>
            <th className="t-total">Total</th>
          </tr>
        </thead>
        <tbody>
          {items.map((li) => (
            <tr key={li.id}>
              <td className="t-img">
                {li.image?.src ? (
                  <img
                    src={resolveAssetUrl(li.image.src)}
                    alt=""
                    className="invoice-thumb"
                    referrerPolicy="no-referrer"
                    loading="eager"
                  />
                ) : (
                  <div className="invoice-thumb invoice-thumb-empty" />
                )}
              </td>
              <td className="t-item">
                <div className="t-item-name">{li.name}</div>
                {li.sku && <div className="t-item-sku">SKU: {li.sku}</div>}
              </td>
              <td className="t-qty">{li.quantity}</td>
              <td className="t-price">৳ {fmt(unitPrice(li))}</td>
              <td className="t-total">৳ {fmt(li.subtotal || li.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="invoice-totals">
        <div className="invoice-totals-row">
          <span>Subtotal</span>
          <span>৳ {fmt(money.itemsSubtotal)}</span>
        </div>
        {money.discount > 0 && (
          <div className="invoice-totals-row">
            {/* Amount only — the coupon code itself is not the customer's
                business on an invoice. */}
            <span>Discount</span>
            <span>− ৳ {fmt(money.discount)}</span>
          </div>
        )}
        {/* Always shown — a blank here reads as "delivery not charged yet"
            on a COD invoice, which is exactly the confusion to avoid. */}
        <div className="invoice-totals-row">
          <span>Delivery charge</span>
          <span>{money.freeDelivery ? 'Free' : `৳ ${fmt(money.delivery)}`}</span>
        </div>
        {money.fees > 0 && (
          <div className="invoice-totals-row">
            <span>Other charges</span>
            <span>৳ {fmt(money.fees)}</span>
          </div>
        )}
        {money.tax > 0 && (
          <div className="invoice-totals-row">
            <span>Tax</span>
            <span>৳ {fmt(money.tax)}</span>
          </div>
        )}
        <div className="invoice-totals-row invoice-totals-grand">
          <span>Total Payable</span>
          <span>৳ {fmt(money.total)}</span>
        </div>
      </div>
    </div>
  );
}
