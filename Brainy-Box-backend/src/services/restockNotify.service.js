import { RestockNotification } from '../models/restockNotification.model.js';
import { sendEmail } from './email.service.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

// ── Back-in-stock notifications ──────────────────────────────────────
// Capture a guest's email against an out-of-stock product, then email
// everyone waiting once the mirror sync sees it back in stock.

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function storefrontBase(company) {
  if (process.env.STOREFRONT_PUBLIC_URL) {
    return process.env.STOREFRONT_PUBLIC_URL.replace(/\/$/, '');
  }
  if (config.tenancy.baseDomain && company?.slug) {
    return `https://${company.slug}.${config.tenancy.baseDomain}`;
  }
  return config.publicUrl.replace(/\/$/, '');
}

/** Upsert a pending request. Idempotent per (company, product, email). */
export async function requestRestockNotification({ company, product, email }) {
  const clean = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) {
    throw Object.assign(new Error('A valid email is required.'), {
      statusCode: 400,
    });
  }
  await RestockNotification.updateOne(
    { companyId: company._id, productId: product.id, email: clean },
    {
      $set: {
        productSlug: product.slug,
        productName: product.name || '',
        notified: false,
        notifiedAt: null,
      },
    },
    { upsert: true },
  );
  return { ok: true };
}

/** Count of people waiting on a product (portal/demand insight). */
export async function countPendingRestock(companyId, productId) {
  return RestockNotification.countDocuments({
    companyId,
    productId,
    notified: false,
  });
}

/**
 * Email everyone waiting on a now-restocked product and mark them
 * notified. Best-effort: a single failed send is logged and skipped so
 * the rest still go out. Returns the number sent.
 */
export async function dispatchRestockNotifications(
  company,
  { productId, productSlug, productName },
) {
  if (company.emailEnabled === false) return 0; // no transport configured
  const pending = await RestockNotification.find({
    companyId: company._id,
    productId,
    notified: false,
  }).lean();
  if (!pending.length) return 0;

  const url = `${storefrontBase(company)}/products/${productSlug}`;
  let sent = 0;
  for (const req of pending) {
    try {
      await sendEmail(company, {
        to: req.email,
        subject: `${productName || 'A product you wanted'} is back in stock!`,
        html: restockHtml({ company, productName, url }),
        triggeredBy: 'restock',
      });
      await RestockNotification.updateOne(
        { _id: req._id },
        { $set: { notified: true, notifiedAt: new Date() } },
      );
      sent++;
    } catch (err) {
      logger.warn(`[restock] email to ${req.email} failed: ${err.message}`);
    }
  }
  if (sent) {
    logger.info(
      `[restock] ${company.slug}: notified ${sent} for "${productName}"`,
    );
  }
  return sent;
}

function restockHtml({ company, productName, url }) {
  const store = company.name || 'Our store';
  return `
  <div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1a1a1a">
    <h2 style="margin:0 0 8px">Good news — it's back! 🎉</h2>
    <p style="margin:0 0 16px;color:#444">
      <strong>${productName || 'A product you wanted'}</strong> is back in
      stock at ${store}. Grab it before it sells out again.
    </p>
    <p style="margin:0 0 24px">
      <a href="${url}" style="display:inline-block;background:#0F0F0F;color:#fff;
        text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">
        Shop now
      </a>
    </p>
    <p style="font-size:12px;color:#999;margin:0">
      You got this email because you asked to be notified when this item
      was restocked. No further emails will be sent for this request.
    </p>
  </div>`;
}
