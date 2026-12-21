'use client';
import { useSyncExternalStore } from 'react';

export interface NetworkConnection {
  saveData?: boolean;
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g' | string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export type NetworkQualityTier = 'offline' | 'slow' | 'fair' | 'good' | 'unknown';

export interface NetworkQualityInfo {
  online: boolean;
  saveData: boolean;
  effectiveType?: string;
  tier: NetworkQualityTier;
}

/** Reads navigator.connection (or vendor-prefixed variants) when available. */
export function getNavigatorConnection(): NetworkConnection | undefined {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: NetworkConnection;
    mozConnection?: NetworkConnection;
    webkitConnection?: NetworkConnection;
  };
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
}

/** Pure helper returning true when the Save-Data header/preference is active. */
export function isSaveDataConnection(connection?: NetworkConnection | null): boolean {
  return connection?.saveData === true;
}

/** Checks whether the browser currently requests reduced data usage (Save-Data). */
export function isSaveData(): boolean {
  return isSaveDataConnection(getNavigatorConnection());
}

/**
 * Derives a coarse network quality tier from online state and Network Information API fields.
 */
export function getNetworkQualityFromConnection(
  online: boolean,
  connection?: NetworkConnection | null,
): NetworkQualityInfo {
  const saveData = isSaveDataConnection(connection);
  const effectiveType = connection?.effectiveType;
  if (!online) {
    return { online: false, saveData, effectiveType, tier: 'offline' };
  }
  if (!connection) {
    return { online: true, saveData: false, effectiveType: undefined, tier: 'unknown' };
  }
  if (
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    (typeof connection.rtt === 'number' && connection.rtt >= 800) ||
    (typeof connection.downlink === 'number' && connection.downlink > 0 && connection.downlink < 0.4)
  ) {
    return { online: true, saveData, effectiveType, tier: 'slow' };
  }
  if (effectiveType === '3g') {
    return { online: true, saveData, effectiveType, tier: 'fair' };
  }
  if (effectiveType === '4g') {
    return { online: true, saveData, effectiveType, tier: 'good' };
  }
  return { online: true, saveData, effectiveType, tier: 'unknown' };
}

/** Returns the current network quality snapshot in the browser. */
export function getNetworkQuality(): NetworkQualityInfo {
  return getNetworkQualityFromConnection(getOnlineStatus(), getNavigatorConnection());
}

/**
 * Pure helper to determine whether prefetching should be allowed based on a NetworkConnection.
 * Returns false when:
 * - saveData is true
 * - effectiveType is 'slow-2g' or '2g'
 * Returns true otherwise, including when connection or fields are missing/unavailable,
 * or when running in SSR (no window).
 */
export function canPrefetchConnection(connection?: NetworkConnection | null): boolean {
  if (!connection) return true;
  if (connection.saveData === true) return false;
  if (connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g') return false;
  return true;
}

/**
 * Checks whether prefetching is allowed in the current environment by reading
 * navigator.connection.
 * IMPORTANT: Call this inside event handlers (e.g. onTouchStart), never during render,
 * to prevent hydration mismatches.
 */
export function canPrefetch(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  return canPrefetchConnection(getNavigatorConnection());
}

// ---------------------------------------------------------------------------
// Online / Offline state tracking (reused by Issue #72)
// ---------------------------------------------------------------------------

let isManuallyOffline = false;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

/**
 * Report a failed network fetch to mark the connection offline even if navigator.onLine is true.
 */
export function reportFetchFailure(): void {
  if (!isManuallyOffline) {
    isManuallyOffline = true;
    notify();
  }
}

/**
 * Report a successful network fetch to clear manual offline status.
 */
export function reportFetchSuccess(): void {
  if (isManuallyOffline) {
    isManuallyOffline = false;
    notify();
  }
}

/**
 * Returns true if the client is currently online (events, navigator.onLine, and fetch status).
 */
export function getOnlineStatus(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return true;
  if (isManuallyOffline) return false;
  return navigator.onLine ?? true;
}

function subscribeOnline(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

// Listen from the start, so the status is right even before any component subscribes.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    isManuallyOffline = false;
    notify();
  });
  window.addEventListener('offline', () => {
    isManuallyOffline = true;
    notify();
  });
}

/**
 * React hook to observe online/offline status with SSR support.
 */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    getOnlineStatus,
    () => true,
  );
}

const SERVER_NETWORK_QUALITY: NetworkQualityInfo = {
  online: true,
  saveData: false,
  effectiveType: undefined,
  tier: 'unknown',
};

let cachedNetworkSnapshot: NetworkQualityInfo = SERVER_NETWORK_QUALITY;

function getNetworkQualitySnapshot(): NetworkQualityInfo {
  const next = getNetworkQuality();
  if (
    next.online === cachedNetworkSnapshot.online &&
    next.saveData === cachedNetworkSnapshot.saveData &&
    next.effectiveType === cachedNetworkSnapshot.effectiveType &&
    next.tier === cachedNetworkSnapshot.tier
  ) {
    return cachedNetworkSnapshot;
  }
  cachedNetworkSnapshot = next;
  return cachedNetworkSnapshot;
}

function subscribeNetworkQuality(callback: () => void) {
  const unsubOnline = subscribeOnline(callback);
  const conn = getNavigatorConnection();
  conn?.addEventListener?.('change', callback);
  return () => {
    unsubOnline();
    conn?.removeEventListener?.('change', callback);
  };
}

/**
 * React hook to observe connection quality and Save-Data preference with SSR-safe snapshots.
 */
export function useNetworkQuality(): NetworkQualityInfo {
  return useSyncExternalStore(
    subscribeNetworkQuality,
    getNetworkQualitySnapshot,
    () => SERVER_NETWORK_QUALITY,
  );
}

/**
 * React hook returning true when the browser's Save-Data mode is active.
 */
export function useSaveData(): boolean {
  return useNetworkQuality().saveData;
}
