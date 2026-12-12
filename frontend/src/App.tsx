import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeNightCount,
  getLocalIsoDate,
  searchHotels,
  validateSearchInput,
} from './api';
import { BlurText } from './components/reactbits/BlurText';
import { CountUp } from './components/reactbits/CountUp';
import { ShinyText } from './components/reactbits/ShinyText';
import { SpotlightCard } from './components/reactbits/SpotlightCard';
import type {
  HotelSearchResult,
  SearchSimulationConfig,
  SupplierName,
  SupplierStatusSummary,
} from './types';

type SimulationPresetId =
  | 'normal'
  | 'flakyA'
  | 'slowB'
  | 'emptyOne'
  | 'emptyBoth'
  | 'bothFail';

interface SimulationPreset {
  id: SimulationPresetId;
  label: string;
  description: string;
  config?: SearchSimulationConfig;
}

const SIMULATION_PRESETS: SimulationPreset[] = [
  { id: 'normal', label: 'Normal', description: 'Both suppliers respond in ~80ms' },
  {
    id: 'flakyA',
    label: 'A Flaky (2x Retry)',
    description: 'Supplier A fails twice then succeeds via Temporal retry policy',
    config: { supplierA: { mode: 'flaky', failCount: 2 } },
  },
  {
    id: 'slowB',
    label: 'B Slow (>5s Timeout)',
    description: 'Supplier B exceeds 5s budget, cancelled automatically',
    config: { supplierB: { mode: 'timeout', delayMs: 7500 } },
  },
  {
    id: 'emptyOne',
    label: 'One Empty',
    description: 'Supplier A returns empty, falls back cleanly to B',
    config: { supplierA: { mode: 'empty' } },
  },
  {
    id: 'emptyBoth',
    label: 'Both Empty',
    description: 'Both suppliers return zero hotels',
    config: { supplierA: { mode: 'empty' }, supplierB: { mode: 'empty' } },
  },
  {
    id: 'bothFail',
    label: 'Both Error',
    description: 'Both suppliers return 503 after retries',
    config: { supplierA: { mode: 'error' }, supplierB: { mode: 'error' } },
  },
];

const QUICK_CITIES = ['Paris', 'Tokyo', 'New York', 'London'];

function getSupplierBadgeClasses(supplier: SupplierName): string {
  return supplier === 'Supplier A'
    ? 'border-sky-400/25 bg-sky-400/10 text-sky-300'
    : 'border-indigo-400/25 bg-indigo-400/10 text-indigo-300';
}

function getTelemetryPillClasses(status: SupplierStatusSummary['status']): string {
  switch (status) {
    case 'ok':
      return 'border-teal-400/25 bg-teal-400/10 text-teal-300';
    case 'empty':
      return 'border-amber-400/25 bg-amber-400/10 text-amber-300';
    case 'timeout':
    case 'error':
      return 'border-rose-400/25 bg-rose-500/10 text-rose-300';
  }
}

