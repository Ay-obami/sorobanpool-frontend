'use client';

import { useState } from 'react';
import { reportFetchFailure, reportFetchSuccess, useOnlineStatus } from '@/lib/network';

/**
 * Explains why actions fail while offline and offers a manual retry (#330).
 * It renders only while offline, so it disappears as soon as the connection
 * returns. A successful retry clears the manual offline flag in lib/network.
 */
export function OfflineBanner() {
  const online = useOnlineStatus();
  const [checking, setChecking] = useState(false);
  const [stillOffline, setStillOffline] = useState(false);

  if (online) return null;

  async function retry() {
    setChecking(true);
    setStillOffline(false);
    try {
      // A same-origin HEAD request confirms the app server is reachable.
      const res = await fetch(`${window.location.origin}/manifest.webmanifest`, {
        method: 'HEAD',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      reportFetchSuccess();
    } catch {
      reportFetchFailure();
      setStillOffline(true);
    } finally {
      setChecking(false);
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950 print:hidden"
    >
      <span>You are offline, showing saved data. Joining or paying needs a connection.</span>
      <button
        type="button"
        onClick={retry}
        disabled={checking}
        className="min-h-10 rounded-lg border border-amber-900 px-3 font-semibold disabled:opacity-60"
      >
        {checking ? 'Checking…' : 'Retry'}
      </button>
      {stillOffline && <span role="alert">Still offline.</span>}
    </div>
  );
}
