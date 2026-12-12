import { describe, expect, it } from 'vitest';
import { compareSupplierOutcomes } from '../src/domain/comparator';

describe('Hotel Rate Comparator Domain Logic (Basic Scenarios)', () => {
  it('1. Supplier A cheaper -> returns Supplier A winning hotel', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'ok',
          durationMs: 60,
          hotels: [
            { hotelId: 'A1', name: 'Lumiere A', price: 145 },
            { hotelId: 'A2', name: 'Marais A', price: 210 },
          ],
        },
        {
          supplier: 'Supplier B',
          status: 'ok',
          durationMs: 85,
          hotels: [{ hotelId: 'B1', name: 'Eiffel B', price: 175 }],
        },
      ],
      'wf-1',
      90
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel).toEqual({
      hotelId: 'A1',
      name: 'Lumiere A',
      price: 145,
      supplier: 'Supplier A',
      currency: 'USD',
    });
  });

  it('2. Supplier B cheaper -> returns Supplier B winning hotel', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'ok',
          durationMs: 70,
          hotels: [{ hotelId: 'A1', name: 'Lumiere A', price: 220 }],
        },
        {
          supplier: 'Supplier B',
          status: 'ok',
          durationMs: 75,
          hotels: [{ hotelId: 'B1', name: 'Budget B', price: 132 }],
        },
      ],
      'wf-2',
      80
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel).toEqual({
      hotelId: 'B1',
      name: 'Budget B',
      price: 132,
      supplier: 'Supplier B',
      currency: 'USD',
    });
  });

  it('3. Both return same rate -> picks deterministically (Supplier A)', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier B',
          status: 'ok',
          durationMs: 80,
          hotels: [{ hotelId: 'B1', name: 'Same Rate B', price: 150 }],
        },
        {
          supplier: 'Supplier A',
          status: 'ok',
          durationMs: 70,
          hotels: [{ hotelId: 'A1', name: 'Same Rate A', price: 150 }],
        },
      ],
      'wf-3',
      85
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier A');
    expect(result.bestHotel?.hotelId).toBe('A1');
    expect(result.bestHotel?.price).toBe(150);
  });

  it('4. Supplier A fails, Supplier B succeeds -> returns Supplier B result', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'error',
          durationMs: 420,
          hotels: [],
          message: 'HTTP 503',
        },
        {
          supplier: 'Supplier B',
          status: 'ok',
          durationMs: 90,
          hotels: [{ hotelId: 'B1', name: 'Fallback B', price: 185 }],
        },
      ],
      'wf-4',
      430
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier B');
    expect(result.bestHotel?.name).toBe('Fallback B');
    expect(result.suppliers.find((s) => s.supplier === 'Supplier A')?.status).toBe('error');
  });

  it('5. Both fail -> returns ERROR status', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'error',
          durationMs: 300,
          hotels: [],
          message: 'HTTP 503',
        },
        {
          supplier: 'Supplier B',
          status: 'timeout',
          durationMs: 5000,
          hotels: [],
          message: 'Timed out',
        },
      ],
      'wf-5',
      5005
    );

    expect(result.status).toBe('ERROR');
    expect(result.bestHotel).toBeNull();
    expect(result.message).toMatch(/failed/i);
  });

  it('6. One returns empty -> uses available result', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'ok',
          durationMs: 55,
          hotels: [],
        },
        {
          supplier: 'Supplier B',
          status: 'ok',
          durationMs: 90,
          hotels: [{ hotelId: 'B9', name: 'Available B', price: 199 }],
        },
      ],
      'wf-6',
      95
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.supplier).toBe('Supplier B');
    expect(result.bestHotel?.hotelId).toBe('B9');
  });

  it('7. Both return empty -> returns "No hotels found"', () => {
    const result = compareSupplierOutcomes(
      [
        { supplier: 'Supplier A', status: 'ok', durationMs: 55, hotels: [] },
        { supplier: 'Supplier B', status: 'ok', durationMs: 65, hotels: [] },
      ],
      'wf-7',
      70
    );

    expect(result.status).toBe('EMPTY');
    expect(result.bestHotel).toBeNull();
    expect(result.message).toBe('No hotels found');
  });

  it('Sanitizes invalid/negative/NaN prices out of offers', () => {
    const result = compareSupplierOutcomes(
      [
        {
          supplier: 'Supplier A',
          status: 'ok',
          durationMs: 40,
          hotels: [
            { hotelId: 'BAD1', name: 'Free Bug', price: -20 },
            { hotelId: 'BAD2', name: 'NaN Hotel', price: Number.NaN },
            { hotelId: 'GOOD1', name: 'Valid Hotel', price: 164.555 },
          ],
        },
        { supplier: 'Supplier B', status: 'ok', durationMs: 45, hotels: [] },
      ],
      'wf-edge',
      50
    );

    expect(result.status).toBe('FOUND');
    expect(result.bestHotel?.hotelId).toBe('GOOD1');
    expect(result.bestHotel?.price).toBe(164.56);
    expect(result.allOffers).toHaveLength(1);
  });
});
