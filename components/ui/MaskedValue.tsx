'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { maskAccountNumber } from '@/lib/format';

export const DEFAULT_REVEAL_DURATION_MS = 10_000;

export interface MaskedValueProps {
  label: string;
  value: string;
  mask?: (value: string) => string;
  revealMs?: number;
  revealLabel: string;
  hideLabel: string;
  revealAriaLabel: string;
  hideAriaLabel: string;
  revealedStatusText: string;
  hiddenStatusText: string;
  valueTestId?: string;
}

/**
 * Displays a sensitive value masked by default and lets the user tap to reveal it temporarily.
 * Re-masks automatically after `revealMs` milliseconds and announces state changes politely.
 */
export function MaskedValue({
  label,
  value,
  mask = maskAccountNumber,
  revealMs = DEFAULT_REVEAL_DURATION_MS,
  revealLabel,
  hideLabel,
  revealAriaLabel,
  hideAriaLabel,
  revealedStatusText,
  hiddenStatusText,
  valueTestId,
}: MaskedValueProps) {
  const [revealed, setRevealed] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHideTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  const hide = useCallback(() => {
    clearHideTimer();
    setRevealed(false);
    setAnnouncement(hiddenStatusText);
  }, [clearHideTimer, hiddenStatusText]);

  const toggle = () => {
    if (revealed) {
      hide();
      return;
    }
    clearHideTimer();
    setRevealed(true);
    setAnnouncement(revealedStatusText);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setRevealed(false);
      setAnnouncement(hiddenStatusText);
    }, revealMs);
  };

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white p-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-neutral-600">{label}</p>
        <p
          data-testid={valueTestId}
          className="mt-0.5 truncate font-mono text-sm font-semibold text-neutral-900 tabular-nums"
        >
          {revealed ? value : mask(value)}
        </p>
      </div>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={revealed}
        aria-label={revealed ? hideAriaLabel : revealAriaLabel}
        className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-lg border border-neutral-500 px-4 py-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
      >
        {revealed ? hideLabel : revealLabel}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