export function App() {
  const today = useMemo(() => getLocalIsoDate(0), []);
  const defaultCheckIn = useMemo(() => getLocalIsoDate(1), []);
  const defaultCheckOut = useMemo(() => getLocalIsoDate(4), []);

  const [city, setCity] = useState('Paris');
  const [checkIn, setCheckIn] = useState(defaultCheckIn);
  const [checkOut, setCheckOut] = useState(defaultCheckOut);

  const [showSimControls, setShowSimControls] = useState(false);
  const [presetId, setPresetId] = useState<SimulationPresetId>('normal');
  const [showAllOffers, setShowAllOffers] = useState(false);

  const [loading, setLoading] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<HotelSearchResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wasCancelled, setWasCancelled] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  const nights = useMemo(() => computeNightCount(checkIn, checkOut), [checkIn, checkOut]);
  const activePreset = useMemo(
    () => SIMULATION_PRESETS.find((p) => p.id === presetId) ?? SIMULATION_PRESETS[0],
    [presetId]
  );

  useEffect(() => {
    if (!loading) return;
    const started = performance.now();
    const interval = window.setInterval(() => {
      setElapsedMs(Math.round(performance.now() - started));
    }, 100);
    return () => window.clearInterval(interval);
  }, [loading]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleCheckInChange = (nextCheckIn: string) => {
    setCheckIn(nextCheckIn);
    if (nextCheckIn && checkOut <= nextCheckIn) {
      const d = new Date(`${nextCheckIn}T00:00:00`);
      d.setDate(d.getDate() + 1);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      setCheckOut(`${y}-${m}-${day}`);
    }
  };

  const handleCancelSearch = () => {
    if (!abortControllerRef.current) return;
    abortControllerRef.current.abort();
    abortControllerRef.current = null;
    setLoading(false);
    setWasCancelled(true);
    setErrorMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading) return;

    const payload = {
      city: city.trim(),
      checkIn,
      checkOut,
      ...(activePreset.config ? { simulation: activePreset.config } : {}),
    };

    const validationError = validateSearchInput(payload);
    if (validationError) {
      setErrorMessage(validationError);
      setResult(null);
      setWasCancelled(false);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setElapsedMs(0);
    setErrorMessage(null);
    setResult(null);
    setWasCancelled(false);
    setShowAllOffers(false);

    try {
      const response = await searchHotels(payload, controller.signal);
      if (!controller.signal.aborted) {
        setResult(response);
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        setWasCancelled(true);
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to compare hotel rates right now.'
        );
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setLoading(false);
    }
  };

  return (
    <div className="bg-ambient-grid min-h-screen text-slate-100">
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-6 sm:py-16">
        {/* Header */}
        <header className="mb-10 text-center">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-teal-400/20 bg-teal-400/5 px-3.5 py-1 text-xs tracking-wide">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
            <ShinyText text="Temporal Workflow Engine" />
          </div>

          <h1 className="font-['Plus_Jakarta_Sans',sans-serif] text-3xl font-semibold tracking-tight text-slate-50 sm:text-4xl">
            <BlurText text="Find the lowest hotel rate" className="justify-center" />
          </h1>

          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-400">
            Searches Supplier A and Supplier B in parallel with automatic retries, 5s timeout
            protection, and deterministic best-rate selection.
          </p>
        </header>

        {/* Search Form Card */}
        <SpotlightCard className="p-6 sm:p-8">
          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
              {/* City */}
              <div className="sm:col-span-6">
                <label
                  htmlFor="city-input"
                  className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  <MapPin className="h-3.5 w-3.5 text-teal-400" />
                  City
                </label>
                <input
                  id="city-input"
                  name="city"
                  type="text"
                  autoComplete="off"
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Paris, Tokyo, New York"
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-teal-400/70 focus:ring-2 focus:ring-teal-400/15"
                />
              </div>

              {/* Check-in */}
              <div className="sm:col-span-3">
                <label
                  htmlFor="checkin-input"
                  className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  <Calendar className="h-3.5 w-3.5 text-teal-400" />
                  Check-in
                </label>
                <input
                  id="checkin-input"
                  name="checkIn"
                  type="date"
                  min={today}
                  value={checkIn}
                  onChange={(e) => handleCheckInChange(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-900/70 px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400/70 focus:ring-2 focus:ring-teal-400/15"
                />
              </div>

              {/* Check-out */}
              <div className="sm:col-span-3">
                <label
                  htmlFor="checkout-input"
                  className="mb-2 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-400"
                >
                  <Calendar className="h-3.5 w-3.5 text-teal-400" />
                  Check-out
                </label>
                <input
                  id="checkout-input"
                  name="checkOut"
                  type="date"
                  min={checkIn || today}
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-900/70 px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400/70 focus:ring-2 focus:ring-teal-400/15"
                />
              </div>
            </div>

            {/* Quick City Chips + Simulation Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">Popular:</span>
                {QUICK_CITIES.map((presetCity) => (
                  <button
                    key={presetCity}
                    type="button"
                    onClick={() => setCity(presetCity)}
                    className={`rounded-lg px-2.5 py-1 text-xs transition ${
                      city.trim().toLowerCase() === presetCity.toLowerCase()
                        ? 'bg-teal-400/15 text-teal-300 ring-1 ring-teal-400/30'
                        : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {presetCity}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowSimControls((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-slate-400 transition hover:bg-slate-800/70 hover:text-slate-200"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Scenario{presetId !== 'normal' ? `: ${activePreset.label}` : 's'}</span>
              </button>
            </div>

            {/* Collapsible Simulation Presets */}
            <AnimatePresence initial={false}>
              {showSimControls && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-300">
                        Supplier Behavior Simulation
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {activePreset.description}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {SIMULATION_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setPresetId(preset.id)}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs transition ${
                            presetId === preset.id
                              ? 'border-teal-400/40 bg-teal-400/15 text-teal-200'
                              : 'border-slate-800 bg-slate-900/80 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-5">
              <div className="text-xs text-slate-400">
                {nights > 0 ? (
                  <span>
                    {nights} {nights === 1 ? 'night' : 'nights'} selected
                  </span>
                ) : (
                  <span className="text-amber-300">Select valid check-in & check-out dates</span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {loading && (
                  <button
                    type="button"
                    onClick={handleCancelSearch}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-200 transition hover:bg-rose-500/20"
                  >
                    <X className="h-4 w-4" />
                    Cancel
                  </button>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-400 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-sm shadow-teal-500/10 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Searching suppliers...</span>
                    </>
                  ) : (
                    <>
                      <Search className="h-4 w-4" />
                      <span>Compare Rates</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </SpotlightCard>

        {/* Results / Status Area */}
        <div className="mt-8 min-h-[140px]">
          <AnimatePresence mode="wait">
            {/* Loading State */}
            {loading && (
              <motion.div
                key="loading"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="rounded-2xl border border-slate-800/90 bg-[#111827]/70 p-6"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-400/10 text-teal-300">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-slate-200">
                        Running parallel Temporal workflow
                      </p>
                      <p className="text-xs text-slate-400">
                        Querying Supplier A & Supplier B (5s timeout guard active)
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1 font-mono text-xs text-slate-300">
                    <Clock className="h-3 w-3 text-teal-400" />
                    {(elapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
              </motion.div>
            )}

            {/* Cancelled State */}
            {!loading && wasCancelled && (
              <motion.div
                key="cancelled"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl border border-slate-800 bg-[#111827]/75 p-6"
              >
                <div className="flex items-center gap-3 text-slate-300">
                  <X className="h-5 w-5 text-slate-400" />
                  <div>
                    <p className="text-sm font-medium text-slate-100">Search cancelled</p>
                    <p className="text-xs text-slate-400">
                      The active request and Temporal workflow were stopped gracefully.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Error State */}
            {!loading && errorMessage && (
              <motion.div
                key="error"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                role="alert"
                className="rounded-2xl border border-rose-500/25 bg-rose-500/5 p-6"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                  <div>
                    <p className="text-sm font-semibold text-rose-200">
                      Unable to complete search
                    </p>
                    <p className="mt-1 text-sm text-rose-300/90">{errorMessage}</p>
                  </div>
                </div>
              </motion.div>
            )}

            {/* Empty State */}
            {!loading && result?.status === 'EMPTY' && (
              <motion.div
                key="empty"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="rounded-2xl border border-amber-400/25 bg-amber-400/5 p-6"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
                    <div>
                      <p className="text-base font-semibold text-amber-100">No hotels found</p>
                      <p className="mt-0.5 text-xs text-amber-200/80">
                        Try adjusting your dates or searching another destination.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.suppliers.map((s) => (
                      <span
                        key={s.supplier}
                        className={`rounded-lg border px-2.5 py-1 text-xs ${getTelemetryPillClasses(s.status)}`}
                      >
                        {s.supplier}: {s.status} ({s.durationMs}ms)
                      </span>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* Success State */}
            {!loading && result?.status === 'FOUND' && result.bestHotel && (
              <motion.div
                key={result.workflowId}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-4"
              >
                <SpotlightCard
                  spotlightColor="rgba(45, 212, 191, 0.18)"
                  className="border-teal-400/25 p-6 sm:p-7"
                >
                  <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-400/10 px-3 py-0.5 text-xs font-medium text-teal-300">
                          <Sparkles className="h-3 w-3" />
                          Best Rate Found
                        </span>
                        <span
                          className={`rounded-full border px-3 py-0.5 text-xs font-medium ${getSupplierBadgeClasses(
                            result.bestHotel.supplier
                          )}`}
                        >
                          {result.bestHotel.supplier}
                        </span>
                      </div>

                      <h2 className="font-['Plus_Jakarta_Sans',sans-serif] text-xl font-semibold text-slate-50 sm:text-2xl">
                        {result.bestHotel.name}
                      </h2>

                      <p className="text-xs text-slate-400">
                        {city.trim()} · {checkIn} to {checkOut} · ID {result.bestHotel.hotelId}
                      </p>
                    </div>

                    <div className="shrink-0 sm:text-right">
                      <div className="font-['Plus_Jakarta_Sans',sans-serif] text-3xl font-bold tracking-tight text-teal-300 sm:text-4xl">
                        <CountUp to={result.bestHotel.price} prefix="$" />
                        <span className="ml-1 text-sm font-normal text-slate-400">/ night</span>
                      </div>
                      {nights > 1 && (
                        <p className="mt-1 text-xs text-slate-400">
                          ${Math.round(result.bestHotel.price * nights).toLocaleString()} total for{' '}
                          {nights} nights
                        </p>
                      )}
                    </div>
                  </div>
                </SpotlightCard>

                {/* Supplier Telemetry & Expandable Offers */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {result.suppliers.map((s) => (
                      <span
                        key={s.supplier}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${getTelemetryPillClasses(
                          s.status
                        )}`}
                      >
                        <CheckCircle2 className="h-3 w-3 opacity-80" />
                        <span>
                          {s.supplier}: {s.status} · {s.durationMs}ms
                        </span>
                      </span>
                    ))}
                  </div>

                  {result.allOffers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setShowAllOffers((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs text-slate-400 transition hover:text-teal-300"
                    >
                      <span>
                        {showAllOffers
                          ? 'Hide other offers'
                          : `Compare all ${result.allOffers.length} offers`}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 ${
                          showAllOffers ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {showAllOffers && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="divide-y divide-slate-800/80 rounded-2xl border border-slate-800/90 bg-[#111827]/70">
                        {result.allOffers.map((offer, idx) => (
                          <div
                            key={`${offer.supplier}-${offer.hotelId}`}
                            className="flex items-center justify-between px-5 py-3.5 text-sm"
                          >
                            <div className="flex items-center gap-3">
                              <span className="w-5 text-xs font-mono text-slate-500">
                                #{idx + 1}
                              </span>
                              <div>
                                <p className="font-medium text-slate-200">{offer.name}</p>
                                <p className="text-xs text-slate-500">{offer.hotelId}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span
                                className={`rounded-full border px-2.5 py-0.5 text-[11px] ${getSupplierBadgeClasses(
                                  offer.supplier
                                )}`}
                              >
                                {offer.supplier}
                              </span>
                              <span className="w-16 text-right font-semibold text-slate-100">
                                ${offer.price}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}

export default App;
