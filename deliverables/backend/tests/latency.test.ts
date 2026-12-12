import http from 'node:http';
import path from 'node:path';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, createTemporalSearchExecutor } from '../src/app';
import { createActivities } from '../src/temporal/activities';
import { getLocalTodayIso } from '../src/validation';

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

describe('End-to-End API Latency, Concurrency & Abort Tests', () => {
  let testEnv: TestWorkflowEnvironment;
  let server: http.Server;
  let baseUrl: string;
  let worker: Worker;
  let workerRunPromise: Promise<void>;

  const checkIn = addDays(getLocalTodayIso(), 2);
  const checkOut = addDays(getLocalTodayIso(), 5);

  beforeAll(async () => {
    testEnv = await TestWorkflowEnvironment.createLocal({
      server: {
        ip: '127.0.0.1',
        log: { format: 'pretty', level: 'error' },
      },
    });

    const app = createApp({
      executor: createTemporalSearchExecutor(testEnv.client),
      enableRateLimit: false,
    });

    server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind API server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;

    worker = await Worker.create({
      connection: testEnv.nativeConnection,
      namespace: testEnv.namespace,
      taskQueue: 'hotel-rate-comparator',
      workflowsPath: path.resolve(__dirname, '../src/temporal/workflows.ts'),
      activities: createActivities({ supplierBaseUrl: baseUrl }),
    });
    workerRunPromise = worker.run();
  });

  afterAll(async () => {
    worker?.shutdown();
    await workerRunPromise;
    await testEnv?.teardown();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('Handles 12 concurrent full-stack searches with 0% errors and low p95 latency', async () => {
    // Warm up Temporal V8 isolate once
    const warmup = await fetch(`${baseUrl}/api/search-hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ city: 'Paris', checkIn, checkOut }),
    });
    expect(warmup.status).toBe(200);

    const cities = ['Paris', 'Tokyo', 'New York', 'London', 'Singapore', 'Dubai'];
    const durations: number[] = [];

    const results = await Promise.all(
      Array.from({ length: 12 }, async (_, idx) => {
        const start = performance.now();
        const res = await fetch(`${baseUrl}/api/search-hotels`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            city: cities[idx % cities.length],
            checkIn,
            checkOut,
          }),
        });
        const elapsed = performance.now() - start;
        durations.push(elapsed);
        const body = await res.json();
        return { status: res.status, body };
      })
    );

    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('FOUND');
      expect(r.body.bestHotel).toBeTruthy();
    }

    const sorted = [...durations].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const max = sorted[sorted.length - 1];

    console.log(
      `[latency-benchmark] 12 concurrent E2E Temporal searches -> p50: ${p50.toFixed(1)}ms | p95: ${p95.toFixed(1)}ms | max: ${max.toFixed(1)}ms`
    );

    expect(p95).toBeLessThan(1500);
  });

  it('Aborts HTTP request mid-flight and stops cleanly without server errors', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);

    await expect(
      fetch(`${baseUrl}/api/search-hotels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: 'Paris',
          checkIn,
          checkOut,
          simulation: {
            supplierA: { mode: 'delay', delayMs: 3500 },
            supplierB: { mode: 'delay', delayMs: 3500 },
          },
        }),
        signal: controller.signal,
      })
    ).rejects.toThrow();

    // Ensure server remains healthy immediately after abort
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
  });
});
