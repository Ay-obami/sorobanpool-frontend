'use client';
import { useEffect, useState } from 'react';

/** The current time, refreshed every `intervalMs`, so that rendering stays pure. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let id: ReturnType<typeof setInterval> | undefined;
    const update = () => setNow(Date.now());
    const resume = () => {
      if (document.visibilityState === 'visible') { update(); id ??= setInterval(update, intervalMs); }
      else if (id) { clearInterval(id); id = undefined; }
    };
    document.addEventListener('visibilitychange', resume);
    resume();
    return () => { document.removeEventListener('visibilitychange', resume); if (id) clearInterval(id); };
  }, [intervalMs]);
  return now;
}
