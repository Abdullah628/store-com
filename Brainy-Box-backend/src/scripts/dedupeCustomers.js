// One-shot dedupe of Customer records that share the same physical
// phone number but ended up as multiple rows because of inconsistent
// country canonicalization (the bug fixed in customer.service.js).
//
// For each company × canonical-phone group with >1 record:
//   · Picks the "winner" — preference order: lowest createdAt with a
//     matching canonical phone, else the most-updated record. The
//     winner keeps its _id (so any existing references stay valid).
//   · Merges loser fields into the winner, preferring non-empty values.
//   · Deletes the losers.
//   · Re-runs syncCustomerByPhone on the winner so stats / segment /
//     star rating recompute from the full order history.
//
// Re-runnable. If nothing's duplicated it's a no-op.
//
// Run: node src/scripts/dedupeCustomers.js
//      DRY_RUN=1 node src/scripts/dedupeCustomers.js  # report only

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Customer } from '../models/customer.model.js';
import { normaliseE164, phoneKey } from '../utils/phone.js';
import { syncCustomerByPhone } from '../services/customer.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { Company } from '../models/company.model.js';
import { logger } from '../utils/logger.js';

const DRY_RUN = process.env.DRY_RUN === '1';

function score(c) {
  // Higher = better. Used to pick the winner inside a duplicate group.
  let s = 0;
  if (c.email) s += 5;
  if (c.firstName) s += 3;
  if (c.lastName) s += 3;
  if (Array.isArray(c.children) && c.children.length > 0) s += c.children.length * 4;
  if (c.billingAddress?.address_1) s += 2;
  if (c.shippingAddress?.address_1) s += 2;
  if (c.stats?.totalOrders) s += c.stats.totalOrders;
  return s;
}

function mergeFields(winner, loser) {
  // Copy non-empty values from loser into winner where winner is empty.
  winner.email = winner.email || loser.email || '';
  winner.firstName = winner.firstName || loser.firstName || '';
  winner.lastName = winner.lastName || loser.lastName || '';
  if (!winner.billingAddress?.address_1 && loser.billingAddress?.address_1) {
    winner.billingAddress = loser.billingAddress;
  }
  if (!winner.shippingAddress?.address_1 && loser.shippingAddress?.address_1) {
    winner.shippingAddress = loser.shippingAddress;
  }
  // Children: union by name+dob (avoids creating duplicate kid rows).
  const seenKids = new Set(
    (winner.children || []).map((k) => `${(k.name || '').toLowerCase()}|${k.dob || ''}`),
  );
  for (const k of loser.children || []) {
    const key = `${(k.name || '').toLowerCase()}|${k.dob || ''}`;
    if (!seenKids.has(key)) {
      winner.children = [...(winner.children || []), k];
      seenKids.add(key);
    }
  }
  // Tags: union.
  const seenTags = new Set((winner.tags || []).map((t) => t.toLowerCase()));
  for (const t of loser.tags || []) {
    if (!seenTags.has(t.toLowerCase())) {
      winner.tags = [...(winner.tags || []), t];
      seenTags.add(t.toLowerCase());
    }
  }
  // If either side is marked deleted, prefer NOT deleted on the merged
  // result (so the customer comes back if one of the dupes was a
  // mid-cleanup tombstone).
  winner.isDeleted = winner.isDeleted && loser.isDeleted;
}

async function run() {
  await connectMongo();

  const companies = await Company.find({}, '_id name');
  let totalGroups = 0;
  let totalMerged = 0;
  let totalDeleted = 0;
  let totalSkipped = 0;
  let totalResynced = 0;

  for (const company of companies) {
    logger.info(`[dedupe] scanning company ${company.name} (${company._id})`);

    // Pull every customer for this company.
    const all = await Customer.find({ companyId: company._id });

    // Group by phoneKey — the last-10-digit dedup signal. This catches
    // duplicates that share the same physical phone regardless of whether
    // they were stored in legacy `01...`, half-normalised `880...`, or
    // E.164 `+880...` form. (Previously we grouped by `normaliseE164` only,
    // which missed dupes when one side wouldn't normalise cleanly.)
    const groups = new Map();
    for (const c of all) {
      const key = phoneKey(c.phone);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }

    for (const [key, members] of groups) {
      if (members.length < 2) continue;
      totalGroups += 1;
      // Pick the E.164-form member to drive the canonical output. If
      // none of the dupes is in E.164 yet, fall back to normalising
      // the first member's phone with the BD default.
      const e164Winner = members.find((m) =>
        String(m.phone || '').startsWith('+'),
      );
      const canon = e164Winner
        ? e164Winner.phone
        : normaliseE164(members[0].phone, 'BD');
      logger.info(
        `[dedupe]   key=${key} canon=${canon}: ${members.length} dupes (${members
          .map((m) => `${m._id}:"${m.phone}"`)
          .join(', ')})`,
      );

      if (DRY_RUN) {
        totalSkipped += members.length - 1;
        continue;
      }

      // Pick the winner: prefer the record already in E.164 form (so we
      // keep the post-migration row), then score, then earliest createdAt.
      members.sort((a, b) => {
        const aE = String(a.phone || '').startsWith('+') ? 1 : 0;
        const bE = String(b.phone || '').startsWith('+') ? 1 : 0;
        if (aE !== bE) return bE - aE;
        const ds = score(b) - score(a);
        if (ds !== 0) return ds;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      });
      const winner = members[0];
      const losers = members.slice(1);

      // Merge fields then set canonical phone.
      for (const l of losers) mergeFields(winner, l);
      winner.phone = canon;
      try {
        await winner.save();
      } catch (e) {
        logger.warn(
          `[dedupe]   winner save failed for ${winner._id}: ${e.message}`,
        );
        // Skip this group — leave the dupes in place so we don't lose data.
        continue;
      }

      for (const l of losers) {
        try {
          await Customer.deleteOne({ _id: l._id });
          totalDeleted += 1;
        } catch (e) {
          logger.warn(
            `[dedupe]   loser delete failed for ${l._id}: ${e.message}`,
          );
        }
      }
      totalMerged += 1;

      // Re-sync the winner so stats / segment / stars recompute from
      // ALL orders that now resolve to the canonical phone. Must run
      // inside the tenant context because the WC service reads the
      // active company's credentials.
      try {
        await runWithTenant({ company }, () =>
          syncCustomerByPhone(company._id, canon),
        );
        totalResynced += 1;
      } catch (e) {
        logger.warn(
          `[dedupe]   resync failed for ${canon}: ${e.message}`,
        );
      }
    }
  }

  logger.info(
    `[dedupe] done · duplicateGroups=${totalGroups} merged=${totalMerged} deleted=${totalDeleted} resynced=${totalResynced}${
      DRY_RUN ? ` (DRY_RUN — ${totalSkipped} would have been deleted)` : ''
    }`,
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  logger.error(`[dedupe] failed: ${err.message}`);
  process.exit(1);
});
