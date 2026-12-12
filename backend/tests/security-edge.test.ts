import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, type HotelSearchExecutor } from '../src/app';
import { getLocalTodayIso } from '../src/validation';

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const stubExecutor: HotelSearchExecutor = {
  async executeSearch(workflowId) {
    return {
      status: 'FOUND',
      bestHotel: {
        hotelId: 'PAR-A-01',
        name: 'Hotel Lumiere',
        price: 175,
        supplier: 'Supplier A',
        currency: 'USD',
      },
      allOffers: [],
      suppliers: [],
      message: 'Best hotel rate found',
      workflowId,
      durationMs: 25,
    };
  },
  async cancelSearch() {
    return true;
  },
};

describe('Security, Injection & Edge-Case Protection Tests', () => {
  const app = createApp({ executor: stubExecutor, enableRateLimit: false });
  const validCheckIn = addDays(getLocalTodayIso(), 2);
  const validCheckOut = addDays(getLocalTodayIso(), 4);

  it('Applies strict security headers and disables X-Powered-By', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('Blocks disallowed CORS origins', async () => {
    const res = await request(app)
      .post('/api/search-hotels')
      .set('Origin', 'https://attacker.example.com')
      .send({ city: 'Paris', checkIn: validCheckIn, checkOut: validCheckOut });
    expect(res.status).toBe(403);
  });

  it('Rejects XSS / HTML script injection in city', async () => {
    const payloads = [
      '<script>alert(1)</script>',
      'Paris"><img src=x onerror=alert(1)>',
      'javascript:alert(1)',
    ];
    for (const city of payloads) {
      const res = await request(app)
        .post('/api/search-hotels')
        .send({ city, checkIn: validCheckIn, checkOut: validCheckOut });
      expect(res.status).toBe(400);
      expect(res.body.status).toBe('ERROR');
    }
  });

  it('Rejects SQL / NoSQL / command injection payloads', async () => {
    const res1 = await request(app)
      .post('/api/search-hotels')
      .send({ city: "Paris'; DROP TABLE hotels;--", checkIn: validCheckIn, checkOut: validCheckOut });
    expect(res1.status).toBe(400);

    const res2 = await request(app)
      .post('/api/search-hotels')
      .send({ city: { $ne: '' }, checkIn: validCheckIn, checkOut: validCheckOut });
    expect(res2.status).toBe(400);

    const res3 = await request(app)
      .post('/api/search-hotels')
      .send({ city: 'Paris && rm -rf /', checkIn: validCheckIn, checkOut: validCheckOut });
    expect(res3.status).toBe(400);
  });

  it('Rejects prototype pollution & unknown strict fields', async () => {
    const rawJson = '{"city":"Paris","checkIn":"' + validCheckIn + '","checkOut":"' + validCheckOut + '","__proto__":{"polluted":true}}';
    const res1 = await request(app)
      .post('/api/search-hotels')
      .set('Content-Type', 'application/json')
      .send(rawJson);
    expect(res1.status).toBe(400);

    const res2 = await request(app)
      .post('/api/search-hotels')
      .send({
        city: 'Paris',
        checkIn: validCheckIn,
        checkOut: validCheckOut,
        supplierUrl: 'http://169.254.169.254/latest/meta-data',
      });
    expect(res2.status).toBe(400);
  });

  it('Rejects invalid calendar dates (Feb 30), past dates, and reversed check-in/check-out', async () => {
    const invalidCases = [
      { city: 'Paris', checkIn: '2026-02-30', checkOut: validCheckOut },
      { city: 'Paris', checkIn: '2020-01-01', checkOut: '2020-01-04' },
      { city: 'Paris', checkIn: validCheckOut, checkOut: validCheckIn },
      { city: 'Paris', checkIn: validCheckIn, checkOut: validCheckIn },
      { city: 'Paris', checkIn: validCheckIn, checkOut: addDays(validCheckIn, 400) },
    ];

    for (const body of invalidCases) {
      const res = await request(app).post('/api/search-hotels').send(body);
      expect(res.status).toBe(400);
    }
  });

  it('Rejects oversized JSON payloads (>16kb) without crashing', async () => {
    const hugeBody = JSON.stringify({
      city: 'A'.repeat(20_000),
      checkIn: validCheckIn,
      checkOut: validCheckOut,
    });
    const res = await request(app)
      .post('/api/search-hotels')
      .set('Content-Type', 'application/json')
      .send(hugeBody);
    expect(res.status).toBe(413);
  });

  it('Rejects malformed JSON cleanly without leaking stack traces', async () => {
    const res = await request(app)
      .post('/api/search-hotels')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toContain('SyntaxError');
    expect(JSON.stringify(res.body)).not.toContain('node_modules');
  });

  it('Validates workflowId parameter on cancel endpoint against path/script injection', async () => {
    const res = await request(app).post('/api/search-hotels/invalid$id!@%23/cancel');
    expect(res.status).toBe(400);
  });

  it('Validates query parameters on mock supplier endpoints directly', async () => {
    const res = await request(app).get('/supplierA/hotels?city=<script>&checkIn=2026-12-20&checkOut=2026-12-22');
    expect(res.status).toBe(400);
  });
});
