import { ApplicationFailure, Context } from '@temporalio/activity';
import type { FetchSupplierInput, HotelOffer, SupplierFetchResponse } from '../types';

export interface ActivityConfig {
  supplierBaseUrl: string;
}

const DEFAULT_SUPPLIER_BASE_URL =
  process.env.SUPPLIER_BASE_URL || 'http://127.0.0.1:3001';

function buildSupplierUrl(baseUrl: string, input: FetchSupplierInput): URL {
  const path = input.supplier === 'Supplier A' ? '/supplierA/hotels' : '/supplierB/hotels';
  const url = new URL(path, baseUrl);
  url.searchParams.set('city', input.city);
  url.searchParams.set('checkIn', input.checkIn);
  url.searchParams.set('checkOut', input.checkOut);
  url.searchParams.set('attemptKey', input.attemptKey);

  if (input.simulation?.mode) {
    url.searchParams.set('mode', input.simulation.mode);
  }
  if (input.simulation?.delayMs !== undefined) {
    url.searchParams.set('delayMs', String(input.simulation.delayMs));
  }
  if (input.simulation?.failCount !== undefined) {
    url.searchParams.set('failCount', String(input.simulation.failCount));
  }
  if (input.simulation?.priceOverride !== undefined) {
    url.searchParams.set('priceOverride', String(input.simulation.priceOverride));
  }
  return url;
}

function validateHotelList(raw: unknown): HotelOffer[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { hotels?: unknown }).hotels)
      ? (raw as { hotels: unknown[] }).hotels
      : null;

  if (!list) {
    throw ApplicationFailure.nonRetryable('Supplier returned malformed payload');
  }

  const hotels: HotelOffer[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.hotelId === 'string' &&
      typeof record.name === 'string' &&
      typeof record.price === 'number' &&
      Number.isFinite(record.price) &&
      record.price > 0
    ) {
      hotels.push({
        hotelId: record.hotelId,
        name: record.name,
        price: record.price,
      });
    }
  }
  return hotels;
}

async function fetchSupplierHotelsFromApi(
  input: FetchSupplierInput,
  supplierBaseUrl: string
): Promise<SupplierFetchResponse> {
  const ctx = Context.current();
  const url = buildSupplierUrl(supplierBaseUrl, input);

  // Heartbeat periodically so Temporal delivers cancellation signals promptly
  // while waiting on slow HTTP responses.
  const heartbeatInterval = setInterval(() => {
    try {
      ctx.heartbeat({ supplier: input.supplier, attempt: ctx.info.attempt });
    } catch {
      // Ignore heartbeat error if activity already finalized
    }
  }, 200);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: ctx.cancellationSignal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const message = `${input.supplier} responded with HTTP ${response.status}${
        errorText ? `: ${errorText.slice(0, 120)}` : ''
      }`;
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        throw ApplicationFailure.nonRetryable(message);
      }
      throw ApplicationFailure.retryable(message);
    }

    const payload = await response.json();
    const hotels = validateHotelList(payload);

    return {
      supplier: input.supplier,
      hotels,
    };
  } catch (err) {
    if (ctx.cancellationSignal.aborted) {
      throw err;
    }
    if (err instanceof ApplicationFailure) {
      throw err;
    }
    throw ApplicationFailure.retryable(
      err instanceof Error ? err.message : `${input.supplier} network request failed`
    );
  } finally {
    clearInterval(heartbeatInterval);
  }
}

export function createActivities(config: ActivityConfig = { supplierBaseUrl: DEFAULT_SUPPLIER_BASE_URL }) {
  return {
    async fetchSupplierAHotels(input: FetchSupplierInput): Promise<SupplierFetchResponse> {
      return fetchSupplierHotelsFromApi(
        { ...input, supplier: 'Supplier A' },
        config.supplierBaseUrl
      );
    },
    async fetchSupplierBHotels(input: FetchSupplierInput): Promise<SupplierFetchResponse> {
      return fetchSupplierHotelsFromApi(
        { ...input, supplier: 'Supplier B' },
        config.supplierBaseUrl
      );
    },
  };
}

export const { fetchSupplierAHotels, fetchSupplierBHotels } = createActivities();
