import crypto from 'node:crypto';
import compression from 'compression';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import {
  CancelledFailure,
  Client,
  WorkflowFailedError,
} from '@temporalio/client';
import { createMockSuppliersRouter, MockSupplierState } from './suppliers/mockSuppliers';
import { TASK_QUEUE } from './temporal/constants';
import { hotelRateComparatorWorkflow } from './temporal/workflows';
import type { HotelSearchResult, SearchHotelsRequest } from './types';
import { searchHotelsSchema, workflowIdSchema } from './validation';

export interface HotelSearchExecutor {
  executeSearch(
    workflowId: string,
    payload: SearchHotelsRequest,
    abortSignal?: AbortSignal
  ): Promise<HotelSearchResult>;
  cancelSearch(workflowId: string): Promise<boolean>;
}

export function createTemporalSearchExecutor(client: Client): HotelSearchExecutor {
  return {
    async executeSearch(workflowId, payload, abortSignal) {
      const handle = await client.workflow.start(hotelRateComparatorWorkflow, {
        taskQueue: TASK_QUEUE,
        workflowId,
        args: [
          {
            city: payload.city,
            checkIn: payload.checkIn,
            checkOut: payload.checkOut,
            simulation: payload.simulation,
          },
        ],
      });

      const onAbort = () => {
        handle.cancel().catch(() => undefined);
      };

      if (abortSignal) {
        if (abortSignal.aborted) {
          await handle.cancel().catch(() => undefined);
        } else {
          abortSignal.addEventListener('abort', onAbort, { once: true });
        }
      }

      try {
        return await handle.result();
      } finally {
        abortSignal?.removeEventListener('abort', onAbort);
      }
    },

    async cancelSearch(workflowId) {
      try {
        const handle = client.workflow.getHandle(workflowId);
        await handle.cancel();
        return true;
      } catch {
        return false;
      }
    },
  };
}

export interface CreateAppOptions {
  executor: HotelSearchExecutor;
  supplierState?: MockSupplierState;
  allowedOrigins?: string[];
  enableRateLimit?: boolean;
}

function isCancelledWorkflowError(err: unknown): boolean {
  if (err instanceof CancelledFailure) {
    return true;
  }
  if (err instanceof Error && err.name === 'CancelledFailure') {
    return true;
  }
  if (err instanceof WorkflowFailedError) {
    return (
      err.cause instanceof CancelledFailure ||
      (err.cause instanceof Error && err.cause.name === 'CancelledFailure') ||
      err.message.toLowerCase().includes('cancelled')
    );
  }
  return false;
}

export function createApp(options: CreateAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');

  const allowedOrigins = options.allowedOrigins ?? [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
  ];

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy'));
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Accept'],
      maxAge: 600,
    })
  );

  app.use(compression());
  app.use(express.json({ limit: '16kb', strict: true }));

  if (options.enableRateLimit !== false) {
    app.use(
      '/api',
      rateLimit({
        windowMs: 60_000,
        limit: 180,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: {
          status: 'ERROR',
          message: 'Too many requests. Please slow down and try again.',
        },
      })
    );
  }

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'hotel-rate-comparator', timestamp: new Date().toISOString() });
  });

  // Mock Supplier APIs
  app.use(createMockSuppliersRouter(options.supplierState));

  // Explicit cancel endpoint for active searches
  app.post('/api/search-hotels/:workflowId/cancel', async (req: Request, res: Response) => {
    const parsedId = workflowIdSchema.safeParse(req.params.workflowId);
    if (!parsedId.success) {
      res.status(400).json({
        status: 'ERROR',
        message: 'Invalid workflow identifier',
      });
      return;
    }

    const cancelled = await options.executor.cancelSearch(parsedId.data);
    res.status(cancelled ? 200 : 404).json({
      status: cancelled ? 'CANCELLED' : 'NOT_FOUND',
      workflowId: parsedId.data,
      message: cancelled ? 'Search workflow cancelled' : 'Workflow not found or already completed',
    });
  });

  // Main search endpoint
  app.post('/api/search-hotels', async (req: Request, res: Response, next: NextFunction) => {
    const parsed = searchHotelsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        status: 'ERROR',
        message: parsed.error.issues[0]?.message || 'Invalid search parameters',
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.') || 'body',
          message: issue.message,
        })),
      });
      return;
    }

    const workflowId = `hotel-search-${crypto.randomUUID()}`;
    const abortController = new AbortController();

    const onResponseClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onResponseClose);

    try {
      const result = await options.executor.executeSearch(
        workflowId,
        parsed.data,
        abortController.signal
      );

      if (res.writableEnded || abortController.signal.aborted) {
        return;
      }

      if (result.status === 'ERROR') {
        res.status(502).json(result);
        return;
      }

      res.status(200).json(result);
    } catch (err) {
      if (abortController.signal.aborted || isCancelledWorkflowError(err)) {
        if (!res.writableEnded) {
          res.status(499).json({
            status: 'CANCELLED',
            bestHotel: null,
            allOffers: [],
            suppliers: [],
            message: 'Search cancelled by user',
            workflowId,
            durationMs: 0,
          });
        }
        return;
      }
      next(err);
    } finally {
      res.off('close', onResponseClose);
    }
  });

  // Malformed JSON, oversized payloads, & CORS / unexpected error handler (never leaks internals)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const errObj = err as { status?: number; type?: string; message?: string };

    if (errObj?.status === 413 || errObj?.type === 'entity.too.large') {
      res.status(413).json({
        status: 'ERROR',
        message: 'Request payload exceeds maximum allowed size',
      });
      return;
    }

    if (err instanceof SyntaxError && errObj?.status === 400) {
      res.status(400).json({
        status: 'ERROR',
        message: 'Malformed JSON request body',
      });
      return;
    }

    if (err instanceof Error && err.message.includes('CORS')) {
      res.status(403).json({
        status: 'ERROR',
        message: 'Origin not allowed',
      });
      return;
    }

    console.error('[server] Unhandled error:', err);
    if (!res.writableEnded) {
      res.status(500).json({
        status: 'ERROR',
        message: 'Internal server error while searching hotels',
      });
    }
  });

  return app;
}
