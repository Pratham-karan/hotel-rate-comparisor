import { Client, Connection } from '@temporalio/client';
import { createApp, createTemporalSearchExecutor } from './app';
import { SERVER_PORT, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } from './temporal/constants';

async function connectWithRetry(
  address: string,
  maxAttempts = 20,
  delayMs = 500
): Promise<Connection> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await Connection.connect({ address });
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

async function bootstrap(): Promise<void> {
  const connection = await connectWithRetry(TEMPORAL_ADDRESS);

  const client = new Client({
    connection,
    namespace: TEMPORAL_NAMESPACE,
  });

  const app = createApp({
    executor: createTemporalSearchExecutor(client),
  });

  const server = app.listen(SERVER_PORT, '127.0.0.1', () => {
    console.log(
      `[server] Hotel Rate Comparator API + Mock Suppliers listening on http://127.0.0.1:${SERVER_PORT}`
    );
  });

  const shutdown = async () => {
    console.log('[server] Shutting down HTTP server...');
    server.close(async () => {
      await connection.close();
      process.exit(0);
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[server] Fatal startup error:', err);
  process.exit(1);
});
