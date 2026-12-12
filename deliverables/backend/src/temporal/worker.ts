import { NativeConnection, Worker } from '@temporalio/worker';
import { createActivities } from './activities';
import { TASK_QUEUE, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } from './constants';

async function connectWorkerWithRetry(
  address: string,
  maxAttempts = 20,
  delayMs = 500
): Promise<NativeConnection> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await NativeConnection.connect({ address });
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}

export async function startWorker(): Promise<void> {
  const connection = await connectWorkerWithRetry(TEMPORAL_ADDRESS);

  const supplierBaseUrl =
    process.env.SUPPLIER_BASE_URL || `http://127.0.0.1:${process.env.PORT || 3001}`;

  const worker = await Worker.create({
    connection,
    namespace: TEMPORAL_NAMESPACE,
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve('./workflows'),
    activities: createActivities({ supplierBaseUrl }),
  });

  const shutdown = () => {
    console.log('[worker] Shutdown signal received, draining worker...');
    worker.shutdown();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  console.log(
    `[worker] Temporal worker listening on taskQueue="${TASK_QUEUE}" (${TEMPORAL_ADDRESS})`
  );
  try {
    await worker.run();
  } finally {
    await connection.close();
  }
}

if (require.main === module) {
  startWorker().catch((err) => {
    console.error('[worker] Fatal error:', err);
    process.exit(1);
  });
}
