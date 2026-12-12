import type { HotelSearchResult, SearchHotelsPayload } from './types';

const SAFE_CITY_REGEX = /^[a-zA-Z0-9\s,.'-]+$/;

export function getLocalIsoDate(offsetDays = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeNightCount(checkIn: string, checkOut: string): number {
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return 0;
  }
  return Math.round((end - start) / 86_400_000);
}

export function validateSearchInput(payload: SearchHotelsPayload): string | null {
  const city = payload.city.trim();
  if (city.length < 2 || city.length > 80) {
    return 'Please enter a city name between 2 and 80 characters.';
  }
  if (!SAFE_CITY_REGEX.test(city)) {
    return 'City name contains unsupported characters.';
  }
  const today = getLocalIsoDate(0);
  if (!payload.checkIn || payload.checkIn < today) {
    return 'Check-in date cannot be in the past.';
  }
  if (!payload.checkOut || payload.checkOut <= payload.checkIn) {
    return 'Check-out date must be after check-in date.';
  }
  if (computeNightCount(payload.checkIn, payload.checkOut) > 365) {
    return 'Stay duration cannot exceed 365 nights.';
  }
  return null;
}

export async function searchHotels(
  payload: SearchHotelsPayload,
  signal: AbortSignal
): Promise<HotelSearchResult> {
  const response = await fetch('/api/search-hotels', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  const data = (await response.json().catch(() => null)) as HotelSearchResult | null;

  if (!response.ok) {
    const message =
      data?.message || `Search failed with status ${response.status}. Please try again.`;
    throw new Error(message);
  }

  if (!data) {
    throw new Error('Unexpected empty response from server.');
  }

  return data;
}
