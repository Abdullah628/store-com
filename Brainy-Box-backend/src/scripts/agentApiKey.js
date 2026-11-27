// Generate (or rotate) a company's external "agent" API key — the
// X-Agent-Api-Key credential that unlocks /api/agent/* for a trusted
// delivery/support partner (see middleware/requireAgentKey.js).
//
//   node src/scripts/agentApiKey.js <companySlug>
//   node src/scripts/agentApiKey.js <companySlug> --rotate
//
// Only the SHA-256 hash is ever stored (Company.agentApiKeyHash) — the
// plaintext key is printed ONCE, here, and cannot be recovered afterwards.
// Running this again without --rotate on a company that already has a key
// refuses, so you don't accidentally invalidate a key still in use by a
// partner without meaning to.

import 'dotenv/config';
import crypto from 'crypto';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { hashApiKey } from '../utils/crypto.js';

function generateKey() {
  return `bbagent_${crypto.randomBytes(24).toString('base64url')}`;
}

async function main() {
  const slug = process.argv[2];
  const rotate = process.argv.includes('--rotate');
  if (!slug) {
    console.error('Usage: node src/scripts/agentApiKey.js <companySlug> [--rotate]');
    process.exit(1);
  }

  await connectMongo();
  const company = await Company.findOne({ slug: slug.toLowerCase() }).select(
    '+agentApiKeyHash',
  );
  if (!company) {
    console.error(`No company with slug "${slug}"`);
    process.exit(1);
  }
  if (company.agentApiKeyHash && !rotate) {
    console.error(
      `"${slug}" already has an agent API key. Pass --rotate to replace it (this immediately invalidates the old one).`,
    );
    process.exit(1);
  }

  const key = generateKey();
  company.agentApiKeyHash = hashApiKey(key);
  await company.save();

  console.log('\n────────────────────────────────────────────────');
  console.log(`  Agent API key for "${company.slug}" — copy this now.`);
  console.log('  It will not be shown again.');
  console.log('────────────────────────────────────────────────\n');
  console.log(`  X-Agent-Api-Key: ${key}\n`);
  console.log(`  Example:\n  curl -H "X-Agent-Api-Key: ${key}" \\\n    http://localhost:4000/api/agent/orders/<order-id>\n`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
