import { EmailTemplate } from '../models/emailTemplate.model.js';
import { defaultTemplateDefinitions } from './defaultTemplates.js';
import { logger } from '../utils/logger.js';

// Ensures a company has at least one template per (kind × channel). Existing
// templates of the same (kind, channel) are left alone so re-running this
// never duplicates or overwrites user edits.
//
// Returns { created, skipped }.
export async function ensureDefaultTemplatesForCompany(companyId) {
  if (!companyId) return { created: 0, skipped: 0 };
  const existing = await EmailTemplate.find({ companyId }).select(
    'kind channel',
  );
  const seen = new Set(existing.map((t) => `${t.kind}::${t.channel || 'email'}`));

  const defs = defaultTemplateDefinitions();
  const toCreate = defs.filter(
    (d) => !seen.has(`${d.kind}::${d.channel}`),
  );
  if (toCreate.length === 0) return { created: 0, skipped: defs.length };

  try {
    await EmailTemplate.insertMany(
      toCreate.map((d) => ({ ...d, companyId })),
      { ordered: false },
    );
  } catch (err) {
    // ordered:false continues past duplicates. Anything else is logged.
    if (err.code !== 11000) {
      logger.warn(`[seedTemplates] insertMany failed: ${err.message}`);
    }
  }
  return { created: toCreate.length, skipped: defs.length - toCreate.length };
}
