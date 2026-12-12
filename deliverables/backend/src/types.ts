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

export interface HotelOffer {
  hotelId: string;
  name: string;
  price: number;
}

export interface ComparableHotelOffer extends HotelOffer {
  supplier: SupplierName;
  currency: string;
}

export interface SupplierFetchResponse {
  supplier: SupplierName;
  hotels: HotelOffer[];
}

export interface SearchHotelsRequest {
  city: string;
  checkIn: string;
  checkOut: string;
  simulation?: SearchSimulationConfig;
}

export interface SupplierStatusSummary {
  supplier: SupplierName;
  status: 'ok' | 'empty' | 'error' | 'timeout';
  hotelCount: number;
  durationMs: number;
  message?: string;
}

export interface HotelSearchResult {
  status: 'FOUND' | 'EMPTY' | 'ERROR';
  bestHotel: ComparableHotelOffer | null;
  allOffers: ComparableHotelOffer[];
  suppliers: SupplierStatusSummary[];
  message: string;
  workflowId: string;
  durationMs: number;
}

export interface FetchSupplierInput {
  supplier: SupplierName;
  city: string;
  checkIn: string;
  checkOut: string;
  attemptKey: string;
  simulation?: SupplierSimulationConfig;
}

export interface HotelSearchWorkflowInput {
  city: string;
  checkIn: string;
  checkOut: string;
  activityTimeoutMs?: number;
  simulation?: SearchSimulationConfig;
}
