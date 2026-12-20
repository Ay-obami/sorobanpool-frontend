import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canPrefetch,
  canPrefetchConnection,
  getNetworkQualityFromConnection,
  getOnlineStatus,
  isSaveData,
  isSaveDataConnection,
  reportFetchFailure,
  reportFetchSuccess,
  useNetworkQuality,
  useOnlineStatus,
  useSaveData,
} from './network';

describe('canPrefetchConnection', () => {
  it('returns true when connection object is missing or null', () => {
    expect(canPrefetchConnection(undefined)).toBe(true);
    expect(canPrefetchConnection(null)).toBe(true);
  });

  it('returns true for empty connection object or missing fields', () => {
    expect(canPrefetchConnection({})).toBe(true);
    expect(canPrefetchConnection({ saveData: false })).toBe(true);
  });

  it('returns false when saveData is true, regardless of effectiveType', () => {
    expect(canPrefetchConnection({ saveData: true })).toBe(false);
    expect(canPrefetchConnection({ saveData: true, effectiveType: '4g' })).toBe(false);
    expect(canPrefetchConnection({ saveData: true, effectiveType: '3g' })).toBe(false);
  });

  it('returns false when effectiveType is slow-2g or 2g', () => {
    expect(canPrefetchConnection({ effectiveType: 'slow-2g' })).toBe(false);
    expect(canPrefetchConnection({ effectiveType: '2g' })).toBe(false);
    expect(canPrefetchConnection({ saveData: false, effectiveType: '2g' })).toBe(false);
  });

  it('returns true when effectiveType is 3g, 4g, or other high-speed types', () => {
    expect(canPrefetchConnection({ effectiveType: '3g' })).toBe(true);
    expect(canPrefetchConnection({ effectiveType: '4g' })).toBe(true);
    expect(canPrefetchConnection({ saveData: false, effectiveType: '4g' })).toBe(true);
  });
});

describe('canPrefetch in browser environment', () => {
  const originalNavigator = global.navigator;

  afterEach(() => {
    Object.defineProperty(global, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true,
    });
  });

  it('reads navigator.connection correctly', () => {
    Object.defineProperty(global, 'navigator', {
      value: {
        connection: { saveData: false, effectiveType: '4g' },
      },
      writable: true,
      configurable: true,
    });
    expect(canPrefetch()).toBe(true);

    Object.defineProperty(global, 'navigator', {
      value: {
        connection: { saveData: true, effectiveType: '4g' },
      },
      writable: true,
      configurable: true,
    });
    expect(canPrefetch()).toBe(false);

    Object.defineProperty(global, 'navigator', {
      value: {
        connection: { saveData: false, effectiveType: '2g' },
      },
      writable: true,
      configurable: true,
    });
    expect(canPrefetch()).toBe(false);
  });

  it('defaults to true when navigator has no connection object', () => {
    Object.defineProperty(global, 'navigator', {
      value: {},
      writable: true,
      configurable: true,
    });
    expect(canPrefetch()).toBe(true);
  });
});

describe('Save-Data and network quality detection (#278, #279)', () => {
  const originalNavigator = global.navigator;

  afterEach(() => {
    Object.defineProperty(global, 'navigator', {
      value: originalNavigator,
      writable: true,
      configurable: true,
    });
  });

  it('detects Save-Data from connection objects and navigator.connection', () => {
    expect(isSaveDataConnection(undefined)).toBe(false);
    expect(isSaveDataConnection({ saveData: false })).toBe(false);
    expect(isSaveDataConnection({ saveData: true })).toBe(true);

    Object.defineProperty(global, 'navigator', {
      value: { onLine: true, connection: { saveData: true, effectiveType: '4g' } },
      writable: true,
      configurable: true,
    });
    expect(isSaveData()).toBe(true);
    const { result } = renderHook(() => useSaveData());
    expect(result.current).toBe(true);
  });

  it('maps connection metrics to offline, slow, fair, good, and unknown tiers', () => {
    expect(getNetworkQualityFromConnection(false, { effectiveType: '4g' }).tier).toBe('offline');
    expect(getNetworkQualityFromConnection(true, undefined).tier).toBe('unknown');
    expect(getNetworkQualityFromConnection(true, { effectiveType: 'slow-2g' }).tier).toBe('slow');
    expect(getNetworkQualityFromConnection(true, { effectiveType: '2g' }).tier).toBe('slow');
    expect(getNetworkQualityFromConnection(true, { effectiveType: '3g' }).tier).toBe('fair');
    expect(getNetworkQualityFromConnection(true, { effectiveType: '4g' }).tier).toBe('good');
    expect(getNetworkQualityFromConnection(true, { rtt: 950 }).tier).toBe('slow');
  });

  it('reacts to navigator.connection change events via useNetworkQuality', () => {
    let changeListener: (() => void) | undefined;
    const conn = {
      effectiveType: '4g',
      saveData: false,
      addEventListener: vi.fn((type: string, cb: () => void) => {
        if (type === 'change') changeListener = cb;
      }),
      removeEventListener: vi.fn(),
    };

    Object.defineProperty(global, 'navigator', {
      value: { onLine: true, connection: conn },
      writable: true,
      configurable: true,
    });

    const { result } = renderHook(() => useNetworkQuality());
    expect(result.current.tier).toBe('good');
    expect(result.current.saveData).toBe(false);

    act(() => {
      conn.effectiveType = '2g';
      conn.saveData = true;
      changeListener?.();
    });

    expect(result.current.tier).toBe('slow');
    expect(result.current.saveData).toBe(true);
  });
});

describe('online / offline status tracking', () => {
  beforeEach(() => {
    reportFetchSuccess();
    Object.defineProperty(navigator, 'onLine', { value: true, writable: true, configurable: true });
  });

  it('tracks online and offline events', () => {
    expect(getOnlineStatus()).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(getOnlineStatus()).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(getOnlineStatus()).toBe(true);
  });

  it('marks offline when a fetch failure is reported', () => {
    expect(getOnlineStatus()).toBe(true);

    act(() => {
      reportFetchFailure();
    });
    expect(getOnlineStatus()).toBe(false);

    act(() => {
      reportFetchSuccess();
    });
    expect(getOnlineStatus()).toBe(true);
  });

  it('useOnlineStatus hook reacts to network changes', () => {
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });
});
