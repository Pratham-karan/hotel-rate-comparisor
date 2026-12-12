import type {
  ComparableHotelOffer,
  HotelOffer,
  HotelSearchResult,
  SupplierName,
  SupplierStatusSummary,
} from '../types';

export interface SupplierOutcome {
  supplier: SupplierName;
  status: 'ok' | 'error' | 'timeout';
  hotels: HotelOffer[];
  durationMs: number;
  message?: string;
}

const SUPPLIER_PRIORITY: Record<SupplierName, number> = {
  'Supplier A': 0,
  'Supplier B': 1,
};

/**
 * Deterministically sorts hotel offers by lowest price first, then Supplier A before Supplier B,
 * then hotelId and name.
 */
export function sortOffersDeterministically(
  offers: ComparableHotelOffer[]
): ComparableHotelOffer[] {
  return [...offers].sort((a, b) => {
    if (a.price !== b.price) {
      return a.price - b.price;
    }
    const supplierDiff = SUPPLIER_PRIORITY[a.supplier] - SUPPLIER_PRIORITY[b.supplier];
    if (supplierDiff !== 0) {
      return supplierDiff;
    }
    const idDiff = a.hotelId.localeCompare(b.hotelId);
    if (idDiff !== 0) {
      return idDiff;
    }
    return a.name.localeCompare(b.name);
  });
}

function sanitizeOffers(supplier: SupplierName, hotels: HotelOffer[]): ComparableHotelOffer[] {
  const valid: ComparableHotelOffer[] = [];
  for (const hotel of hotels) {
    if (
      hotel &&
      typeof hotel.hotelId === 'string' &&
      hotel.hotelId.trim().length > 0 &&
      typeof hotel.name === 'string' &&
      hotel.name.trim().length > 0 &&
      typeof hotel.price === 'number' &&
      Number.isFinite(hotel.price) &&
      hotel.price > 0
    ) {
      valid.push({
        hotelId: hotel.hotelId.trim(),
        name: hotel.name.trim(),
        price: Math.round(hotel.price * 100) / 100,
        supplier,
        currency: 'USD',
      });
    }
  }
  return valid;
}

/**
 * Aggregates and compares results from Supplier A and Supplier B into the final API response.
 */
export function compareSupplierOutcomes(
  outcomes: SupplierOutcome[],
  workflowId: string,
  totalDurationMs: number
): HotelSearchResult {
  const suppliers: SupplierStatusSummary[] = [];
  const collectedOffers: ComparableHotelOffer[] = [];
  let failureCount = 0;

  for (const outcome of outcomes) {
    if (outcome.status === 'error' || outcome.status === 'timeout') {
      failureCount += 1;
      suppliers.push({
        supplier: outcome.supplier,
        status: outcome.status,
        hotelCount: 0,
        durationMs: outcome.durationMs,
        message: outcome.message,
      });
      continue;
    }

    const validOffers = sanitizeOffers(outcome.supplier, outcome.hotels);
    collectedOffers.push(...validOffers);
    suppliers.push({
      supplier: outcome.supplier,
      status: validOffers.length === 0 ? 'empty' : 'ok',
      hotelCount: validOffers.length,
      durationMs: outcome.durationMs,
      message: validOffers.length === 0 ? 'No hotels returned' : undefined,
    });
  }

  if (failureCount === outcomes.length && outcomes.length > 0) {
    return {
      status: 'ERROR',
      bestHotel: null,
      allOffers: [],
      suppliers,
      message: 'Failed to retrieve hotel rates from all suppliers',
      workflowId,
      durationMs: totalDurationMs,
    };
  }

  const sortedOffers = sortOffersDeterministically(collectedOffers);
  if (sortedOffers.length === 0) {
    return {
      status: 'EMPTY',
      bestHotel: null,
      allOffers: [],
      suppliers,
      message: 'No hotels found',
      workflowId,
      durationMs: totalDurationMs,
    };
  }

  return {
    status: 'FOUND',
    bestHotel: sortedOffers[0],
    allOffers: sortedOffers,
    suppliers,
    message: 'Best hotel rate found',
    workflowId,
    durationMs: totalDurationMs,
  };
}
