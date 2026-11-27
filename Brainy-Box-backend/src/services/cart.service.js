import { Cart } from '../models/cart.model.js';
import { findCustomerIdByIdentity } from './cartCustomerLink.service.js';
import { logger } from '../utils/logger.js';

// Upserts a cart snapshot for one anonymous session. Called on every
// debounced sync from the storefront (storefront/lib/cart.tsx). An empty
// `lines` array (cart emptied, e.g. after checkout) still upserts — the
// row just shows 0 items rather than being deleted, so the portal keeps a
// record of the session existing.
export async function upsertCart(companyId, { sessionId, lines, identity, customerId } = {}) {
  if (!sessionId) return null;
  const cleanLines = (Array.isArray(lines) ? lines : [])
    .filter((l) => l && l.productId && Number(l.qty) > 0)
    .map((l) => ({
      productId: Number(l.productId),
      variantId: Number(l.variantId) || 0,
      slug: String(l.slug || ''),
      name: String(l.name || ''),
      imageSrc: String(l.imageSrc || ''),
      unitPrice: Number(l.unitPrice) || 0,
      variantLabel: String(l.variantLabel || ''),
      category: String(l.category || ''),
      qty: Math.max(1, Number(l.qty) || 1),
    }));
  const subtotal = cleanLines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);

  const set = {
    companyId,
    sessionId,
    lines: cleanLines,
    subtotal,
    lastActiveAt: new Date(),
    // A cart that gets new activity is active again, even if it had been
    // flagged abandoned by the cron — the shopper came back.
    status: 'active',
  };
  if (identity && (identity.fullName || identity.email || identity.phone)) {
    set.identity = {
      fullName: identity.fullName || '',
      email: identity.email || '',
      phone: identity.phone || '',
    };
  }
  if (customerId) {
    set.customerId = customerId;
  } else if (set.identity) {
    // /cart/sync has no customer to send — it only knows the browser
    // session — so match the identity snapshot back to a Customer here.
    // Without this a cart stays "anonymous" for anything keyed off
    // customerId (the Recovery column, the Identified filter) even though
    // the shopper is perfectly well known. Never unlinks: a cart already
    // pointing at a customer keeps that link when no match comes back.
    const matched = await findCustomerIdByIdentity(companyId, set.identity);
    if (matched) set.customerId = matched;
  }

  try {
    return await Cart.findOneAndUpdate(
      { companyId, sessionId },
      { $set: set },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
  } catch (err) {
    logger.warn(`[cart] upsert failed for session ${sessionId}: ${err.message}`);
    return null;
  }
}

// Attaches identity to an existing session's cart WITHOUT touching its
// lines — used by leadCapture.controller.js right after a popup
// submission, so the cart shows up identified in the portal immediately.
// A plain upsertCart() call can't be reused here: it always replaces
// `lines` from what's passed, so passing an empty array to "just update
// identity" would silently wipe the cart's real items. Only touches a
// cart that already exists — if the session has no cart row yet (e.g. the
// popup fired before any add-to-cart sync landed), there's nothing to
// attach identity to; a future cart sync will carry it via getProfile()
// once storefront/lib/account.ts's saveProfile() runs after this call.
export async function attachCartIdentity(companyId, sessionId, { identity, customerId }) {
  if (!sessionId) return;
  try {
    await Cart.updateOne(
      { companyId, sessionId },
      { $set: { identity, customerId: customerId || null } },
    );
  } catch (err) {
    logger.warn(`[cart] attachCartIdentity failed for session ${sessionId}: ${err.message}`);
  }
}

// Marks a session's cart as converted once its order is placed — best-
// effort, never throws (called from a fire-and-forget block).
export async function markCartConverted(companyId, sessionId, order) {
  if (!sessionId) return;
  try {
    await Cart.updateOne(
      { companyId, sessionId },
      {
        $set: {
          status: 'ordered',
          convertedOrderId: String(order?.id || ''),
          convertedAt: new Date(),
        },
      },
    );
  } catch (err) {
    logger.warn(`[cart] markCartConverted failed for session ${sessionId}: ${err.message}`);
  }
}
