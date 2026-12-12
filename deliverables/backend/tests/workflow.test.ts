import http from 'node:http';
import path from 'node:path';
import { CancelledFailure, WorkflowFailedError } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockSuppliersRouter, MockSupplierState } from '../src/suppliers/mockSuppliers';
import { createActivities } from '../src/temporal/activities';
import { hotelRateComparatorWorkflow } from '../src/temporal/workflows';
import { getLocalTodayIso } from '../src/validation';

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

describe('Temporal Workflow Integration Tests (Basic & Advanced Scenarios)', () => {
  let testEnv: TestWorkflowEnvironment;
  let supplierServer: http.Server;
  let supplierBaseUrl: string;
  let worker: Worker;
  let workerRunPromise: Promise<void>;
  const supplierState = new MockSupplierState();

  const checkIn = addDays(getLocalTodayIso(), 2);
  const checkOut = addDays(getLocalTodayIso(), 5);
  const taskQueue = 'test-hotel-comparator';

  beforeAll(async () => {
    const supplierApp = express();
    supplierApp.use(createMockSuppliersRouter(supplierState));

    supplierServer = await new Promise<http.Server>((resolve) => {
      const srv = supplierApp.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = supplierServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind mock supplier server');
    }
    supplierBaseUrl = `http://127.0.0.1:${addr.port}`;

    testEnv = await TestWorkflowEnvironment.createLocal({
      server: {
        ip: '127.0.0.1',
        log: { format: 'pretty', level: 'error' },
      },
    });

    worker = await Worker.create({
      connection: testEnv.nativeConnection,
      namespace: testEnv.namespace,
      taskQueue,
      workflowsPath: path.resolve(__dirname, '../src/temporal/workflows.ts'),
      activities: createActivities({ supplierBaseUrl }),
    });
    workerRunPromise = worker.run();
  });

  beforeEach(() => {
    supplierState.clear();
  });

  afterAll(async () => {
    worker?.shutdown();
    await workerRunPromise;
    await testEnv?.teardown();
    await new Promise<void>((resolve) => supplierServer.close(() => resolve()));
  });

  it('Basic 1: Supplier A cheaper -> returns A result', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-a-cheaper-${Date.now()}`,
      args: [
        {
          city: 'Paris',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'normal', delayMs: 20, priceOverride: 120 },
            supplierB: { mode: 'normal', delayMs: 20, priceOverride: 180 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier A');
    expect(result.bestHotel?.price).toBe(120);
  });

  it('Basic 2: Supplier B cheaper -> returns B result', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-b-cheaper-${Date.now()}`,
      args: [
        {
          city: 'Tokyo',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'normal', delayMs: 20, priceOverride: 210 },
            supplierB: { mode: 'normal', delayMs: 20, priceOverride: 140 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier B');
    expect(result.bestHotel?.price).toBe(140);
  });

  it('Basic 3: Both return same rate -> picks Supplier A deterministically', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-tie-${Date.now()}`,
      args: [
        {
          city: 'London',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'normal', delayMs: 30, priceOverride: 110 },
            supplierB: { mode: 'normal', delayMs: 10, priceOverride: 110 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier A');
    expect(result.bestHotel?.price).toBe(110);
  });

  it('Basic 4: Supplier A fails, Supplier B succeeds -> returns B result', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-a-fail-${Date.now()}`,
      args: [
        {
          city: 'New York',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'error' },
            supplierB: { mode: 'normal', delayMs: 20 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier B');
    expect(result.suppliers.find((s) => s.supplier === 'Supplier A')?.status).toBe('error');
  });

  it('Basic 5: Both fail -> returns ERROR result', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-both-fail-${Date.now()}`,
      args: [
        {
          city: 'Paris',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'error' },
            supplierB: { mode: 'error' },
          },
        },
      ],
    });

    expect(result.status).toBe('ERROR');
    expect(result.bestHotel).toBeNull();
  });

  it('Basic 6: One returns empty -> uses available result', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-one-empty-${Date.now()}`,
      args: [
        {
          city: 'Dubai',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'empty', delayMs: 15 },
            supplierB: { mode: 'normal', delayMs: 15 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier B');
  });

  it('Basic 7: Both return empty -> returns "No hotels found"', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-both-empty-${Date.now()}`,
      args: [
        {
          city: 'Singapore',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'empty', delayMs: 15 },
            supplierB: { mode: 'empty', delayMs: 15 },
          },
        },
      ],
    });

    expect(result.status).toBe('EMPTY');
    expect(result.message).toBe('No hotels found');
    expect(result.bestHotel).toBeNull();
  });

  it('Advanced 1: One supplier takes >5s -> cancels slow activity at 5s and proceeds with other result', async () => {
    const started = Date.now();
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-timeout-5s-${Date.now()}`,
      args: [
        {
          city: 'Paris',
          checkIn,
          checkOut,
          activityTimeoutMs: 5000,
          simulation: {
            supplierA: { mode: 'normal', delayMs: 30 },
            supplierB: { mode: 'timeout', delayMs: 9000 },
          },
        },
      ],
    });
    const elapsed = Date.now() - started;

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier A');
    expect(result.suppliers.find((s) => s.supplier === 'Supplier B')?.status).toBe('timeout');
    expect(elapsed).toBeGreaterThanOrEqual(4800);
    expect(elapsed).toBeLessThan(7000);
  });

  it('Advanced 2: Supplier A fails 2x before success -> succeeds within Temporal retry policy', async () => {
    const result = await testEnv.client.workflow.execute(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId: `wf-flaky-retry-${Date.now()}`,
      args: [
        {
          city: 'Paris',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'flaky', failCount: 2, delayMs: 20, priceOverride: 99 },
            supplierB: { mode: 'normal', delayMs: 20, priceOverride: 180 },
          },
        },
      ],
    });

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier A');
    expect(result.bestHotel?.price).toBe(99);
    expect(result.suppliers.find((s) => s.supplier === 'Supplier A')?.status).toBe('ok');
  });

  it('Advanced 3: User cancels request mid-way -> workflow stops gracefully in CANCELLED state', async () => {
    const workflowId = `wf-user-cancel-${Date.now()}`;
    const handle = await testEnv.client.workflow.start(hotelRateComparatorWorkflow, {
      taskQueue,
      workflowId,
      args: [
        {
          city: 'Tokyo',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'delay', delayMs: 4000 },
            supplierB: { mode: 'delay', delayMs: 4000 },
          },
        },
      ],
    });

    await new Promise((r) => setTimeout(r, 300));
    await handle.cancel();

    await expect(handle.result()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof WorkflowFailedError &&
        (err.cause instanceof CancelledFailure ||
          (err.cause instanceof Error && err.cause.name === 'CancelledFailure'))
    );

    const description = await handle.describe();
    expect(description.status.name).toBe('CANCELLED');
  });
});
