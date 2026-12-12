import { TestWorkflowEnvironment } from '@temporalio/testing';

async function main(): Promise<void> {
  const port = Number(process.env.TEMPORAL_PORT || 7233);
  const uiPort = Number(process.env.TEMPORAL_UI_PORT || 8233);

  console.log(`[temporal-dev] Starting local Temporal dev server on 127.0.0.1:${port}...`);
  const env = await TestWorkflowEnvironment.createLocal({
    server: {
      ip: '127.0.0.1',
      port,
      ui: true,
      uiPort,
      log: { format: 'pretty', level: 'warn' },
    },
  });

  console.log(
    `[temporal-dev] Temporal server ready at 127.0.0.1:${port} (UI: http://127.0.0.1:${uiPort})`
  );

  // Keep the Node.js event loop active until a termination signal arrives
  const keepAlive = setInterval(() => undefined, 60_000);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(keepAlive);
    console.log('[temporal-dev] Shutting down Temporal dev server...');
    await env.teardown();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[temporal-dev] Failed to start Temporal server:', err);
  process.exit(1);
});
