import cron from 'node-cron';
import {
  drainAllCompanies,
  rescueStuck,
} from '../services/writeback/writeback.service.js';
import { logger } from '../utils/logger.js';
import { config } from '../config/env.js';

// DB-first write-back worker. Every minute:
//   1. rescue jobs stuck in `running` (crash mid-push),
//   2. drain each mirror-enabled company's queue → push to Woo.
// Each company's drain is gated on Woo being reachable, so a down Woo just
// leaves the backlog queued; it replays automatically when Woo returns.

let running = false;

async function tick() {
  if (running) {
    logger.warn('[wooWriteback] previous tick still running — skipping');
    return;
  }
  running = true;
  try {
    await rescueStuck();
    await drainAllCompanies();
  } catch (err) {
    logger.error(`[wooWriteback] tick failed: ${err.message}`);
  } finally {
    running = false;
  }
}

export function startWooWritebackWorker() {
  // Gated on the same schedule switch as the mirror sync — if the mirror
  // isn't running there's nothing to write back through.
  if (config.mirror?.scheduleEnabled === false) {
    logger.info('[cron] woo write-back worker disabled (MIRROR_SCHEDULE=false)');
    return;
  }
  cron.schedule('* * * * *', () => tick(), { timezone: 'UTC' });
  logger.info('[cron] scheduled woo write-back worker (every minute UTC)');
}
