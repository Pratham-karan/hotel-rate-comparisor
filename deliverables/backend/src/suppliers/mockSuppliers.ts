import { Router, type Request, type Response } from 'express';
import type { HotelOffer, SupplierMode, SupplierName } from '../types';
import { supplierQuerySchema } from '../validation';

interface AttemptEntry {
  count: number;
  expiresAt: number;
}

const MAX_TRACKED_ATTEMPTS = 2000;
const ATTEMPT_TTL_MS = 120_000;

interface CityHotelSeed {
  idPrefix: string;
  hotels: Array<{ suffix: string; name: string; basePrice: number }>;
}

const CURATED_CITIES: Record<string, CityHotelSeed> = {
  paris: {
    idPrefix: 'PAR',
    hotels: [
      { suffix: '01', name: 'Hotel Lumiere Saint-Germain', basePrice: 215 },
      { suffix: '02', name: 'Le Marais Boutique Suites', basePrice: 189 },
      { suffix: '03', name: 'Maison Eiffel Terrace', basePrice: 264 },
    ],
  },
  tokyo: {
    idPrefix: 'TYO',
    hotels: [
      { suffix: '01', name: 'Shibuya Horizon Hotel', basePrice: 174 },
      { suffix: '02', name: 'Aoyama Zen Ryokan', basePrice: 228 },
      { suffix: '03', name: 'Ginza Minimalist Stay', basePrice: 196 },
    ],
  },
  'new york': {
    idPrefix: 'NYC',
    hotels: [
      { suffix: '01', name: 'SoHo Mercer Loft Hotel', basePrice: 279 },
      { suffix: '02', name: 'Bryant Park Atelier', basePrice: 245 },
      { suffix: '03', name: 'Chelsea Harbor Inn', basePrice: 218 },
    ],
  },
  london: {
    idPrefix: 'LON',
    hotels: [
      { suffix: '01', name: 'Covent Garden Conservatory', basePrice: 232 },
      { suffix: '02', name: 'Kensington Mews House', basePrice: 198 },
      { suffix: '03', name: 'Southbank Riverside Rooms', basePrice: 210 },
    ],
  },
  singapore: {
    idPrefix: 'SIN',
    hotels: [
      { suffix: '01', name: 'Marina Bay Courtyard', basePrice: 242 },
      { suffix: '02', name: 'Tiong Bahru Heritage Inn', basePrice: 168 },
      { suffix: '03', name: 'Orchard Canopy Suites', basePrice: 205 },
    ],
  },
  dubai: {
    idPrefix: 'DXB',
    hotels: [
      { suffix: '01', name: 'Jumeirah Palm Retreat', basePrice: 260 },
      { suffix: '02', name: 'Alserkal Design Hotel', basePrice: 184 },
      { suffix: '03', name: 'Marina Promenade Suites', basePrice: 212 },
    ],
  },
};

function hashCity(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function buildHotelsForCity(
  city: string,
  checkIn: string,
  checkOut: string,
  supplier: SupplierName,
  priceOverride?: number
): HotelOffer[] {
  const normalized = city.trim().toLowerCase();
  const nights = Math.max(
    1,
    Math.round(
      (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86_400_000
    )
  );
  const seed = hashCity(`${normalized}:${checkIn}:${nights}`);
  const supplierOffset = supplier === 'Supplier A' ? -9 : 7;

  const curated = CURATED_CITIES[normalized];
  if (curated) {
    return curated.hotels.map((item, idx) => {
      const nightly =
        priceOverride !== undefined && idx === 0
          ? priceOverride
          : Math.max(
              65,
              item.basePrice + ((seed >> (idx * 3)) % 25) - 12 + (idx % 2 === 0 ? supplierOffset : -supplierOffset)
            );
      return {
        hotelId: `${curated.idPrefix}-${supplier === 'Supplier A' ? 'A' : 'B'}-${item.suffix}`,
        name: item.name,
        price: Math.round(nightly * 100) / 100,
      };
    });
  }

  const cleanCity = city.trim().replace(/\s+/g, ' ');
  const prefix = cleanCity.slice(0, 3).toUpperCase().replace(/[^A-Z0-9]/g, 'X') || 'HTL';
  const templates = [
    `The ${cleanCity} Grand Pavilion`,
    `${cleanCity} Central Boutique`,
    `${cleanCity} Riverside Suites`,
  ];

  return templates.map((name, idx) => {
    const base = 135 + ((seed + idx * 37) % 140);
    const nightly =
      priceOverride !== undefined && idx === 0
        ? priceOverride
        : Math.max(65, base + (idx % 2 === 0 ? supplierOffset : -supplierOffset));
    return {
      hotelId: `${prefix}-${supplier === 'Supplier A' ? 'A' : 'B'}-0${idx + 1}`,
      name,
      price: Math.round(nightly * 100) / 100,
    };
  });
}

function waitAbortable(ms: number, req: Request): Promise<boolean> {
  if (ms <= 0) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (completed: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      req.off('close', onClose);
      resolve(completed);
    };
    const onClose = () => finish(false);
    const timer = setTimeout(() => finish(true), ms);
    req.on('close', onClose);
  });
}

