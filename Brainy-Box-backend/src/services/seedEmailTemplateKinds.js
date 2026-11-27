import { EmailTemplateKind } from '../models/emailTemplateKind.model.js';
import { logger } from '../utils/logger.js';

// System kinds the backend recognises and dispatches on. These get
// seeded for every company on first access of the kinds list so
// existing tenants pick them up transparently. Add new entries here
// when adding new dispatcher events.
//
// `autoTrigger: true` flags the ones that fire automatically on a
// system event (order_placed → customer confirmation, etc.). The
// dispatcher checks both isSystem AND autoTrigger when deciding
// whether to fire — these MUST be present for the relevant flows to
// work.
const SYSTEM_KINDS = [
  { slug: 'custom', label: 'Custom / blank', autoTrigger: false },
  { slug: 'order_placed', label: 'Order placed (customer)', autoTrigger: true },
  {
    slug: 'internal_order_alert',
    label: 'New order — internal alert',
    autoTrigger: true,
  },
  { slug: 'order_processing', label: 'Order processing', autoTrigger: true },
  { slug: 'order_shipped', label: 'Order shipped', autoTrigger: true },
  { slug: 'order_delivered', label: 'Order delivered', autoTrigger: true },
  { slug: 'order_completed', label: 'Order completed', autoTrigger: true },
  { slug: 'order_cancelled', label: 'Order cancelled', autoTrigger: true },
  { slug: 'order_refunded', label: 'Order refunded', autoTrigger: true },
  { slug: 'user_invited', label: 'User invited', autoTrigger: true },
  { slug: 'password_reset', label: 'Password reset', autoTrigger: true },
  { slug: 'birthday', label: 'Birthday greeting', autoTrigger: false },
  { slug: 'eid', label: 'Eid greeting', autoTrigger: false },
  { slug: 'new_year', label: 'New year greeting', autoTrigger: false },
  { slug: 'promotional', label: 'Promotional / sale', autoTrigger: false },
];

// The slugs the backend dispatcher actually recognises. Used by the
// dispatcher to short-circuit when an event doesn't have a registered
// kind. Kept in sync with SYSTEM_KINDS above by filtering on
// autoTrigger.
export const EMAIL_SYSTEM_TRIGGER_SLUGS = SYSTEM_KINDS.filter(
  (k) => k.autoTrigger,
).map((k) => k.slug);

// Re-export so callers that used to import from the model can keep
// working without changes.
export const EMAIL_SYSTEM_KIND_SLUGS = SYSTEM_KINDS.map((k) => k.slug);

/**
 * Idempotent — only inserts system kinds that aren't already in the
 * DB for this company. Returns the number of rows inserted.
 *
 * Safe to call on every list-kinds request: when the company already
 * has every system kind seeded, this does one fast existence check
 * and exits with `created: 0`.
 */
export async function ensureSystemKindsForCompany(companyId) {
  if (!companyId) return { created: 0 };
  try {
    const existing = await EmailTemplateKind.find({
      companyId,
      isSystem: true,
    })
      .select('slug')
      .lean();
    const seen = new Set(existing.map((k) => k.slug));
    const toCreate = SYSTEM_KINDS.filter((k) => !seen.has(k.slug));
    if (toCreate.length === 0) return { created: 0 };
    await EmailTemplateKind.insertMany(
      toCreate.map((k) => ({
        companyId,
        slug: k.slug,
        label: k.label,
        isSystem: true,
        autoTrigger: k.autoTrigger,
      })),
      { ordered: false },
    );
    return { created: toCreate.length };
  } catch (err) {
    // ordered:false absorbs duplicate-key errors gracefully — those
    // just mean another request raced us to seed the same slug.
    if (err.code !== 11000) {
      logger.warn(`[seedKinds] ensure failed: ${err.message}`);
    }
    return { created: 0 };
  }
}
