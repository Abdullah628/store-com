import { findOrderDoc, getPublicOrderByToken } from './publicOrderLookup.service.js';

// Order lookup for the external "agent" API (a trusted delivery/support
// integration authenticated by a per-company API key — see
// middleware/requireAgentKey.js). Unlike the customer-facing lookup this is
// keyed by, it also returns the customer's name/email/phone, since the
// caller here is a trusted party (not the shopper themselves).
//
// Reuses getPublicOrderByToken() for the order shape (status/items/total/
// tracking, already handles image URLs + Pathao consignment resolution) and
// makes one extra lightweight lookup for the billing contact fields, rather
// than duplicating that logic.
export async function getAgentOrderById(companyId, id) {
  const order = await getPublicOrderByToken(companyId, id);
  if (!order) return null;

  const doc = await findOrderDoc(companyId, id);
  const billing = doc?.billing || {};
  const name = `${billing.first_name || ''} ${billing.last_name || ''}`.trim();

  return {
    ...order,
    customerName: name,
    customerEmail: billing.email || '',
    customerPhone: billing.phone || order.phone || '',
  };
}
