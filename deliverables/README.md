# Hotel Rate Comparator (Temporal Workflows + TypeScript + React)

A minimal, fluid full-stack hotel rate comparator powered by **Temporal.io** workflows. It queries two mock external supplier APIs (`/supplierA/hotels` and `/supplierB/hotels`) in parallel, handles transient failures and 5-second per-supplier timeouts deterministically, and returns the lowest-priced hotel offer.

---

## Architecture

```
React UI (Vite + Tailwind + React Bits)
   │  POST /api/search-hotels (with AbortController cancel support)
   ▼
Express API Server (:3001)
   ├── Security middleware (Helmet CSP, strict CORS, Zod validation, 16KB limit, rate limiting)
   ├── Mock Suppliers: GET /supplierA/hotels, GET /supplierB/hotels
   └── Temporal Client ──► Temporal Server (:7233) ──► Temporal Worker
                                                           └── hotelRateComparatorWorkflow
                                                               ├── fetchSupplierAHotels (parallel, retry x3, 5s timeout guard)
                                                               └── fetchSupplierBHotels (parallel, retry x3, 5s timeout guard)
```

---

## Prerequisites

- **Node.js** >= 20 (tested on Node v26.13.1)
- **npm** >= 10
- **Temporal Server**: Uses global `temporal` CLI if installed, or automatically starts an embedded local Temporal Dev Server via `@temporalio/testing` (`npm run dev:temporal`).

---

## Quick Start (Single-Run Scripts)

### 1. Run the Full Stack & Open the Site
```bash
./run-site.sh
```
This script:
1. Starts the local Temporal Dev Server (`127.0.0.1:7233`, UI on `http://127.0.0.1:8233`)
2. Starts the Express Backend + Mock Suppliers (`http://127.0.0.1:3001`)
3. Starts the Temporal Worker
4. Starts the React Frontend (`http://localhost:5173`) and opens it in your browser.

Press `Ctrl+C` to stop all processes cleanly.

### 2. Run All Tests, Typechecks, Build, Security & Latency Checks
```bash
./run-tests.sh
```

---

## Individual Scripts (Frontend, Backend, Temporal Worker)

Install dependencies once:
```bash
npm run install:all
```

Run each process independently in separate terminals:
- **Temporal Dev Server**: `npm run dev:temporal`
- **Backend API & Mock Suppliers**: `npm run dev:backend` (or `npm --prefix backend run dev:server`)
- **Temporal Worker**: `npm run dev:worker` (or `npm --prefix backend run dev:worker`)
- **React Frontend**: `npm run dev:frontend` (or `npm --prefix frontend run dev`)

Production build:
```bash
npm run build
```

---

## API & Mock Supplier Endpoints

- `POST /api/search-hotels`
  - Body: `{ "city": "Paris", "checkIn": "2026-12-20", "checkOut": "2026-12-23" }`
  - Aborting the HTTP request mid-flight automatically triggers `handle.cancel()` on the Temporal workflow.
- `POST /api/search-hotels/:workflowId/cancel`
  - Explicitly cancels an active search workflow.
- `GET /supplierA/hotels` & `GET /supplierB/hotels`
  - Query params: `city`, `checkIn`, `checkOut`, plus optional simulation params (`mode=normal|delay|timeout|empty|error|flaky`, `delayMs`, `failCount`, `priceOverride`).
- `GET /health`
  - Service health check.

---

## Covered Scenarios & Tests

Located in `backend/tests/`:

- **Domain Unit Tests (`comparator.test.ts`)**:
  - Supplier A cheaper, Supplier B cheaper, equal-rate deterministic tie-break (Supplier A), single-supplier failure fallback, both-fail error, one-empty fallback, both-empty `"No hotels found"`, invalid/negative price sanitization.
- **Temporal Workflow Integration Tests (`workflow.test.ts`)**:
  - End-to-end execution via real Temporal Dev Server, Worker, and HTTP Mock Suppliers covering all 7 Basic Scenarios and 3 Advanced Scenarios:
    - Slow supplier (>5s) cancelled at 5s while proceeding with the fast supplier's result.
    - Supplier A failing 2x consecutively and succeeding on attempt 3 via Temporal retry policy.
    - Mid-flight user cancellation transitioning the workflow cleanly to `CANCELLED`.
- **Security & Edge-Case Tests (`security-edge.test.ts`)**:
  - XSS/HTML/SQL/NoSQL/command injection rejection, prototype-pollution & strict-schema enforcement, invalid calendar date rejection (`2026-02-30`), past/reversed date rejection, >16KB payload DoS protection (`413`), malformed JSON handling without stack leaks, CORS origin enforcement, Helmet CSP headers.
- **Latency & Concurrency Benchmark (`latency.test.ts`)**:
  - Executes 12 concurrent full-stack Temporal searches and verifies 0% error rate and sub-second p95 latency, plus live HTTP abort handling.

---

## Known Limitations & Assumptions

1. **Mock Data**: Supplier hotel names and nightly rates are deterministic mock/procedural records per city and stay length; prices are represented in `USD`.
2. **In-Memory Flaky Tracker**: The mock supplier `flaky` mode tracks attempt counts in an in-memory bounded TTL map (suitable for single-instance testing/demo; a multi-instance deployment would use Redis or external state).
3. **Date Validation**: Check-in dates earlier than the server's local calendar date are rejected as invalid past bookings.
4. **Local Temporal Dev Server**: `devServer.ts` uses an in-memory ephemeral Temporal dev server for zero-dependency local execution; in production, point `TEMPORAL_ADDRESS` and `TEMPORAL_NAMESPACE` to a persistent Temporal cluster.
