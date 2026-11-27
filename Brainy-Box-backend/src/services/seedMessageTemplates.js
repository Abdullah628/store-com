import { MessageTemplate } from '../models/messageTemplate.model.js';
import { defaultMessageTemplateDefinitions } from './defaultMessageTemplates.js';
import { logger } from '../utils/logger.js';

/**
 * Idempotent — for every (kind × channel) combo defined in defaults that
 * the company doesn't already have, insert a starter template. Existing
 * templates are never overwritten, so re-running this is safe and a no-op
 * once everything has been seeded once.
 *
 * Returns { created, skipped }.
 */
export async function ensureDefaultMessageTemplatesForCompany(companyId) {
  if (!companyId) return { created: 0, skipped: 0 };

  const existing = await MessageTemplate.find({ companyId }).select(
    'kind channel',
  );
  const seen = new Set(existing.map((t) => `${t.kind}::${t.channel}`));

  const defs = defaultMessageTemplateDefinitions();
  const toCreate = defs.filter(
    (d) => !seen.has(`${d.kind}::${d.channel}`),
  );
  if (toCreate.length === 0) {
    return { created: 0, skipped: defs.length };
  }

  try {
    await MessageTemplate.insertMany(
      toCreate.map((d) => ({ ...d, companyId })),
      { ordered: false },
    );
  } catch (err) {
    if (err.code !== 11000) {
      logger.warn(`[seedMessageTemplates] insertMany failed: ${err.message}`);
    }
  }
  return {
    created: toCreate.length,
    skipped: defs.length - toCreate.length,
  };
}
