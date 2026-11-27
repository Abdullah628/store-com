// One-shot role migration:
//  - Renames role 'admin' → 'manager' on every User
//  - (Idempotent: leaves owner / master / staff untouched)
//
// Run: node src/scripts/migrateRoles.js
//
// To promote a specific user to owner afterwards, see the optional flag:
//   PROMOTE_OWNER_EMAIL=somebody@example.com node src/scripts/migrateRoles.js

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { User } from '../models/user.model.js';
import { logger } from '../utils/logger.js';

async function run() {
  await connectMongo();

  // The enum on the model now rejects 'admin', so update via a raw bulk op
  // that bypasses Mongoose's pre-validation.
  const renamed = await User.collection.updateMany(
    { role: 'admin' },
    { $set: { role: 'manager' } },
  );
  logger.info(
    `[roles] renamed admin → manager on ${renamed.modifiedCount} users`,
  );

  const promoteEmail = process.env.PROMOTE_OWNER_EMAIL;
  if (promoteEmail) {
    const u = await User.findOne({ email: promoteEmail.toLowerCase() });
    if (!u) {
      logger.warn(`[roles] PROMOTE_OWNER_EMAIL not found: ${promoteEmail}`);
    } else if (u.role === 'master') {
      logger.warn(
        `[roles] ${promoteEmail} is master — not changing to owner (master already has all rights).`,
      );
    } else {
      u.role = 'owner';
      await u.save();
      logger.info(`[roles] promoted ${promoteEmail} → owner`);
    }
  }

  await mongoose.disconnect();
  logger.info('[roles] done');
}

run().catch((err) => {
  logger.error('[roles] failed', err);
  process.exit(1);
});
