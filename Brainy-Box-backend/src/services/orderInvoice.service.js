import fs from 'fs';
import path from 'path';
import { orderBreakdown } from '../utils/orderMoney.js';
import PDFDocument from 'pdfkit';

// Resolve a company logoUrl to a disk path that PDFKit can embed. PDFKit
// supports PNG/JPEG only — SVG/WEBP/GIF are silently skipped.
function resolveEmbeddableLogo(logoUrl) {
  if (!logoUrl || typeof logoUrl !== 'string') return null;
  const prefix = '/api/uploads/branding/';
  if (!logoUrl.startsWith(prefix)) return null;
  if (!/\.(png|jpe?g)$/i.test(logoUrl)) return null;
  const abs = path.join(
    process.cwd(),
    'uploads',
    'branding',
    logoUrl.slice(prefix.length),
  );
  try {
    return fs.existsSync(abs) ? abs : null;
  } catch {
    return null;
  }
}

function fmt(n) {
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(
    Number(n) || 0,
  );
}

function truncate(s, n) {
  const str = String(s || '');
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
}

/**
 * Generate a one-page (multi-page on overflow) PDF invoice for a
 * WooCommerce order. Returns a Buffer of the PDF bytes so the caller can
 * attach it directly to an email without touching disk.
 *
 * Layout:
 *   • Header: company logo (left) + INVOICE title (right) + company name
 *   • Bill-to (left) + invoice meta: number, date, payment (right)
 *   • Items table: name, qty, unit price, line total
 *   • Totals: subtotal, shipping, discount, grand total
 *   • Footer: thank-you line + company contact
 */
