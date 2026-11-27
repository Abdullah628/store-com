// Small shared helpers for the agent API controllers (controllers/agent/*).
// Kept separate from the portal's own controller helpers since the agent
// API has its own conventions (server-side pagination/projection to keep
// responses small for a token-metered caller) even where the underlying
// data/filtering logic mirrors the portal's.

export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Clamped, 1-indexed pagination over an already-fetched array. The agent
// API filters in-memory (same data source the portal's cached list
// endpoints use) then paginates the filtered result — this function does
// just the slicing + page-math part.
export function paginate(items, page, perPage, { defaultPerPage = 20, maxPerPage = 100 } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const pp = Math.min(maxPerPage, Math.max(1, parseInt(perPage, 10) || defaultPerPage));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pp));
  const start = (p - 1) * pp;
  return {
    items: items.slice(start, start + pp),
    page: p,
    perPage: pp,
    total,
    totalPages,
  };
}

// Same precedence portal's Coupons.jsx statusOf() uses client-side — there
// is no server-side equivalent today, so the agent API needs its own copy
// to answer "is this coupon usable right now" without the caller having to
// re-derive it from raw fields.
export function couponStatusOf(coupon) {
  if (!coupon.isActive) return 'disabled';
  const now = new Date();
  if (coupon.endsAt && new Date(coupon.endsAt) < now) return 'expired';
  if (coupon.startsAt && new Date(coupon.startsAt) > now) return 'scheduled';
  if (coupon.usageLimitTotal != null && coupon.usedCount >= coupon.usageLimitTotal) return 'used_up';
  return 'active';
}

// A caller identity to stamp into fields the underlying write logic
// expects a logged-in staff `req.user` for (createdBy, deletedBy, audit
// meta). The agent API has no such user — every write is attributed to
// this synthetic marker instead of left undefined/null-crashing.
export function agentActorLabel(req) {
  return req.agentScope === 'customer'
    ? `agent:customer:${req.agentCustomer?._id || ''}`
    : 'agent:admin';
}
