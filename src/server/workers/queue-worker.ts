import { AutomationRepository } from '../../infra/db/automation-repo';
import { closeDb } from '../../infra/db/connection';
import { closeAllMcpConnections } from '../../infra/llm-providers/mcp-client-manager';
import { logger } from '../../infra/observability/logger';
import { closeRedisClients } from '../../infra/redis/client';
import { type AutomationJobPayload, consumeAutomationJobs } from '../../infra/redis/job-queue';
import { executeAutomationRun } from '../use-cases/automations/run-automation';

async function handleJob(job: AutomationJobPayload, signal: AbortSignal): Promise<void> {
  if (job.type !== 'automation.run') {
    logger.warn('Ignoring unsupported job type', { type: job.type, jobId: job.jobId });
    return;
  }

  const auto = await AutomationRepository.getAutomation(job.automationId, job.userId);
  if (!auto) {
    logger.warn('Skipping queued automation job: automation no longer exists', {
      automationId: job.automationId,
      userId: job.userId,
      jobId: job.jobId,
    });
    return;
  }

  await executeAutomationRun({
    automation: auto,
    prompt: job.prompt,
    userId: job.userId,
    triggerSource: job.triggerSource,
    body: job.body,
    signal,
  });
}

export async function startWorker(): Promise<void> {
  const controller = new AbortController();

  const shutdown = () => {
    logger.info('Worker shutdown signal received');
    controller.abort();
  };

  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  logger.info('Starting automation Redis Streams worker', { pid: process.pid });

  try {
    await consumeAutomationJobs((job) => handleJob(job, controller.signal), {
      signal: controller.signal,
    });
  } finally {
    await Promise.allSettled([closeAllMcpConnections(), closeRedisClients(), closeDb()]);
    logger.info('Automation worker stopped cleanly');
  }
}

if (require.main === module) {
  startWorker().catch((err) => {
    logger.error('Fatal worker failure', { err });
    process.exitCode = 1;
  });
}
