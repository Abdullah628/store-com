import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { config } from './env.js';
import { logger } from '../utils/logger.js';
import { plainPrompt, maskedPrompt } from '../utils/prompt.js';

// Idempotent: ensures at least one master user exists on every boot.
//   1. If a master already exists → no-op
//   2. Else if BB_MASTER_EMAIL + BB_MASTER_PASSWORD are set → seed silently
//   3. Else if a TTY is attached → prompt the operator interactively
//   4. Else → log a warning and continue (PM2 with no .env credentials)
export async function seedMaster() {
  // Auto-heal any legacy `role: 'admin'` rows so the enum validator
  // doesn't fail on a later save(). Bypass Mongoose via the raw collection.
  const healed = await User.collection.updateMany(
    { role: 'admin' },
    { $set: { role: 'manager' } },
  );
  if (healed.modifiedCount > 0) {
    logger.info(
      `[seed] healed legacy 'admin' role on ${healed.modifiedCount} users → 'manager'`,
    );
  }

  // Already have at least one master? Nothing to do.
  const existingMasters = await User.countDocuments({ role: 'master' });
  if (existingMasters > 0) return;

  // Path 1 — non-interactive: env vars provided.
  let email = (config.auth.masterEmail || '').toLowerCase().trim();
  let password = config.auth.masterPassword || '';
  let name = config.auth.masterName || 'Master Admin';

  if (!email || !password) {
    // Path 2 — no env vars, but we have a TTY: prompt the operator.
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      logger.warn(
        '[seed] No master user yet, no BB_MASTER_EMAIL/BB_MASTER_PASSWORD, and no TTY. Set the env vars OR run the backend interactively once to create the master.',
      );
      return;
    }
    try {
      // eslint-disable-next-line no-console
      console.log('\n────────────────────────────────────────────────');
      // eslint-disable-next-line no-console
      console.log('  No master admin found. Let’s create one now.');
      // eslint-disable-next-line no-console
      console.log('────────────────────────────────────────────────');

      while (!email) {
        const answer = await plainPrompt('Master email: ');
        if (answer && answer.includes('@') && answer.includes('.')) {
          email = answer.toLowerCase();
        } else {
          process.stdout.write('  → enter a valid email address.\n');
        }
      }

      while (!password || password.length < 8) {
        password = await maskedPrompt('Master password (8+ chars): ');
        if (!password || password.length < 8) {
          process.stdout.write('  → at least 8 characters required.\n');
          password = '';
          continue;
        }
        const confirm = await maskedPrompt('Confirm password:           ');
        if (confirm !== password) {
          process.stdout.write('  → passwords did not match. Try again.\n');
          password = '';
        }
      }

      const nameInput = await plainPrompt('Display name [Master Admin]: ');
      if (nameInput) name = nameInput;
    } catch (err) {
      logger.warn(`[seed] master prompt cancelled: ${err.message}`);
      return;
    }
  }

  // If a user already exists with this email but isn't master, promote.
  const existing = await User.findOne({ email });
  if (existing) {
    existing.role = 'master';
    existing.companyId = null;
    existing.isActive = true;
    if (password) {
      existing.passwordHash = await User.hashPassword(password);
    }
    await existing.save();
    logger.info(`[seed] promoted ${email} to master`);
    return;
  }

  const passwordHash = await User.hashPassword(password);
  await User.create({
    email,
    passwordHash,
    name,
    role: 'master',
    companyId: null,
    isActive: true,
  });
  logger.info(`[seed] created master ${email}`);
}

// Seeds a per-company manager user using SEED_ADMIN_* env vars. Only runs if
// the "brainybox" company exists — meaning `npm run migrate:tenant` has
// been executed at least once. The master user is seeded by that script,
// not here. Also auto-heals legacy `role: 'admin'` rows by coercing them to
// `manager` so logins don't trip the enum validator.
export async function seedAdmin() {
  const email = config.auth.seedAdminEmail;
  const password = config.auth.seedAdminPassword;
  if (!password) {
    logger.warn('[seed] SEED_ADMIN_PASSWORD not set — skipping seed');
    return;
  }
  const company = await Company.findOne({ slug: 'brainybox' });
  if (!company) {
    logger.warn(
      '[seed] BrainyBox company not found — run `npm run migrate:tenant` first',
    );
    return;
  }

  // Auto-heal: any user still on the legacy `admin` role gets renamed to
  // `manager` via the raw collection (bypasses enum validation).
  const healed = await User.collection.updateMany(
    { role: 'admin' },
    { $set: { role: 'manager' } },
  );
  if (healed.modifiedCount > 0) {
    logger.info(
      `[seed] healed legacy 'admin' role on ${healed.modifiedCount} users → 'manager'`,
    );
  }

  const existing = await User.findOne({ email: email.toLowerCase().trim() });
  if (existing) {
    if (!existing.companyId && existing.role !== 'master') {
      existing.companyId = company._id;
      await existing.save();
      logger.info(`[seed] backfilled companyId for ${email}`);
    } else {
      logger.info(`[seed] manager ${email} already exists`);
    }
    return;
  }
  const passwordHash = await User.hashPassword(password);
  await User.create({
    email: email.toLowerCase().trim(),
    passwordHash,
    name: config.auth.seedAdminName,
    role: 'manager',
    companyId: company._id,
  });
  logger.info(`[seed] created manager ${email} for company ${company.slug}`);
}
