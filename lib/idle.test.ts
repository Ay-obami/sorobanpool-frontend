import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useIdleTimeout, WARNING_SECONDS } from './idle';

interface HookSnapshot {
  secondsLeft: number | null;
  extend: () => void;
}

function renderIdleHook(options: { minutes: number; onTimeout: () => void }) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let latest!: HookSnapshot;

  function Harness({ minutes, onTimeout }: { minutes: number; onTimeout: () => void }) {
    latest = useIdleTimeout({ minutes, onTimeout });
    return null;
  }

  act(() => {
    root.render(React.createElement(Harness, options));
  });

  return {
    get latest() {
      return latest;
    },
    rerender(next: { minutes: number; onTimeout: () => void }) {
      act(() => {
        root.render(React.createElement(Harness, next));
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe('useIdleTimeout (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('resets the deadline on user activity before the warning window', () => {
    const onTimeout = vi.fn();
    const view = renderIdleHook({ minutes: 5, onTimeout });

    // Advance 3 minutes (still outside 60s warning window)
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(view.latest.secondsLeft).toBeNull();
    expect(onTimeout).not.toHaveBeenCalled();

    // Dispatch activity event -> resets deadline to +5m
    act(() => {
      window.dispatchEvent(new Event('keydown'));
    });

    // Advance another 3 minutes -> would have timed out without reset
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(view.latest.secondsLeft).toBeNull();
    expect(onTimeout).not.toHaveBeenCalled();

    view.unmount();
  });

  it('enters warning countdown, ignores stray activity during warning, and supports extend()', () => {
    const onTimeout = vi.fn();
    const view = renderIdleHook({ minutes: 2, onTimeout });

    // Advance to 65 seconds left (just outside 60s warning)
    act(() => {
      vi.advanceTimersByTime(55_000);
    });
    expect(view.latest.secondsLeft).toBeNull();

    // Advance 10 seconds -> 55s left (inside WARNING_SECONDS = 60)
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(view.latest.secondsLeft).toBe(55);

    // Stray tap during warning does NOT dismiss the warning
    act(() => {
      window.dispatchEvent(new Event('pointerdown'));
    });
    expect(view.latest.secondsLeft).toBe(55);

    // Explicit extend() clears warning and resets full timeout
    act(() => {
      view.latest.extend();
    });
    expect(view.latest.secondsLeft).toBeNull();

    // Advance past original expiry -> must not fire yet
    act(() => {
      vi.advanceTimersByTime(70_000);
    });
    expect(onTimeout).not.toHaveBeenCalled();

    view.unmount();
  });

  it('fires onTimeout once upon expiry and does not re-fire on subsequent ticks', () => {
    const onTimeout = vi.fn();
    const view = renderIdleHook({ minutes: 1, onTimeout });

    act(() => {
      vi.advanceTimersByTime(WARNING_SECONDS * 1000 + 2_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);

    view.unmount();
  });

  it('removes listeners and clears interval on unmount', () => {
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const onTimeout = vi.fn();

    const view = renderIdleHook({ minutes: 1, onTimeout });
    view.unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
    for (const eventName of ['pointerdown', 'keydown', 'touchstart', 'scroll']) {
      expect(removeEventListenerSpy).toHaveBeenCalledWith(eventName, expect.any(Function));
    }

    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('checks remaining time immediately on visibilitychange when returning to a visible tab', () => {
    const onTimeout = vi.fn();
    const view = renderIdleHook({ minutes: 5, onTimeout });

    // Simulate sleeping/backgrounded tab past warning threshold without interval ticks
    vi.setSystemTime(new Date('2026-12-20T10:04:30.000Z'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(view.latest.secondsLeft).toBe(30);
    expect(onTimeout).not.toHaveBeenCalled();

    // Simulate waking up after full deadline has passed
    vi.setSystemTime(new Date('2026-12-20T10:05:05.000Z'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onTimeout).toHaveBeenCalledTimes(1);

    view.unmount();
  });
});
