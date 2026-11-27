import cron from 'node-cron';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { runMirrorForAllCompanies } from '../services/mirror/mirrorSync.service.js';

// Scheduled mirror sync. Pulls all WooCommerce + Pathao data into the
// local DB mirror + downloads images, for every active company, on
// the configured cadence. Modeled on orderEventsJob/customerSync.

let running = false;

async function tick(label) {
  if (running) {
    logger.info(`[cron] mirror ${label} skipped — previous run still going`);
    return;
  }
  running = true;
  try {
    await runMirrorForAllCompanies();
  } catch (e) {
    logger.error(`[cron] mirror ${label} failed: ${e.message}`);
  } finally {
    running = false;
  }
}

export function startMirrorSyncCron() {
  if (!config.mirror.scheduleEnabled) {
    logger.info('[cron] mirror sync disabled (MIRROR_SCHEDULE=false)');
    return;
  }
  cron.schedule(
    config.mirror.incrementalCron,
    () => tick('incremental'),
    { timezone: 'UTC' },
  );
  logger.info(
    `[cron] scheduled mirror sync (${config.mirror.incrementalCron} UTC)`,
  );
}
