import {
  ActivityCancellationType,
  CancellationScope,
  isCancellation,
  proxyActivities,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import { compareSupplierOutcomes, type SupplierOutcome } from '../domain/comparator';
import type {
  HotelSearchResult,
  HotelSearchWorkflowInput,
  SupplierFetchResponse,
  SupplierName,
} from '../types';
import type { createActivities } from './activities';

const DEFAULT_ACTIVITY_TIMEOUT_MS = 5000;

const { fetchSupplierAHotels, fetchSupplierBHotels } = proxyActivities<
  ReturnType<typeof createActivities>
>({
  startToCloseTimeout: '12s',
  heartbeatTimeout: '2s',
  cancellationType: ActivityCancellationType.TRY_CANCEL,
  retry: {
    initialInterval: '120ms',
    backoffCoefficient: 2,
    maximumInterval: '1s',
    maximumAttempts: 3,
  },
});

async function runSupplierWithTimeout(
  supplier: SupplierName,
  invoke: () => Promise<SupplierFetchResponse>,
  timeoutMs: number
): Promise<SupplierOutcome> {
  const startedAt = Date.now();
  const activityScope = new CancellationScope();
  const timerScope = new CancellationScope();
  let timedOut = false;
  let settled = false;

  const activityPromise: Promise<SupplierOutcome> = activityScope.run(invoke).then(
    (res) => {
      settled = true;
      timerScope.cancel();
      return {
        supplier,
        status: 'ok' as const,
        hotels: res.hotels,
        durationMs: Date.now() - startedAt,
      };
    },
    (err) => {
      settled = true;
      timerScope.cancel();
      if (isCancellation(err)) {
        // Parent workflow cancellation must propagate so Temporal marks workflow CANCELLED.
        if (CancellationScope.current().consideredCancelled) {
          throw err;
        }
        if (timedOut) {
          return {
            supplier,
            status: 'timeout' as const,
            hotels: [],
            durationMs: Date.now() - startedAt,
            message: `${supplier} timed out after ${timeoutMs}ms`,
          };
        }
      }
      return {
        supplier,
        status: 'error' as const,
        hotels: [],
        durationMs: Date.now() - startedAt,
        message: err instanceof Error ? err.message : `${supplier} failed`,
      };
    }
  );

  // Timer promise resolves only if timeout triggers; if cancelled early it stays pending
  // while Promise.race settles via activityPromise (avoiding unhandled rejections).
  const timeoutPromise: Promise<SupplierOutcome> = new Promise((resolve) => {
    timerScope
      .run(async () => {
        await sleep(timeoutMs);
        if (!settled && !CancellationScope.current().consideredCancelled) {
          timedOut = true;
          activityScope.cancel();
          resolve({
            supplier,
            status: 'timeout',
            hotels: [],
            durationMs: Date.now() - startedAt,
            message: `${supplier} exceeded ${timeoutMs}ms timeout and was cancelled`,
          });
        }
      })
      .catch(() => {
        // Timer cancellation is expected whenever activity finishes before timeout
      });
  });

  // Ensure activityPromise never produces an unhandled rejection if timeoutPromise wins the race
  activityPromise.catch(() => undefined);

  return Promise.race([activityPromise, timeoutPromise]);
}

export async function hotelRateComparatorWorkflow(
  input: HotelSearchWorkflowInput
): Promise<HotelSearchResult> {
  const startedAt = Date.now();
  const info = workflowInfo();
  const timeoutMs = input.activityTimeoutMs ?? DEFAULT_ACTIVITY_TIMEOUT_MS;
  const attemptKeyBase = info.workflowId;

  const [outcomeA, outcomeB] = await Promise.all([
    runSupplierWithTimeout(
      'Supplier A',
      () =>
        fetchSupplierAHotels({
          supplier: 'Supplier A',
          city: input.city,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          attemptKey: `${attemptKeyBase}:A`,
          simulation: input.simulation?.supplierA,
        }),
      timeoutMs
    ),
    runSupplierWithTimeout(
      'Supplier B',
      () =>
        fetchSupplierBHotels({
          supplier: 'Supplier B',
          city: input.city,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          attemptKey: `${attemptKeyBase}:B`,
          simulation: input.simulation?.supplierB,
        }),
      timeoutMs
    ),
  ]);

  return compareSupplierOutcomes(
    [outcomeA, outcomeB],
    info.workflowId,
    Date.now() - startedAt
  );
}
