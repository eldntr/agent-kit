export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const [{ appConfig }, { registerGracefulShutdown, startAutomationScheduler }] =
      await Promise.all([import('./infra/config/env'), import('./server/workers/cron-scheduler')]);

    registerGracefulShutdown();
    if (appConfig.scheduler.enabled) {
      startAutomationScheduler();
    }
  }
}
