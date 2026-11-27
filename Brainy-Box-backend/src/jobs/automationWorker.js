import cron from 'node-cron';
import { AutomationJob } from '../models/automationJob.model.js';
import { resumeJob } from '../services/automation.service.js';
import { runWithTenant } from '../utils/tenantContext.js';
import { Company } from '../models/company.model.js';
import { logger } from '../utils/logger.js';

// Picks up to N due jobs at a time so a flood of waiting drips can't lock
// the worker for too long. Picked jobs are marked `running` atomically so
// concurrent workers don't double-fire.
const BATCH_SIZE = 25;
const STUCK_THRESHOLD_MS = 5 * 60_000; // 5 min — auto-requeue stuck runs

async function pickOneDueJob() {
  return AutomationJob.findOneAndUpdate(
    {
      status: 'queued',
      runAt: { $lte: new Date() },
    },
    {
      $set: { status: 'running', pickedUpAt: new Date() },
      $inc: { attempts: 1 },
    },
    { sort: { runAt: 1 }, new: true },
  );
}

// Re-queue jobs that were marked running but never completed (e.g. server
// crashed mid-resume). Idempotent.
async function rescueStuckJobs() {
  const cutoff = new Date(Date.now() - STUCK_THRESHOLD_MS);
  await AutomationJob.updateMany(
    { status: 'running', pickedUpAt: { $lt: cutoff } },
    {
      $set: { status: 'queued', pickedUpAt: null, lastError: 'auto-rescued from stuck running' },
    },
  );
}

async function processBatch() {
  for (let i = 0; i < BATCH_SIZE; i++) {
    const job = await pickOneDueJob();
    if (!job) return;
    try {
      // Resume needs the company tenant context (downstream calls like
      // email send + Customer lookup depend on it).
      const company = await Company.findById(job.companyId);
      if (!company) {
        job.status = 'failed';
        job.lastError = 'Company not found';
        job.completedAt = new Date();
        await job.save();
        continue;
      }
      const outcome = await runWithTenant(
        { company, companyId: String(company._id) },
        async () => resumeJob(job),
      );
      if (outcome && outcome.ok === false) {
        // Resume no-op'd because a dependency vanished during the wait
        // (automation/log/customer deleted). Record it distinctly instead of
        // a misleading 'done', so abandoned journeys are traceable.
        job.status = 'skipped';
        job.lastError = `resume skipped: ${outcome.reason || 'missing dependency'}`;
        job.completedAt = new Date();
        await job.save();
        logger.warn(
          `[automationWorker] job ${job._id} skipped: ${outcome.reason}`,
        );
        continue;
      }
      job.status = 'done';
      job.completedAt = new Date();
      await job.save();
    } catch (err) {
      job.status = 'failed';
      job.lastError = String(err.message || err).slice(0, 500);
      job.completedAt = new Date();
      await job.save();
      logger.warn(`[automationWorker] job ${job._id} failed: ${err.message}`);
    }
  }
}

export function startAutomationWorker() {
  // Every minute. Reasonable granularity for wait steps measured in
  // minutes/hours/days — finer-grained polling has no upside.
  cron.schedule(
    '* * * * *',
    () => {
      rescueStuckJobs().catch((err) =>
        logger.warn(`[automationWorker] rescue failed: ${err.message}`),
      );
      processBatch().catch((err) =>
        logger.error(`[automationWorker] batch failed: ${err.message}`),
      );
    },
    { timezone: 'UTC' },
  );
  logger.info('[cron] scheduled automation worker (every minute UTC)');
}
