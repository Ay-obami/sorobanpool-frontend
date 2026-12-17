import { api } from './api';

/** Response of `GET /fx/quote`: the naira-per-dollar rate members are shown. */
export interface FxQuote {
  ngnPerUsd: number;
  sources: number;
  at: string;
  ttlSeconds: number;
}

/** Largest move (as a share of the rate the supplier last saw) before publishing is blocked. Matches the 2% naira buffer. */
export const FX_DIVERGENCE_LIMIT = 0.02;

export const fetchFxQuote = () => api<FxQuote>('/fx/quote', { auth: false });

/** Dollar value of a naira price at the given rate, or null when the rate is missing or invalid. */
export function nairaToUsd(priceNaira: number, ngnPerUsd: number | null | undefined): number | null {
  if (!ngnPerUsd || !Number.isFinite(ngnPerUsd) || ngnPerUsd <= 0) return null;
  if (!Number.isFinite(priceNaira) || priceNaira < 0) return null;
  return priceNaira / ngnPerUsd;
}

/** Relative move between the rate the supplier saw and the current rate. */
export function rateDivergence(seen: number, current: number): number {
  return Math.abs(current - seen) / seen;
}

/** True when the current rate has moved further than `limit` from the rate the supplier saw. */
export function hasDiverged(seen: number | null, current: number | null, limit = FX_DIVERGENCE_LIMIT): boolean {
  if (!seen || !current || seen <= 0 || current <= 0) return false;
  return rateDivergence(seen, current) > limit;
}
