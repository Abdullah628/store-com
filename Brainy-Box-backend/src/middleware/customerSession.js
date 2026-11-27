import {
  readCustomerSessionCookie,
  verifyCustomerSessionToken,
} from '../services/customerSession.service.js';

// Soft/optional — NEVER 401s. Most requests (staff portal, product
// browsing) have no customer-session cookie at all, and that's the normal
// case, not an error. Sets req.customerSession to { customerId, companyId,
// sessionId } when a valid cookie is present, else null. Mounted globally
// in routes/index.js, right after tenant-host resolution — a harmless
// no-op for every staff/portal request.
export function attachCustomerSession(req, res, next) {
  const token = readCustomerSessionCookie(req);
  req.customerSession = token ? verifyCustomerSessionToken(token) : null;
  next();
}
