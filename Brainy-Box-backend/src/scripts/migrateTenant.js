// One-shot tenant migration:
//  1. Creates a "BrainyBox" Company doc from current .env credentials
//  2. Stamps companyId onto every existing User / Expense / CostLot
//  3. Seeds a master user from BB_MASTER_EMAIL / BB_MASTER_PASSWORD
//
// Idempotent — safe to run multiple times.

import 'dotenv/config';
import mongoose from 'mongoose';
import { connectMongo } from '../config/mongo.js';
import { Company } from '../models/company.model.js';
import { User } from '../models/user.model.js';
import { Expense } from '../models/expense.model.js';
import { CostLot } from '../models/costLot.model.js';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

const SLUG = 'brainybox';
const NAME = 'BrainyBox';

async function ensureBrainyBoxCompany() {
  let company = await Company.findOne({ slug: SLUG });
  if (company) {
    logger.info(`[migrate] BrainyBox company already exists (${company._id})`);
    return { company, created: false };
  }
  // Build from current .env. Encrypted setters apply automatically.
  company = await Company.create({
    name: NAME,
    slug: SLUG,
    isActive: true,
    wooUrl: config.woo.url || '',
    wooConsumerKey: config.woo.consumerKey || '',
    wooConsumerSecret: config.woo.consumerSecret || '',
    wooVersion: config.woo.version || 'wc/v3',
    wpUsername: config.wp.username || '',
    wpAppPassword: config.wp.appPassword || '',
    pathaoBaseUrl: config.pathao.baseUrl || 'https://api-hermes.pathao.com',
    pathaoClientId: config.pathao.clientId || '',
    pathaoClientSecret: config.pathao.clientSecret || '',
    pathaoUsername: config.pathao.username || '',
    pathaoPassword: config.pathao.password || '',
    pathaoStoreId: config.pathao.storeId || '',
    costMetaKey: config.woo.costMetaKey,
    pathaoConsignmentMetaKey: config.woo.pathaoConsignmentMetaKey,
    lowStockThreshold: config.inventory.lowStockThreshold,
  });
  logger.info(`[migrate] created BrainyBox company (${company._id})`);
  return { company, created: true };
}

async function backfillCompanyId(model, companyId, label) {
  const result = await model.updateMany(
    { $or: [{ companyId: { $exists: false } }, { companyId: null }] },
    { $set: { companyId } },
  );
  const n = result.modifiedCount ?? result.nModified ?? 0;
  logger.info(`[migrate] ${label}: stamped companyId on ${n} doc(s)`);
  return n;
}

async function ensureMasterUser() {
  const email = (process.env.BB_MASTER_EMAIL || '').toLowerCase().trim();
  const password = process.env.BB_MASTER_PASSWORD;
  if (!email || !password) {
    logger.warn(
      '[migrate] BB_MASTER_EMAIL / BB_MASTER_PASSWORD not set — skipping master seed',
    );
    return null;
  }
  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'master') {
      existing.role = 'master';
      existing.companyId = null;
      await existing.save();
      logger.info(`[migrate] promoted ${email} to master role`);
    } else {
      logger.info(`[migrate] master ${email} already exists`);
    }
    return existing;
  }
  const passwordHash = await User.hashPassword(password);
  const user = await User.create({
    email,
    passwordHash,
    name: process.env.BB_MASTER_NAME || 'Master Admin',
    role: 'master',
    companyId: null,
  });
  logger.info(`[migrate] created master user ${email}`);
  return user;
}

async function run() {
  await connectMongo();

  if (!process.env.SECRETS_KEY) {
    logger.error(
      '[migrate] SECRETS_KEY env var is required (64 hex chars). Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  const { company } = await ensureBrainyBoxCompany();
  const cid = company._id;

  await backfillCompanyId(User, cid, 'users');
  await backfillCompanyId(Expense, cid, 'expenses');
  await backfillCompanyId(CostLot, cid, 'costLots');

  // Master users have no company — null out any that were stamped above by
  // mistake (in case someone was already master before companyId existed).
  await User.updateMany({ role: 'master' }, { $set: { companyId: null } });

  await ensureMasterUser();

  logger.info('[migrate] ✓ tenant migration complete');
  await mongoose.disconnect();
}

run().catch(async (err) => {
  logger.error(`[migrate] failed: ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