export class MockSupplierState {
  private readonly attempts = new Map<string, AttemptEntry>();

  public recordAndCheckFailure(key: string, failCount: number): boolean {
    const now = Date.now();
    if (this.attempts.size > MAX_TRACKED_ATTEMPTS) {
      for (const [entryKey, entry] of this.attempts.entries()) {
        if (entry.expiresAt <= now) {
          this.attempts.delete(entryKey);
        }
      }
      if (this.attempts.size > MAX_TRACKED_ATTEMPTS) {
        const oldestKey = this.attempts.keys().next().value;
        if (oldestKey) this.attempts.delete(oldestKey);
      }
    }

    const existing = this.attempts.get(key);
    const currentCount = existing && existing.expiresAt > now ? existing.count + 1 : 1;
    this.attempts.set(key, {
      count: currentCount,
      expiresAt: now + ATTEMPT_TTL_MS,
    });

    return currentCount <= failCount;
  }

  public clear(): void {
    this.attempts.clear();
  }
}

export function createMockSuppliersRouter(
  state: MockSupplierState = new MockSupplierState()
): Router {
  const router = Router();

  const createSupplierHandler = (supplier: SupplierName, defaultLatencyMs: number) => {
    return async (req: Request, res: Response): Promise<void> => {
      const parsed = supplierQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid supplier query parameters',
          details: parsed.error.issues.map((i) => i.message),
        });
        return;
      }

      const {
        city,
        checkIn,
        checkOut,
        mode = 'normal',
        delayMs,
        failCount = 2,
        priceOverride,
        attemptKey,
      } = parsed.data;

      const resolvedMode: SupplierMode = mode;

      if (resolvedMode === 'error') {
        res.status(503).json({
          error: `${supplier} is temporarily unavailable`,
        });
        return;
      }

      if (resolvedMode === 'flaky') {
        const trackerKey = `${supplier}:${attemptKey || `${city}:${checkIn}:${checkOut}`}`;
        const shouldFail = state.recordAndCheckFailure(trackerKey, failCount);
        if (shouldFail) {
          res.status(503).json({
            error: `${supplier} transient failure (retrying)`,
          });
          return;
        }
      }

      let waitMs = defaultLatencyMs;
      if (resolvedMode === 'delay') {
        waitMs = delayMs ?? 1200;
      } else if (resolvedMode === 'timeout') {
        waitMs = delayMs ?? 7500;
      } else if (delayMs !== undefined) {
        waitMs = delayMs;
      }

      const completed = await waitAbortable(waitMs, req);
      if (!completed || res.writableEnded) {
        return;
      }

      if (resolvedMode === 'empty') {
        res.json({
          supplier,
          hotels: [],
        });
        return;
      }

      const hotels = buildHotelsForCity(city, checkIn, checkOut, supplier, priceOverride);
      res.json({
        supplier,
        hotels,
      });
    };
  };

  router.get('/supplierA/hotels', createSupplierHandler('Supplier A', 65));
  router.get('/supplierB/hotels', createSupplierHandler('Supplier B', 95));

  return router;
}
