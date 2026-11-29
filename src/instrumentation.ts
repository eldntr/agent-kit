export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const [{ appConfig }, { registerGracefulShutdown, startAutomationScheduler }] =
      await Promise.all([
        import('./system/config/env'),
        import('./system/automations/cron-scheduler'),
      ]);

    registerGracefulShutdown();
    if (appConfig.scheduler.enabled) {
      startAutomationScheduler();
    }
  }
}
