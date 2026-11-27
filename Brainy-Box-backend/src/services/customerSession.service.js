import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

// A lightweight, low-privilege session for storefront shoppers — NOT a
// staff/portal login. Deliberately signed with a SEPARATE secret
// (config.auth.customerSessionSecret) from the staff JWT
// (config.auth.jwtSecret, see requireAuth.js) so a customer-session token
// is cryptographically incapable of being accepted anywhere staff auth is
// checked, and vice versa — not just logically gated by a claim, but
// unable to verify at all against the wrong secret.
//
// Scope boundary (see leadCapture.controller.js for where this is
// actually enforced): this session identifies a shopper for exactly two
// purposes — (1) GET /session/me returning their name/email/phone/active
// coupon, hand-picked fields only, never a raw Customer doc, and (2)
// attaching identity to their synced cart. It is NEVER read by the
// order-lookup endpoints (getPublicOrderByToken etc.) — those stay gated
// purely by possessing an order's own token, exactly as before this
// feature existed. That's what keeps "no verification" safe: typing a
// stranger's phone number into the popup cannot expose that stranger's
// past orders or address, because the code path that serves order history
// has no awareness this session type exists.

const COOKIE_NAME = 'bb_customer_session';

export function signCustomerSessionToken({ customerId, companyId, sessionId }) {
  return jwt.sign(
    { sub: String(customerId), companyId: String(companyId), sessionId: sessionId || '', type: 'customer_session' },
    config.auth.customerSessionSecret,
    { expiresIn: config.auth.customerSessionExpiry },
  );
}

// Returns { customerId, companyId, sessionId } or null. Never throws.
export function verifyCustomerSessionToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.auth.customerSessionSecret);
    if (payload.type !== 'customer_session' || !payload.sub || !payload.companyId) return null;
    return {
      customerId: payload.sub,
      companyId: payload.companyId,
      sessionId: payload.sessionId || '',
    };
  } catch {
    return null;
  }
}

export function setCustomerSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days — matches customerSessionExpiry default
    path: '/',
  });
}

export function readCustomerSessionCookie(req) {
  return req.cookies?.[COOKIE_NAME] || null;
}