export async function generateOrderInvoicePdf({ order, company }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 50, bottom: 50, left: 50, right: 50 },
      });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // ── Header ────────────────────────────────────────────────────────
      const logoPath = resolveEmbeddableLogo(company?.logoUrl);
      if (logoPath) {
        try {
          doc.image(logoPath, 50, 45, { fit: [120, 55] });
        } catch {
          /* fall through to text-only header */
        }
      }

      doc
        .font('Helvetica-Bold')
        .fontSize(24)
        .fillColor('#0f172a')
        .text('INVOICE', 50, 55, { width: 495, align: 'right' });
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#64748b')
        .text(company?.name || 'BrainyBox', 50, 85, {
          width: 495,
          align: 'right',
        });

      doc
        .moveTo(50, 120)
        .lineTo(545, 120)
        .lineWidth(2)
        .strokeColor('#10b981')
        .stroke();

      // ── Bill-to (left) ────────────────────────────────────────────────
      const billing = order.billing || {};
      const customerName =
        `${billing.first_name || ''} ${billing.last_name || ''}`.trim() ||
        billing.email ||
        'Customer';

      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#64748b')
        .text('BILL TO', 50, 140);
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#0f172a')
        .text(customerName, 50, 154);
      doc.font('Helvetica').fontSize(10).fillColor('#475569');
      let yLeft = 172;
      if (billing.address_1) {
        doc.text(billing.address_1, 50, yLeft, { width: 270 });
        yLeft += 14;
      }
      const cityLine = [billing.city, billing.state, billing.postcode]
        .filter(Boolean)
        .join(', ');
      if (cityLine) {
        doc.text(cityLine, 50, yLeft, { width: 270 });
        yLeft += 14;
      }
      if (billing.phone) {
        doc.text(`Phone: ${billing.phone}`, 50, yLeft);
        yLeft += 14;
      }
      if (billing.email) {
        doc.text(`Email: ${billing.email}`, 50, yLeft);
        yLeft += 14;
      }

      // ── Invoice meta (right) ──────────────────────────────────────────
      const metaX = 380;
      const metaW = 165;
      const orderDate = new Date(
        order.date_created || Date.now(),
      ).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      const paymentMethod =
        order.payment_method_title || order.payment_method || 'Cash on Delivery';

      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#64748b')
        .text('INVOICE #', metaX, 140, { width: metaW, align: 'right' });
      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#0f172a')
        .text(`#${order.number || order.id}`, metaX, 154, {
          width: metaW,
          align: 'right',
        });

      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#64748b')
        .text('ORDER DATE', metaX, 178, { width: metaW, align: 'right' });
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#0f172a')
        .text(orderDate, metaX, 192, { width: metaW, align: 'right' });

      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#64748b')
        .text('PAYMENT', metaX, 212, { width: metaW, align: 'right' });
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#0f172a')
        .text(truncate(paymentMethod, 32), metaX, 226, {
          width: metaW,
          align: 'right',
        });

      // ── Items table ───────────────────────────────────────────────────
      let y = Math.max(yLeft, 260) + 10;

      const drawTableHeader = (yPos) => {
        doc.rect(50, yPos, 495, 22).fill('#f1f5f9');
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#475569');
        doc.text('ITEM', 60, yPos + 7, { width: 270 });
        doc.text('QTY', 340, yPos + 7, { width: 50, align: 'right' });
        doc.text('UNIT', 400, yPos + 7, { width: 70, align: 'right' });
        doc.text('TOTAL', 480, yPos + 7, { width: 60, align: 'right' });
      };

      drawTableHeader(y);
      y += 28;

      doc.font('Helvetica').fontSize(10).fillColor('#0f172a');
      const items = order.line_items || [];
      for (const li of items) {
        const qty = li.quantity || 0;
        // List price, so the rows add up to Subtotal and the discount
        // appears once in the totals rather than inside each line.
        const lineTotal = parseFloat(li.subtotal || li.total) || 0;
        const unit = qty > 0 ? lineTotal / qty : 0;

        if (y > 720) {
          doc.addPage();
          y = 50;
          drawTableHeader(y);
          y += 28;
          doc.font('Helvetica').fontSize(10).fillColor('#0f172a');
        }

        doc.text(truncate(li.name || 'Item', 50), 60, y, { width: 270 });
        doc.text(String(qty), 340, y, { width: 50, align: 'right' });
        doc.text(`BDT ${fmt(unit)}`, 400, y, { width: 70, align: 'right' });
        doc.text(`BDT ${fmt(lineTotal)}`, 480, y, {
          width: 60,
          align: 'right',
        });
        doc
          .moveTo(50, y + 18)
          .lineTo(545, y + 18)
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .stroke();
        y += 24;
      }

      // ── Totals ────────────────────────────────────────────────────────
      if (y > 660) {
        doc.addPage();
        y = 50;
      }
      y += 6;

      // Shared with every other order surface — utils/orderMoney.js.
      const money = orderBreakdown(order);

      const drawTotalRow = (label, value, bold = false) => {
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(bold ? 12 : 10)
          .fillColor(bold ? '#0f172a' : '#475569')
          .text(label, 300, y, { width: 150, align: 'right' });
        // 95pt, not 60: a bold 13pt "BDT 1,835" is wider than 60pt, so the
        // grand total wrapped onto two lines. `lineBreak: false` keeps even
        // a five-digit total on one line.
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(bold ? 13 : 10)
          .fillColor('#0f172a')
          .text(value, 450, y, { width: 95, align: 'right', lineBreak: false });
        y += bold ? 22 : 16;
      };

      // ASCII '-' rather than the Unicode minus: PDF standard fonts use
      // WinAnsi encoding, which has no U+2212, so it rendered as a broken
      // glyph on every discounted invoice.
      drawTotalRow('Subtotal', `BDT ${fmt(money.itemsSubtotal)}`);
      // Amount only — the coupon code itself is not the customer's business
      // on an invoice.
      if (money.discount > 0) {
        drawTotalRow('Discount', `- BDT ${fmt(money.discount)}`);
      }
      // Always shown — "Free" when waived — so the customer never has to
      // guess whether delivery was charged.
      drawTotalRow('Delivery', money.freeDelivery ? 'Free' : `BDT ${fmt(money.delivery)}`);
      if (money.fees > 0) drawTotalRow('Other charges', `BDT ${fmt(money.fees)}`);
      if (money.tax > 0) drawTotalRow('Tax', `BDT ${fmt(money.tax)}`);

      doc
        .moveTo(300, y)
        .lineTo(545, y)
        .lineWidth(1)
        .strokeColor('#0f172a')
        .stroke();
      y += 8;
      drawTotalRow('TOTAL', `BDT ${fmt(money.total)}`, true);

      // ── Footer ────────────────────────────────────────────────────────
      const footerY = 780;
      doc
        .font('Helvetica-Oblique')
        .fontSize(9)
        .fillColor('#94a3b8')
        .text(
          `Thank you for shopping with ${company?.name || 'us'}!`,
          50,
          footerY,
          { width: 495, align: 'center' },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
