// What SENT an email, grouped into the handful of buckets an operator
// actually thinks in ("did the automation send this, or did an order?").
//
// Every EmailLog row already stores a raw `triggeredBy` string, but there
// are ~20 of them (order_placed, order_shipped, cart_abandoned, resend:…,
// calendar_event:…) — too many to scan, and the useful question is almost
// always the group. Each category below maps to a set of exact values
// and/or prefixes; `values` handles the fixed ones, `prefixes` the family
// of order_* / resend:* / calendar_event:* strings.
//
// Order matters: categoryOf() returns the FIRST match, so put specific
// categories above broad ones (a 'resend:order_placed' row is a resend,
// not an order).
export const EMAIL_LOG_CATEGORIES = [
  {
    id: 'test',
    label: 'Test',
    values: ['test'],
  },
  {
    id: 'resend',
    label: 'Resent',
    values: ['resend'],
    prefixes: ['resend:'],
  },
  {
    id: 'automation',
    label: 'Automation',
    values: ['automation'],
  },
  {
    id: 'cart',
    label: 'Cart',
    values: ['cart_followup', 'cart_abandoned'],
    prefixes: ['cart_'],
  },
  {
    id: 'order',
    label: 'Order',
    values: ['order_status'],
    prefixes: ['order_'],
  },
  {
    id: 'popup',
    label: 'Popup lead',
    values: ['lead_capture', 'lead_captured'],
    prefixes: ['lead_'],
  },
  {
    id: 'scheduled',
    label: 'Scheduled',
    values: ['child_birthday', 'customer_inactive', 'recurring_date', 'review_request_due', 'cron'],
    prefixes: ['calendar_event', 'recurring_date', 'review_request'],
  },
  {
    id: 'manual',
    label: 'Manual',
    values: ['manual', ''],
  },
];

/** [{ id, label }] for the portal's filter dropdown. */
export function emailLogCategoryOptions() {
  return EMAIL_LOG_CATEGORIES.map(({ id, label }) => ({ id, label }));
}

function matches(cat, triggeredBy) {
  const v = String(triggeredBy || '');
  if ((cat.values || []).includes(v)) return true;
  return (cat.prefixes || []).some((p) => v.startsWith(p));
}

/** Which bucket a raw triggeredBy falls in — 'other' when nothing fits. */
export function categoryOf(triggeredBy) {
  const hit = EMAIL_LOG_CATEGORIES.find((c) => matches(c, triggeredBy));
  return hit ? hit.id : 'other';
}

export function categoryLabelOf(triggeredBy) {
  const hit = EMAIL_LOG_CATEGORIES.find((c) => matches(c, triggeredBy));
  return hit ? hit.label : 'Other';
}

/**
 * A Mongo condition on `triggeredBy` for one category id, or null when the
 * id isn't a known category (caller should then not filter at all).
 *
 * 'other' is the inverse of every rule — the only way a merchant can see
 * a send whose trigger we haven't bucketed yet, instead of it vanishing
 * from every filtered view.
 */
export function categoryQuery(id) {
  if (!id || id === 'all') return null;

  const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const conditionFor = (cat) => {
    const or = [];
    if ((cat.values || []).length) or.push({ triggeredBy: { $in: cat.values } });
    for (const p of cat.prefixes || []) {
      or.push({ triggeredBy: new RegExp(`^${escape(p)}`) });
    }
    return or;
  };

  if (id === 'other') {
    const all = EMAIL_LOG_CATEGORIES.flatMap(conditionFor);
    return all.length ? { $nor: all } : null;
  }

  const cat = EMAIL_LOG_CATEGORIES.find((c) => c.id === id);
  if (!cat) return null;
  const or = conditionFor(cat);
  if (or.length === 0) return null;
  return or.length === 1 ? or[0] : { $or: or };
}
