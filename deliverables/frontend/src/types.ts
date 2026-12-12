export type SupplierName = 'Supplier A' | 'Supplier B';

export type SupplierMode = 'normal' | 'delay' | 'timeout' | 'empty' | 'error' | 'flaky';

export interface SupplierSimulationConfig {
  mode?: SupplierMode;
  delayMs?: number;
  failCount?: number;
  priceOverride?: number;
}

export interface SearchSimulationConfig {
  supplierA?: SupplierSimulationConfig;
  supplierB?: SupplierSimulationConfig;
}

export interface ComparableHotelOffer {
  hotelId: string;
  name: string;
  price: number;
  supplier: SupplierName;
  currency: string;
}

export interface SupplierStatusSummary {
  supplier: SupplierName;
  status: 'ok' | 'empty' | 'error' | 'timeout';
  hotelCount: number;
  durationMs: number;
  message?: string;
}

export interface HotelSearchResult {
  status: 'FOUND' | 'EMPTY' | 'ERROR' | 'CANCELLED';
  bestHotel: ComparableHotelOffer | null;
  allOffers: ComparableHotelOffer[];
  suppliers: SupplierStatusSummary[];
  message: string;
  workflowId: string;
  durationMs: number;
}

export interface SearchHotelsPayload {
  city: string;
  checkIn: string;
  checkOut: string;
  simulation?: SearchSimulationConfig;
}
